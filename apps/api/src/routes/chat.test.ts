import { callInvitee } from "@lumio/db";
import type { ConversationSummary, Message, MessagePage, NotificationList } from "@lumio/shared";
import { eq } from "drizzle-orm";
import type { FastifyInstance } from "fastify";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { TestClient, testServer } from "../test-utils";

async function account(app: FastifyInstance, name: string) {
  const client = new TestClient(app);
  const email = await client.signUp(name);
  const me = (await client.request({ method: "GET", url: "/api/auth/get-session" })).json<{ user: { id: string } }>();
  return { client, email, id: me.user.id };
}

async function openDm(from: TestClient, email: string): Promise<string> {
  const response = await from.request({ method: "POST", url: "/api/dms", payload: { email } });
  expect(response.statusCode).toBe(200);
  return response.json<{ conversationId: string }>().conversationId;
}

async function send(client: TestClient, conversationId: string, payload: Record<string, unknown>) {
  return client.request({ method: "POST", url: `/api/conversations/${conversationId}/messages`, payload });
}

async function conversations(client: TestClient): Promise<ConversationSummary[]> {
  return (await client.request({ method: "GET", url: "/api/conversations" })).json<{ conversations: ConversationSummary[] }>().conversations;
}

describe("chat (needs docker compose services)", () => {
  let app: FastifyInstance;

  beforeAll(async () => {
    app = await testServer();
    await app.ready();
  });

  afterAll(async () => {
    await app.close();
  });

  it("keeps DMs between their two members, with unread counts, mentions, threads and reactions", async () => {
    const sara = await account(app, "Sara Ahmed");
    const bilal = await account(app, "Bilal Khan");
    const outsider = await account(app, "Hina Noor");
    const dm = await openDm(sara.client, bilal.email);
    // Opening it again returns the same conversation, from either side.
    expect(await openDm(bilal.client, sara.email)).toBe(dm);

    const first = await send(sara.client, dm, { body: `Hi <@${bilal.id}>, can you check \`build\`?`, clientId: "c1" });
    expect(first.statusCode).toBe(201);
    const sent = first.json<{ message: Message }>().message;
    expect(sent.mentions).toEqual([{ id: bilal.id, name: "Bilal Khan" }]);
    expect(sent.clientId).toBe("c1");
    // A retry (lost response) or two racing copies of the same send return the first message, not new ones.
    const retry = await send(sara.client, dm, { body: `Hi <@${bilal.id}>, can you check \`build\`?`, clientId: "c1" });
    expect(retry.json<{ message: Message }>().message.id).toBe(sent.id);

    const bilalView = (await conversations(bilal.client)).find((entry) => entry.id === dm);
    expect(bilalView).toMatchObject({ kind: "dm", title: "Sara Ahmed", unread: 1, mentions: 1 });
    expect((await conversations(sara.client)).find((entry) => entry.id === dm)?.unread).toBe(0);

    const notifications = (await bilal.client.request({ method: "GET", url: "/api/notifications" })).json<NotificationList>();
    expect(notifications.unread).toBe(1);
    expect(notifications.notifications[0]).toMatchObject({ kind: "mention", preview: "Hi @Bilal Khan, can you check build?" });

    await bilal.client.request({ method: "POST", url: `/api/conversations/${dm}/read` });
    expect((await conversations(bilal.client)).find((entry) => entry.id === dm)?.unread).toBe(0);

    // Thread reply, reaction, edit and delete.
    const reply = await send(bilal.client, dm, { body: "On it", parentId: sent.id });
    expect(reply.statusCode).toBe(201);
    const reaction = await bilal.client.request({ method: "PUT", url: `/api/messages/${sent.id}/reactions/${encodeURIComponent("👍")}` });
    expect(reaction.statusCode).toBe(200);
    const badEmoji = await bilal.client.request({ method: "PUT", url: `/api/messages/${sent.id}/reactions/x` });
    expect(badEmoji.statusCode).toBe(400);

    const main = (await sara.client.request({ method: "GET", url: `/api/conversations/${dm}/messages` })).json<MessagePage>();
    expect(main.messages).toHaveLength(1);
    expect(main.messages[0]).toMatchObject({ replyCount: 1, reactions: [{ emoji: "👍", userIds: [bilal.id] }] });
    const thread = (await sara.client.request({ method: "GET", url: `/api/conversations/${dm}/messages?thread=${sent.id}` })).json<MessagePage>();
    expect(thread.messages.map((entry) => entry.body)).toEqual(["On it"]);
    const saraNotes = (await sara.client.request({ method: "GET", url: "/api/notifications" })).json<NotificationList>();
    expect(saraNotes.notifications[0]).toMatchObject({ kind: "reply", threadId: sent.id });

    expect((await bilal.client.request({ method: "PATCH", url: `/api/messages/${sent.id}`, payload: { body: "hijack" } })).statusCode).toBe(403);
    const edited = await sara.client.request({ method: "PATCH", url: `/api/messages/${sent.id}`, payload: { body: "Hi again" } });
    expect(edited.json<{ message: Message }>().message).toMatchObject({ body: "Hi again", mentions: [] });
    expect(edited.json<{ message: Message }>().message.editedAt).not.toBeNull();
    await sara.client.request({ method: "DELETE", url: `/api/messages/${sent.id}` });
    const afterDelete = (await bilal.client.request({ method: "GET", url: `/api/conversations/${dm}/messages` })).json<MessagePage>();
    expect(afterDelete.messages[0]).toMatchObject({ body: "", reactions: [] });
    expect(afterDelete.messages[0]?.deletedAt).not.toBeNull();

    // Outsiders and guests cannot see or join it.
    expect((await outsider.client.request({ method: "GET", url: `/api/conversations/${dm}/messages` })).statusCode).toBe(404);
    const racing = await Promise.all([
      send(sara.client, dm, { body: "twice?", clientId: "c-race" }),
      send(sara.client, dm, { body: "twice?", clientId: "c-race" }),
    ]);
    const racedIds = racing.map((response) => response.json<{ message: Message }>().message.id);
    expect(racedIds[0]).toBe(racedIds[1]);
    expect((await send(outsider.client, dm, { body: "hello?" })).statusCode).toBe(404);
    const guest = new TestClient(app);
    await guest.signInAsGuest();
    expect((await guest.request({ method: "POST", url: "/api/dms", payload: { email: sara.email } })).statusCode).toBe(403);
  });

  it("pages through history and reads around an older message", async () => {
    const sara = await account(app, "Sara Ahmed");
    const bilal = await account(app, "Bilal Khan");
    const dm = await openDm(sara.client, bilal.email);
    const ids: string[] = [];
    for (let i = 0; i < 15; i += 1) {
      const response = await send(i % 2 ? bilal.client : sara.client, dm, { body: `message ${i}` });
      ids.push(response.json<{ message: Message }>().message.id);
    }
    const latest = (await sara.client.request({ method: "GET", url: `/api/conversations/${dm}/messages?limit=5` })).json<MessagePage>();
    expect(latest.messages.map((entry) => entry.body)).toEqual(["message 10", "message 11", "message 12", "message 13", "message 14"]);
    expect(latest.hasMoreBefore).toBe(true);
    const older = (
      await sara.client.request({ method: "GET", url: `/api/conversations/${dm}/messages?limit=5&before=${latest.messages[0]?.id}` })
    ).json<MessagePage>();
    expect(older.messages.map((entry) => entry.body)).toEqual(["message 5", "message 6", "message 7", "message 8", "message 9"]);
    const around = (
      await sara.client.request({ method: "GET", url: `/api/conversations/${dm}/messages?limit=4&around=${ids[3]}` })
    ).json<MessagePage>();
    expect(around.messages.map((entry) => entry.body)).toEqual(["message 1", "message 2", "message 3", "message 4", "message 5"]);
    expect(around).toMatchObject({ hasMoreBefore: true, hasMoreAfter: true });
  });

  it("rate limits chat", async () => {
    const sara = await account(app, "Sara Ahmed");
    const bilal = await account(app, "Bilal Khan");
    const dm = await openDm(sara.client, bilal.email);
    const statuses: number[] = [];
    for (let i = 0; i < 22; i += 1) {
      statuses.push((await send(sara.client, dm, { body: `spam ${i}` })).statusCode);
    }
    expect(statuses.slice(0, 20).every((status) => status === 201)).toBe(true);
    expect(statuses.at(-1)).toBe(429);
  });

  it("finds messages by word prefix, only in the viewer's conversations", async () => {
    const sara = await account(app, "Sara Ahmed");
    const bilal = await account(app, "Bilal Khan");
    const outsider = await account(app, "Hina Noor");
    const dm = await openDm(sara.client, bilal.email);
    const word = `zebra${Date.now()}`;
    await send(sara.client, dm, { body: `The ${word}crossing launch is Friday` });
    const found = await bilal.client.request({ method: "GET", url: `/api/search?q=${word}` });
    expect(found.json<{ results: Array<{ conversation: { id: string; title: string } }> }>().results).toMatchObject([
      { conversation: { id: dm, title: "Sara Ahmed" } },
    ]);
    const hidden = await outsider.client.request({ method: "GET", url: `/api/search?q=${word}` });
    expect(hidden.json<{ results: unknown[] }>().results).toHaveLength(0);
  });

  it("creates public and private channels and controls who can join", async () => {
    const sara = await account(app, "Sara Ahmed");
    const bilal = await account(app, "Bilal Khan");
    const name = `launch-${Date.now()}`;
    const created = await sara.client.request({ method: "POST", url: "/api/channels", payload: { name: `#${name.toUpperCase()}`, topic: "Launch" } });
    expect(created.statusCode).toBe(201);
    const channel = created.json<{ conversationId: string }>().conversationId;
    expect((await sara.client.request({ method: "POST", url: "/api/channels", payload: { name } })).statusCode).toBe(409);

    expect((await send(bilal.client, channel, { body: "hi" })).statusCode).toBe(404);
    expect((await bilal.client.request({ method: "POST", url: `/api/channels/${channel}/join` })).statusCode).toBe(200);
    expect((await send(bilal.client, channel, { body: "hi" })).statusCode).toBe(201);
    expect((await conversations(bilal.client)).find((entry) => entry.id === channel)).toMatchObject({ title: name, memberCount: 2 });

    const secret = await sara.client.request({ method: "POST", url: "/api/channels", payload: { name: `secret-${Date.now()}`, isPrivate: true } });
    const secretId = secret.json<{ conversationId: string }>().conversationId;
    const listing = (await bilal.client.request({ method: "GET", url: "/api/channels" })).json<{ channels: Array<{ id: string }> }>();
    expect(listing.channels.some((entry) => entry.id === secretId)).toBe(false);
    expect((await bilal.client.request({ method: "POST", url: `/api/channels/${secretId}/join` })).statusCode).toBe(404);
    const invited = await sara.client.request({ method: "POST", url: `/api/channels/${secretId}/members`, payload: { emails: [bilal.email] } });
    expect(invited.json()).toEqual({ added: 1 });
    expect((await send(bilal.client, secretId, { body: "thanks" })).statusCode).toBe(201);
  });

  it("stores files, links them to a message and only hands download links to members", async () => {
    const sara = await account(app, "Sara Ahmed");
    const bilal = await account(app, "Bilal Khan");
    const outsider = await account(app, "Hina Noor");
    const dm = await openDm(sara.client, bilal.email);
    const bytes = Buffer.from("89504e470d0a1a0a0000000d49484452", "hex");
    const upload = await sara.client.request({
      method: "POST",
      url: `/api/conversations/${dm}/files?name=${encodeURIComponent("plan.png")}&type=image/png`,
      headers: { "content-type": "application/octet-stream" },
      payload: bytes,
    });
    expect(upload.statusCode).toBe(201);
    const attachment = upload.json<{ attachment: { id: string; isImage: boolean; size: number } }>().attachment;
    expect(attachment).toMatchObject({ isImage: true, size: bytes.length });

    // Before it is sent, only the uploader can fetch it.
    expect((await bilal.client.request({ method: "GET", url: `/api/files/${attachment.id}` })).statusCode).toBe(404);
    // Someone else cannot attach it.
    expect((await send(bilal.client, dm, { attachmentIds: [attachment.id] })).statusCode).toBe(400);
    const sent = await send(sara.client, dm, { body: "", attachmentIds: [attachment.id] });
    expect(sent.json<{ message: Message }>().message.attachments).toHaveLength(1);

    const link = await bilal.client.request({ method: "GET", url: `/api/files/${attachment.id}` });
    expect(link.statusCode).toBe(302);
    const download = await fetch(String(link.headers.location));
    expect(download.status).toBe(200);
    expect(download.headers.get("content-disposition")).toContain("inline");
    expect(Buffer.from(await download.arrayBuffer()).equals(bytes)).toBe(true);
    expect((await outsider.client.request({ method: "GET", url: `/api/files/${attachment.id}` })).statusCode).toBe(404);

    const tooBig = await sara.client.request({
      method: "POST",
      url: `/api/conversations/${dm}/files?name=big.bin&type=application/octet-stream`,
      headers: { "content-type": "application/octet-stream", "content-length": String(30 * 1024 * 1024) },
      payload: Buffer.alloc(10),
    });
    expect(tooBig.statusCode).toBe(400);
  });

  it("gives each meeting a chat, and hosts can limit it to hosts", async () => {
    const host = await account(app, "Sara Ahmed");
    const { code } = (await host.client.request({ method: "POST", url: "/api/meetings", payload: { title: "Sync" } })).json<{ code: string }>();
    const guest = new TestClient(app);
    await guest.signInAsGuest();
    const join = async (client: TestClient, name: string) =>
      (await client.request({ method: "POST", url: `/api/meetings/${code}/join`, payload: { displayName: name } })).json<{ conversationId: string }>();
    const hostJoin = await join(host.client, "Sara Ahmed");
    const guestJoin = await join(guest, "Quick Guest");
    expect(guestJoin.conversationId).toBe(hostJoin.conversationId);
    const chatId = hostJoin.conversationId;

    const guestMessage = await send(guest, chatId, { body: "hello from a guest" });
    expect(guestMessage.json<{ message: Message }>().message.author).toMatchObject({ name: "Quick Guest", isGuest: true });

    await host.client.request({ method: "PATCH", url: `/api/meetings/${code}/settings`, payload: { allowChat: false } });
    const blocked = await send(guest, chatId, { body: "still there?" });
    expect(blocked.statusCode).toBe(403);
    expect(blocked.json()).toMatchObject({ error: { message: "The host has limited chat to hosts and co-hosts." } });
    expect((await send(host.client, chatId, { body: "hosts only for now" })).statusCode).toBe(201);
    const summary = (await guest.request({ method: "GET", url: `/api/conversations/${chatId}` })).json<{ conversation: ConversationSummary }>();
    expect(summary.conversation).toMatchObject({ kind: "meeting", title: "Sync", canPost: false });

    // The chat stays readable after the call, and shows up in the host's meeting history.
    const history = (await host.client.request({ method: "GET", url: "/api/me/meetings" })).json<{ meetings: Array<{ code: string; conversationId: string }> }>();
    expect(history.meetings[0]).toMatchObject({ code, conversationId: chatId });
  });

  it("rings DM calls, handles decline and marks unanswered rings as missed", async () => {
    const sara = await account(app, "Sara Ahmed");
    const bilal = await account(app, "Bilal Khan");
    const dm = await openDm(sara.client, bilal.email);

    const started = await sara.client.request({ method: "POST", url: "/api/calls", payload: { conversationId: dm } });
    expect(started.statusCode).toBe(201);
    const call = started.json<{ call: { id: string; meetingCode: string; status: string } }>().call;
    expect(call.status).toBe("ringing");
    const incoming = (await bilal.client.request({ method: "GET", url: "/api/calls/incoming" })).json<{ calls: Array<{ id: string; title: string }> }>();
    expect(incoming.calls).toMatchObject([{ id: call.id, title: "Sara Ahmed" }]);
    // Starting again while it rings joins the same call.
    const again = (await sara.client.request({ method: "POST", url: "/api/calls", payload: { conversationId: dm } })).json<{ joinExisting: boolean }>();
    expect(again.joinExisting).toBe(true);

    const declined = await bilal.client.request({ method: "POST", url: `/api/calls/${call.id}/decline` });
    expect(declined.json()).toMatchObject({ call: { status: "missed", invitees: [{ state: "declined" }] } });
    const callMessage = (await bilal.client.request({ method: "GET", url: `/api/conversations/${dm}/messages` })).json<MessagePage>().messages.at(-1);
    expect(callMessage).toMatchObject({ kind: "call", call: { id: call.id, status: "missed" } });

    // Second call: nobody answers before the ring runs out.
    const second = (await sara.client.request({ method: "POST", url: "/api/calls", payload: { conversationId: dm } })).json<{ call: { id: string } }>().call;
    await app.deps.db.update(callInvitee).set({ ringsUntil: new Date(Date.now() - 1000) }).where(eq(callInvitee.callId, second.id));
    await app.deps.calls.sweep();
    const state = (await sara.client.request({ method: "GET", url: `/api/calls/${second.id}` })).json<{ call: { status: string } }>();
    expect(state.call.status).toBe("missed");
    const notes = (await bilal.client.request({ method: "GET", url: "/api/notifications" })).json<NotificationList>();
    expect(notes.notifications[0]).toMatchObject({ kind: "missed_call", actor: { name: "Sara Ahmed" } });

    // Accepting works and outsiders cannot answer.
    const third = (await sara.client.request({ method: "POST", url: "/api/calls", payload: { conversationId: dm } })).json<{ call: { id: string } }>().call;
    const outsider = await account(app, "Hina Noor");
    expect((await outsider.client.request({ method: "POST", url: `/api/calls/${third.id}/accept` })).statusCode).toBe(404);
    const accepted = await bilal.client.request({ method: "POST", url: `/api/calls/${third.id}/accept` });
    expect(accepted.json()).toMatchObject({ call: { status: "active", invitees: [{ state: "accepted" }] } });
  });

  it("does not ring people on do not disturb, and only shows presence to people with a connection", async () => {
    const sara = await account(app, "Sara Ahmed");
    const bilal = await account(app, "Bilal Khan");
    const stranger = await account(app, "Hina Noor");
    await bilal.client.request({ method: "PUT", url: "/api/me/status", payload: { status: "dnd", text: "Focus time" } });

    expect((await sara.client.request({ method: "GET", url: `/api/presence?ids=${bilal.id}` })).json()).toEqual({ presence: [] });
    expect((await sara.client.request({ method: "POST", url: "/api/contacts", payload: { email: bilal.email } })).statusCode).toBe(201);
    const visible = (await sara.client.request({ method: "GET", url: `/api/presence?ids=${bilal.id},${stranger.id}` })).json<{
      presence: Array<{ userId: string; status: string; statusText: string }>;
    }>();
    expect(visible.presence).toEqual([expect.objectContaining({ userId: bilal.id, status: "dnd", statusText: "Focus time" })]);

    const dm = await openDm(sara.client, bilal.email);
    const started = (await sara.client.request({ method: "POST", url: "/api/calls", payload: { conversationId: dm } })).json<{
      call: { status: string; invitees: Array<{ state: string }> };
    }>();
    expect(started.call).toMatchObject({ status: "missed", invitees: [{ state: "missed" }] });
    expect((await bilal.client.request({ method: "GET", url: "/api/calls/incoming" })).json()).toEqual({ calls: [] });
  });
});

