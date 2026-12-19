import { createHash, randomUUID } from "node:crypto";
import { meeting, meetingSession, message, recording, user } from "@lumio/db";
import type { MeetingHistoryEntry, Recap, ScheduledMeeting } from "@lumio/shared";
import { eq } from "drizzle-orm";
import type { FastifyInstance } from "fastify";
import { AccessToken, EgressInfo, EgressStatus, ServerError } from "livekit-server-sdk";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { saveSettings, settingsOf } from "../services/meetings";
import { TestClient, testServer } from "../test-utils";

describe("scheduling, recording and meeting pages (needs docker compose services)", () => {
  let app: FastifyInstance;

  beforeAll(async () => {
    app = await testServer();
  });

  afterAll(async () => {
    await app.close();
  });

  async function person(name: string) {
    const client = new TestClient(app);
    const email = await client.signUp(name);
    const rows = await app.deps.db.select({ id: user.id }).from(user).where(eq(user.email, email));
    return { client, id: rows[0]?.id ?? "", name };
  }

  async function meetingRow(code: string) {
    const rows = await app.deps.db.select().from(meeting).where(eq(meeting.code, code));
    const row = rows[0];
    if (!row) {
      throw new Error("no such meeting");
    }
    return row;
  }

  const inDays = (days: number) => new Date(Date.now() + days * 86_400_000).toISOString();

  it("schedules a repeating meeting, lists it, exports it and cancels it", async () => {
    const host = await person("Sara Ahmed");
    const other = await person("Omar Khan");
    const created = await host.client.request({
      method: "POST",
      url: "/api/meetings",
      payload: {
        title: "Standup",
        schedule: { startsAt: inDays(2), durationMinutes: 15, timeZone: "Asia/Karachi", recurrence: "weekly" },
        passcode: "4821",
      },
    });
    expect(created.statusCode).toBe(201);
    const { code } = created.json<{ code: string }>();

    const upcoming = async (client: TestClient) =>
      (await client.request({ method: "GET", url: "/api/me/upcoming" })).json<{ meetings: ScheduledMeeting[] }>().meetings;
    expect(await upcoming(host.client)).toMatchObject([{ code, title: "Standup", isHost: true }]);
    expect(await upcoming(other.client)).toEqual([]);

    const ics = await other.client.request({ method: "GET", url: `/api/meetings/${code}/calendar.ics` });
    expect(ics.statusCode).toBe(200);
    expect(ics.headers["content-type"]).toContain("text/calendar");
    expect(ics.body).toContain("RRULE:FREQ=WEEKLY");
    expect(ics.body).not.toContain("4821");

    const change = { title: "Daily standup" };
    expect((await other.client.request({ method: "PATCH", url: `/api/meetings/${code}/schedule`, payload: change })).statusCode).toBe(403);
    expect((await host.client.request({ method: "PATCH", url: `/api/meetings/${code}/schedule`, payload: change })).statusCode).toBe(200);
    expect((await upcoming(host.client))[0]?.title).toBe("Daily standup");

    expect((await other.client.request({ method: "DELETE", url: `/api/meetings/${code}` })).statusCode).toBe(403);
    expect((await host.client.request({ method: "DELETE", url: `/api/meetings/${code}` })).statusCode).toBe(200);
    expect(await upcoming(host.client)).toEqual([]);
    const join = await other.client.request({ method: "POST", url: `/api/meetings/${code}/join`, payload: { displayName: "x" } });
    expect(join.statusCode).toBe(403);
    expect(join.body).toContain("cancelled");
    expect((await host.client.request({ method: "GET", url: `/api/meetings/${code}/calendar.ics` })).statusCode).toBe(404);
  });

  it("rejects a schedule that does not make sense", async () => {
    const host = await person("Sara Ahmed");
    const response = await host.client.request({
      method: "POST",
      url: "/api/meetings",
      payload: { schedule: { startsAt: inDays(1), durationMinutes: 30, timeZone: "Nowhere/Town" } },
    });
    expect(response.statusCode).toBe(400);
  });

  it("gives each account one personal room that starts afresh after each meeting", async () => {
    const owner = await person("Sara Ahmed");
    const myRoom = async () => (await owner.client.request({ method: "GET", url: "/api/me/room" })).json<{ code: string }>().code;
    const code = await myRoom();
    expect(await myRoom()).toBe(code);

    const summary = async () => (await owner.client.request({ method: "GET", url: `/api/meetings/${code}` })).json<{ id: string }>();
    const first = await summary();
    expect(first).toMatchObject({ title: "Sara's room", kind: "personal", isHost: true });
    await app.deps.db.update(meeting).set({ status: "ended" }).where(eq(meeting.id, first.id));
    const second = await summary();
    expect(second.id).not.toBe(first.id);
    expect(await myRoom()).toBe(code);
  });

  /** A finished meeting with a guest, a recording and transcription switched on. */
  async function heldMeeting() {
    const host = await person("Sara Ahmed");
    const attendee = await person("Omar Khan");
    const outsider = await person("Hina Noor");
    const created = await host.client.request({ method: "POST", url: "/api/meetings", payload: { title: "Launch review" } });
    const { code } = created.json<{ code: string }>();
    const row = await meetingRow(code);
    const roomSid = `RM_test_${randomUUID()}`;
    const session = await app.deps.sessions.ensure(row.id, roomSid);
    if (!session) {
      throw new Error("no session");
    }
    await app.deps.sessions.attendeeJoined(session.id, host.id, host.name);
    await app.deps.sessions.attendeeJoined(session.id, attendee.id, attendee.name);
    return { host, attendee, outsider, row, code, roomSid, session };
  }

  async function agentToken(room: string, grant: { agent?: boolean }) {
    const token = new AccessToken(app.deps.config.LIVEKIT_API_KEY, app.deps.config.LIVEKIT_API_SECRET, { identity: "agent-test" });
    token.addGrant({ room, roomJoin: true, ...grant });
    return token.toJwt();
  }

  const upload = (app: FastifyInstance, meetingId: string, token: string, payload: Record<string, unknown>) =>
    app.inject({
      method: "POST",
      url: `/api/internal/meetings/${meetingId}/transcript`,
      headers: { authorization: `Bearer ${token}` },
      payload,
    });

  const line = (speakerId: string, text: string) => ({
    id: randomUUID(),
    speakerId,
    speakerName: "Sara Ahmed",
    text,
    startedAt: new Date().toISOString(),
    endedAt: new Date(Date.now() + 1000).toISOString(),
  });

  it("stores transcript lines only from the agent, and only while transcription is on", async () => {
    const { host, row, roomSid, session } = await heldMeeting();
    const payload = { roomSid, segments: [line(host.id, "The budget was approved.")] };
    const good = await agentToken(row.id, { agent: true });

    expect((await upload(app, row.id, good, payload)).statusCode).toBe(403);
    await saveSettings(app.deps.db, row, { ...settingsOf(row), transcription: true });

    // A participant's own token is signed with the same key but is not an agent's.
    expect((await upload(app, row.id, await agentToken(row.id, {}), payload)).statusCode).toBe(401);
    expect((await upload(app, row.id, await agentToken(randomUUID(), { agent: true }), payload)).statusCode).toBe(401);

    const stored = await upload(app, row.id, good, payload);
    expect(stored.json()).toEqual({ stored: 1 });
    // A retried upload is not stored twice.
    expect((await upload(app, row.id, good, payload)).json()).toEqual({ stored: 0 });

    const recap = (await host.client.request({ method: "GET", url: `/api/sessions/${session.id}` })).json<Recap>();
    expect(recap.transcript.map((segment) => segment.text)).toEqual(["The budget was approved."]);
  });

  it("opens a meeting page to the host and attendees, and to nobody else", async () => {
    const { host, attendee, outsider, row, session } = await heldMeeting();
    const url = `/api/sessions/${session.id}`;
    const open = (client: TestClient) => client.request({ method: "GET", url });

    const forHost = (await open(host.client)).json<Recap>();
    expect(forHost).toMatchObject({ isHost: true, meeting: { title: "Launch review" } });
    expect(forHost.attendees.map((a) => a.name).sort()).toEqual(["Omar Khan", "Sara Ahmed"]);
    expect((await open(attendee.client)).json<Recap>().isHost).toBe(false);
    expect((await open(outsider.client)).statusCode).toBe(404);

    const guest = new TestClient(app);
    await guest.signInAsGuest();
    expect((await open(guest)).statusCode).toBe(403);
    expect((await open(new TestClient(app))).statusCode).toBe(401);

    await app.deps.sessions.markRemoved(row.id, attendee.id);
    expect((await open(attendee.client)).statusCode).toBe(404);
  });

  it("shows each run its own meeting chat", async () => {
    const { host, attendee, code, row, session } = await heldMeeting();
    const join = await attendee.client.request({ method: "POST", url: `/api/meetings/${code}/join`, payload: { displayName: attendee.name } });
    const { conversationId } = join.json<{ conversationId: string }>();
    await host.client.request({ method: "POST", url: `/api/meetings/${code}/join`, payload: { displayName: host.name } });
    const sent = await attendee.client.request({
      method: "POST",
      url: `/api/conversations/${conversationId}/messages`,
      payload: { body: "Slides are in the shared folder", clientId: randomUUID() },
    });
    expect(sent.statusCode).toBe(201);

    const chatOf = async (sessionId: string) =>
      (await host.client.request({ method: "GET", url: `/api/sessions/${sessionId}` })).json<Recap>().chat.map((message) => message.body);
    expect(await chatOf(session.id)).toEqual(["Slides are in the shared folder"]);

    // A later run of the same meeting, well after the chat above, does not repeat it.
    await app.deps.db
      .update(meetingSession)
      .set({ startedAt: new Date(Date.now() - 3_600_000) })
      .where(eq(meetingSession.id, session.id));
    await app.deps.db.update(message).set({ createdAt: new Date(Date.now() - 3_500_000) }).where(eq(message.conversationId, conversationId));
    const later = await app.deps.sessions.ensure(row.id, `RM_test_${randomUUID()}`);
    expect(await chatOf(session.id)).toEqual(["Slides are in the shared folder"]);
    expect(await chatOf(later?.id ?? "")).toEqual([]);
  });

  it("follows the recorder to a finished file that only attendees can play and only the host can delete", async () => {
    const { host, attendee, outsider, row, code, session } = await heldMeeting();
    await attendee.client.request({ method: "POST", url: `/api/meetings/${code}/join`, payload: { displayName: attendee.name } });
    const id = randomUUID();
    const egressId = `EG_${id}`;
    await app.deps.db.insert(recording).values({
      id,
      meetingId: row.id,
      sessionId: session.id,
      egressId,
      startedById: host.id,
      storageKey: `recordings/${row.id}/${id}.mp4`,
    });
    const media = (client: TestClient) => client.request({ method: "GET", url: `/api/recordings/${id}/media` });
    const remove = (client: TestClient) => client.request({ method: "DELETE", url: `/api/recordings/${id}` });
    const stored = async () => (await app.deps.db.select().from(recording).where(eq(recording.id, id)))[0];

    expect((await media(host.client)).statusCode).toBe(409);
    expect((await remove(host.client)).statusCode).toBe(409);

    await app.deps.recordings.handleEgress(new EgressInfo({ egressId, status: EgressStatus.EGRESS_ACTIVE }));
    expect((await stored())?.status).toBe("recording");

    const started = BigInt(Date.now()) * 1_000_000n;
    await app.deps.recordings.handleEgress(
      new EgressInfo({
        egressId,
        status: EgressStatus.EGRESS_COMPLETE,
        fileResults: [{ startedAt: started, duration: 42_000_000_000n, size: 1234n }],
      }),
    );
    expect(await stored()).toMatchObject({ status: "ready", durationMs: 42_000, sizeBytes: 1234 });
    // A late report cannot reopen a finished recording.
    await app.deps.recordings.handleEgress(new EgressInfo({ egressId, status: EgressStatus.EGRESS_ACTIVE }));
    expect((await stored())?.status).toBe("ready");

    const played = await media(attendee.client);
    expect(played.statusCode).toBe(302);
    expect(played.headers.location).toContain("X-Amz-Signature=");
    expect(played.headers["cache-control"]).toBe("private, no-store");
    expect((await media(outsider.client)).statusCode).toBe(404);

    const history = (await attendee.client.request({ method: "GET", url: "/api/me/meetings" })).json<{ meetings: MeetingHistoryEntry[] }>();
    expect(history.meetings[0]).toMatchObject({ code, sessionId: session.id, hasRecording: true, hasTranscript: false });

    expect((await remove(attendee.client)).statusCode).toBe(403);
    expect((await remove(host.client)).statusCode).toBe(200);
    expect(await stored()).toBeUndefined();
  });

  it("gives up a recording the recorder has forgotten, but not one that is still recent", async () => {
    const { host, row, session } = await heldMeeting();
    async function addRecording(ageMs: number) {
      const id = randomUUID();
      const egressId = `EG_${id}`;
      await app.deps.db.insert(recording).values({
        id,
        meetingId: row.id,
        sessionId: session.id,
        egressId,
        status: "processing",
        createdAt: new Date(Date.now() - ageMs),
        startedById: host.id,
        storageKey: `recordings/${row.id}/${id}.mp4`,
      });
      return { id, egressId };
    }
    const statusOf = async (id: string) => (await app.deps.db.select().from(recording).where(eq(recording.id, id)))[0]?.status;

    const forgotten = await addRecording(3_600_000);
    const recent = await addRecording(60_000);
    // After a restart the recorder answers "not found" with an error, not an empty list.
    const real = app.deps.livekit.egress.listEgress.bind(app.deps.livekit.egress);
    const forgetful = async (options?: { egressId?: string }) => {
      if (options?.egressId === forgotten.egressId || options?.egressId === recent.egressId) {
        throw new ServerError("TwirpError", "egress does not exist", 404, "not_found");
      }
      return real(options);
    };
    const list = vi.spyOn(app.deps.livekit.egress, "listEgress").mockImplementation(forgetful as typeof real);
    try {
      await app.deps.recordings.reconcile();
    } finally {
      list.mockRestore();
    }

    expect(await statusOf(forgotten.id)).toBe("failed");
    expect(await statusOf(recent.id)).toBe("processing");
  });

  it("lets only hosts record, and says so when transcription is not configured", async () => {
    const { attendee, host, code } = await heldMeeting();
    const record = (client: TestClient) => client.request({ method: "POST", url: `/api/meetings/${code}/recording` });
    expect((await record(attendee.client)).statusCode).toBe(403);
    // Nobody is connected to the room.
    expect((await record(host.client)).statusCode).toBe(409);
    const transcribe = await host.client.request({ method: "POST", url: `/api/meetings/${code}/transcription`, payload: { enabled: true } });
    expect(transcribe.statusCode).toBe(503);
  });

  it("counts people, not agents or recorders, from LiveKit's webhooks", async () => {
    const { host, row, attendee } = await heldMeeting();
    const roomSid = `RM_hook_${randomUUID()}`;
    async function hook(event: Record<string, unknown>) {
      const body = JSON.stringify(event);
      const token = new AccessToken(app.deps.config.LIVEKIT_API_KEY, app.deps.config.LIVEKIT_API_SECRET);
      token.sha256 = createHash("sha256").update(body).digest("base64");
      return app.inject({
        method: "POST",
        url: "/api/livekit/webhook",
        headers: { "content-type": "application/webhook+json", authorization: await token.toJwt() },
        payload: body,
      });
    }
    const room = { name: row.id, sid: roomSid };
    await hook({ event: "room_started", room });
    await hook({ event: "participant_joined", room, participant: { identity: host.id, name: "Sara Ahmed" } });
    await hook({ event: "participant_joined", room, participant: { identity: attendee.id, name: "Transcriber", kind: "AGENT" } });
    await hook({ event: "room_finished", room });

    const list = (await host.client.request({ method: "GET", url: `/api/meetings/${(await codeOf(row.id)) ?? ""}/sessions` })).json<{
      sessions: { id: string; endedAt: string | null }[];
    }>().sessions;
    const hooked = list[0];
    expect(hooked?.endedAt).not.toBeNull();
    const recap = (await host.client.request({ method: "GET", url: `/api/sessions/${hooked?.id}` })).json<Recap>();
    expect(recap.attendees.map((a) => a.name)).toEqual(["Sara Ahmed"]);
  });

  async function codeOf(meetingId: string) {
    const rows = await app.deps.db.select({ code: meeting.code }).from(meeting).where(eq(meeting.id, meetingId));
    return rows[0]?.code;
  }
});
