import {
  CreateMeetingInput,
  JoinInput,
  MeetingCode,
  type JoinResponse,
  type MeetingSummary,
} from "@lumio/shared";
import type { FastifyPluginAsync } from "fastify";
import { parse, requireAccount, requireUser } from "../http";
import type { LiveKit } from "../livekit";
import { createMeeting, findMeetingByCode, hostNameOf, recordJoin, roleFor } from "../services/meetings";

export function meetingRoutes(livekit: LiveKit): FastifyPluginAsync {
  return async (app) => {
    const { db } = app.deps;

    app.post("/meetings", async (request, reply) => {
      const viewer = requireAccount(request);
      const input = parse(CreateMeetingInput, request.body ?? {});
      const row = await createMeeting(db, viewer, input.title);
      return reply.code(201).send({ id: row.id, code: row.code, title: row.title });
    });

    app.get<{ Params: { code: string } }>("/meetings/:code", async (request) => {
      const code = parse(MeetingCode, request.params.code);
      const row = await findMeetingByCode(db, code);
      const [hostName, present] = await Promise.all([hostNameOf(db, row), livekit.presentNames(row.id)]);
      const summary: MeetingSummary = {
        id: row.id,
        code: row.code,
        title: row.title,
        hostName,
        status: row.status,
        present,
        isHost: request.sessionUser?.id === row.hostId,
      };
      return summary;
    });

    app.post<{ Params: { code: string } }>(
      "/meetings/:code/join",
      { config: { rateLimit: { max: 20, timeWindow: "1 minute" } } },
      async (request) => {
        const viewer = requireUser(request);
        const code = parse(MeetingCode, request.params.code);
        const input = parse(JoinInput, request.body);
        const row = await findMeetingByCode(db, code);
        const role = roleFor(row, viewer);
        // Account holders join under their account name; guests pick theirs on the pre-join screen.
        const displayName = viewer.isAnonymous ? input.displayName : viewer.name;

        await recordJoin(db, row, viewer, displayName, role);
        const token = await livekit.mintToken({
          room: row.id,
          identity: viewer.id,
          name: displayName,
          metadata: { role, userId: viewer.id },
        });
        const response: JoinResponse = {
          token,
          serverUrl: livekit.publicUrl,
          role,
          identity: viewer.id,
          meeting: { id: row.id, code: row.code, title: row.title },
        };
        return response;
      },
    );
  };
}