describe("running a channel (needs docker compose services)", () => {
  let app: FastifyInstance;

  beforeAll(async () => {
    app = await testServer();
  });
  afterAll(async () => {
    await app.close();
  });

  it("lets only the person who runs it rename, archive and remove people", async () => {
    const owner = new TestClient(app);
    await owner.signUp("Channel Owner");
    const member = new TestClient(app);
    const memberEmail = await member.signUp("Channel Member");
    const name = `run-${Date.now()}`;

    const created = await owner.request({ method: "POST", url: "/api/channels", payload: { name } });
    const { conversationId } = created.json<{ conversationId: string }>();
    await owner.request({ method: "POST", url: `/api/channels/${conversationId}/members`, payload: { emails: [memberEmail] } });

    const summary = async (client: TestClient) =>
      (await client.request({ url: `/api/conversations/${conversationId}` })).json<{
        conversation: { canManage: boolean; canPost: boolean; archived: boolean; title: string };
        members: Array<{ id: string; name: string }>;
      }>();
    expect((await summary(owner)).conversation.canManage).toBe(true);
    expect((await summary(member)).conversation.canManage).toBe(false);

    const refused = await member.request({ method: "PATCH", url: `/api/channels/${conversationId}`, payload: { name: "mine-now" } });
    expect(refused.statusCode).toBe(403);

    const renamed = await owner.request({ method: "PATCH", url: `/api/channels/${conversationId}`, payload: { name: `${name}-new`, archived: true } });
    expect(renamed.statusCode).toBe(200);
    const after = await summary(member);
    expect(after.conversation).toMatchObject({ title: `${name}-new`, archived: true, canPost: false });
    const posted = await member.request({ method: "POST", url: `/api/conversations/${conversationId}/messages`, payload: { body: "hi" } });
    expect(posted.statusCode).toBe(403);
    const browse = (await member.request({ url: "/api/channels" })).json<{ channels: Array<{ id: string }> }>();
    expect(browse.channels.map((channel) => channel.id)).not.toContain(conversationId);

    await owner.request({ method: "PATCH", url: `/api/channels/${conversationId}`, payload: { archived: false } });
    const target = (await summary(owner)).members.find((entry) => entry.name === "Channel Member");
    const removed = await owner.request({ method: "DELETE", url: `/api/channels/${conversationId}/members/${target?.id}` });
    expect(removed.statusCode).toBe(200);
    expect((await member.request({ url: `/api/conversations/${conversationId}` })).statusCode).toBe(404);
  });
});
