import {
  AddMembersInput,
  ChatReaction,
  CreateChannelInput,
  EditMessageInput,
  MessageQuery,
  SearchQuery,
  SendMessageInput,
  StartDmInput,
  UpdateChannelInput,
} from "@lumio/shared";
import type { Readable } from "node:stream";
import type { FastifyPluginAsync } from "fastify";
import { z } from "zod";
import { parse, requireAccount, requireUser } from "../http";
import type { Chat } from "../services/chat";

type IdParams = { Params: { id: string } };

const FileName = z
  .string()
  .trim()
  .min(1)
  .max(200)
  // Path separators and control characters become "_".
  .transform((value) => [...value].map((char) => (char === "/" || char === "\\" || char.charCodeAt(0) < 32 ? "_" : char)).join(""));
const ContentType = z
  .string()
  .trim()
  .toLowerCase()
  .regex(/^[a-z0-9.+-]+\/[a-z0-9.+-]+$/)
  .catch("application/octet-stream");

/** Meeting chat, DMs, channels, files and search. Every route checks membership of the conversation. */
export function chatRoutes(chat: Chat): FastifyPluginAsync {
  return async (app) => {
    // File uploads arrive as the raw request body and are streamed to storage.
    app.addContentTypeParser("application/octet-stream", (_request, payload, done) => done(null, payload));

    app.get("/conversations", async (request) => {
      const viewer = requireUser(request);
      return { conversations: await chat.listConversations(viewer) };
    });

    app.get<IdParams>("/conversations/:id", async (request) => {
      const viewer = requireUser(request);
      return chat.detail(request.params.id, viewer);
    });

    app.post<IdParams>("/conversations/:id/read", async (request) => {
      const viewer = requireUser(request);
      await chat.markRead(request.params.id, viewer);
      return { ok: true };
    });

    app.get<IdParams>("/conversations/:id/messages", async (request) => {
      const viewer = requireUser(request);
      const query = parse(MessageQuery, request.query);
      return chat.listMessages(request.params.id, viewer, query);
    });

    app.get<{ Params: { id: string; messageId: string } }>("/conversations/:id/messages/:messageId", async (request) => {
      const viewer = requireUser(request);
      return { message: await chat.getMessage(request.params.id, request.params.messageId, viewer) };
    });

    app.post<IdParams>(
      "/conversations/:id/messages",
      { config: { rateLimit: { max: 20, timeWindow: "10 seconds" } } },
      async (request, reply) => {
        const viewer = requireUser(request);
        const input = parse(SendMessageInput, request.body);
        const message = await chat.send(request.params.id, viewer, input);
        return reply.code(201).send({ message });
      },
    );

    app.patch<IdParams>("/messages/:id", { config: { rateLimit: { max: 30, timeWindow: "1 minute" } } }, async (request) => {
      const viewer = requireUser(request);
      const { body } = parse(EditMessageInput, request.body);
      return { message: await chat.edit(request.params.id, viewer, body) };
    });

    app.delete<IdParams>("/messages/:id", async (request) => {
      const viewer = requireUser(request);
      await chat.remove(request.params.id, viewer);
      return { ok: true };
    });

    for (const method of ["PUT", "DELETE"] as const) {
      app.route<{ Params: { id: string; emoji: string } }>({
        method,
        url: "/messages/:id/reactions/:emoji",
        config: { rateLimit: { max: 60, timeWindow: "1 minute" } },
        handler: async (request) => {
          const viewer = requireUser(request);
          const emoji = parse(ChatReaction, request.params.emoji);
          await chat.react(request.params.id, viewer, emoji, method === "PUT");
          return { ok: true };
        },
      });
    }

    app.post<IdParams & { Querystring: Record<string, string> }>(
      "/conversations/:id/files",
      { config: { rateLimit: { max: 30, timeWindow: "1 minute" } }, bodyLimit: 26 * 1024 * 1024 },
      async (request, reply) => {
        const viewer = requireUser(request);
        const meta = parse(z.object({ name: FileName, type: ContentType }), request.query);
        const declaredSize = Number(request.headers["content-length"] ?? 0);
        const body = request.body as NodeJS.ReadableStream | undefined;
        if (!body || typeof (body as { pipe?: unknown }).pipe !== "function") {
          return reply.code(400).send({ error: { code: "bad_request", message: "Send the file as application/octet-stream." } });
        }
        const attachment = await chat.upload(
          request.params.id,
          viewer,
          { name: meta.name, contentType: meta.type, declaredSize },
          body as Readable,
        );
        return reply.code(201).send({ attachment });
      },
    );

    app.get<IdParams & { Querystring: { download?: string } }>("/files/:id", async (request, reply) => {
      const viewer = requireUser(request);
      const url = await chat.fileLink(request.params.id, viewer, request.query.download === "1");
      // The link is short-lived and personal; let the browser reuse it briefly for images in the timeline.
      return reply.header("cache-control", "private, max-age=240").redirect(url, 302);
    });

    app.get("/search", { config: { rateLimit: { max: 60, timeWindow: "1 minute" } } }, async (request) => {
      const viewer = requireUser(request);
      const { q, conversationId } = parse(SearchQuery, request.query);
      return { results: await chat.search(viewer, q, conversationId) };
    });

    // ----- DMs and channels (accounts only) --------------------------------------------------------

    // Both of these can reveal whether an email address has an account.
    app.post("/dms", { config: { rateLimit: { max: 30, timeWindow: "1 minute" } } }, async (request) => {
      const viewer = requireAccount(request);
      const input = parse(StartDmInput, request.body);
      return { conversationId: await chat.openDm(viewer, "userId" in input ? { id: input.userId } : { email: input.email }) };
    });

    app.get("/channels", async (request) => {
      const viewer = requireAccount(request);
      return { channels: await chat.browseChannels(viewer) };
    });

    app.post("/channels", { config: { rateLimit: { max: 10, timeWindow: "1 minute" } } }, async (request, reply) => {
      const viewer = requireAccount(request);
      const input = parse(CreateChannelInput, request.body);
      return reply.code(201).send({ conversationId: await chat.createChannel(viewer, input) });
    });

    app.post<IdParams>("/channels/:id/join", async (request) => {
      const viewer = requireAccount(request);
      await chat.joinChannel(viewer, request.params.id);
      return { ok: true };
    });

    app.post<IdParams>("/channels/:id/leave", async (request) => {
      const viewer = requireAccount(request);
      await chat.leaveChannel(viewer, request.params.id);
      return { ok: true };
    });

    app.patch<IdParams>("/channels/:id", { config: { rateLimit: { max: 20, timeWindow: "1 minute" } } }, async (request) => {
      const viewer = requireAccount(request);
      await chat.updateChannel(viewer, request.params.id, parse(UpdateChannelInput, request.body));
      return { ok: true };
    });

    app.delete<{ Params: { id: string; userId: string } }>("/channels/:id/members/:userId", async (request) => {
      const viewer = requireAccount(request);
      await chat.removeChannelMember(viewer, request.params.id, request.params.userId);
      return { ok: true };
    });

    app.post<IdParams>("/channels/:id/members", { config: { rateLimit: { max: 30, timeWindow: "1 minute" } } }, async (request) => {
      const viewer = requireAccount(request);
      const input = parse(AddMembersInput, request.body);
      return { added: await chat.addChannelMembers(viewer, request.params.id, input.userIds, input.emails) };
    });
  };
}
