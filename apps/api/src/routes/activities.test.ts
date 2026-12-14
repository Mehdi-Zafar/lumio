import { HocuspocusProvider, HocuspocusProviderWebsocket } from "@hocuspocus/provider";
import { collabDocumentName, type Activities } from "@lumio/shared";
import type { FastifyInstance } from "fastify";
import { ParticipantInfo, TrackSource } from "livekit-server-sdk";
import { randomUUID } from "node:crypto";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { WebSocket } from "ws";
import * as Y from "yjs";
import { decodeJwt, TestClient, testServer } from "../test-utils";

/** Who the (stand-in) media server says is connected, keyed by "room|identity". */
const connected = new Map<string, ParticipantInfo>();
const roomRuns = new Map<string, string>();

function standInForLiveKit(app: FastifyInstance) {
  const { livekit } = app.deps;
  vi.spyOn(livekit, "findParticipant").mockImplementation(async (room, identity) => connected.get(`${room}|${identity}`) ?? null);
  vi.spyOn(livekit, "participants").mockImplementation(async (room) =>
    [...connected].filter(([key]) => key.startsWith(`${room}|`)).map(([, info]) => info),
  );
  vi.spyOn(livekit, "roomSid").mockImplementation(async (room) => {
    const sid = roomRuns.get(room) ?? `RM_${randomUUID()}`;
    roomRuns.set(room, sid);
    return sid;
  });
  const update = vi.spyOn(livekit, "updateParticipant").mockImplementation(async (room, identity, change) => {
    const info = connected.get(`${room}|${identity}`);
    if (info && change.metadata) {
      info.metadata = JSON.stringify(change.metadata);
    }
  });
  vi.spyOn(livekit, "notify").mockResolvedValue(undefined);
  const remove = vi.spyOn(livekit.rooms, "removeParticipant").mockResolvedValue(undefined);
  vi.spyOn(livekit.rooms, "deleteRoom").mockResolvedValue(undefined);
  return { update, remove };
}

type Person = { client: TestClient; id: string; name: string };

async function account(app: FastifyInstance, name: string): Promise<Person> {
  const client = new TestClient(app);
  await client.signUp(name);
  const session = (await client.request({ url: "/api/auth/get-session" })).json<{ user: { id: string } }>();
  return { client, id: session.user.id, name };
}

/** A meeting with a host and two others connected, plus someone who never joined. */
async function meeting(app: FastifyInstance) {
  const host = await account(app, "Sara Ahmed");
  const bilal = await account(app, "Bilal Khan");
  const omar = await account(app, "Omar Raza");
  const outsider = await account(app, "Zed Outsider");
  const { id, code } = (await host.client.request({ method: "POST", url: "/api/meetings", payload: {} })).json<{
    id: string;
    code: string;
  }>();
  for (const person of [host, bilal, omar]) {
    connected.set(
      `${id}|${person.id}`,
      new ParticipantInfo({
        identity: person.id,
        name: person.name,
        metadata: JSON.stringify({ role: person === host ? "host" : "participant", userId: person.id }),
      }),
    );
  }
  const call = (person: Person, method: "GET" | "POST" | "PATCH" | "DELETE", path: string, payload?: object) =>
    person.client.request({ method, url: `/api/meetings/${code}${path}`, ...(payload ? { payload } : {}) });
  const activities = async (person: Person) => (await call(person, "GET", "/activities")).json<Activities>();
  return { id, code, host, bilal, omar, outsider, call, activities };
}

describe("meeting activities (needs docker compose services)", () => {
  let app: FastifyInstance;
  let stubs: ReturnType<typeof standInForLiveKit>;

  beforeAll(async () => {
    app = await testServer();
    stubs = standInForLiveKit(app);
    await app.ready();
  });

  afterAll(async () => {
    await app.close();
  });

  it("only people in the meeting can see or add anything", async () => {
    const { call, outsider, host } = await meeting(app);
    expect((await call(outsider, "GET", "/activities")).statusCode).toBe(403);
    expect((await call(outsider, "POST", "/questions", { text: "Hi?" })).statusCode).toBe(403);
    expect((await call(host, "GET", "/activities")).statusCode).toBe(200);
  });

  it("runs a poll: hosts create, votes replace each other, and results stay hidden until you vote", async () => {
    const { call, activities, host, bilal, omar } = await meeting(app);
    const create = { question: "Ship on Friday?", options: ["Yes", "No"] };
    expect((await call(bilal, "POST", "/polls", create)).statusCode).toBe(403);
    expect((await call(host, "POST", "/polls", { question: "One option?", options: ["Yes"] })).statusCode).toBe(400);
    expect((await call(host, "POST", "/polls", create)).statusCode).toBe(201);

    const [poll] = (await activities(bilal)).polls;
    const [yes, no] = poll!.options;
    expect(poll!.options.map((option) => option.votes)).toEqual([null, null]);

    const vote = (person: Person, optionIds: string[]) => call(person, "POST", `/polls/${poll!.id}/vote`, { optionIds });
    expect((await vote(bilal, [yes!.id, no!.id])).statusCode).toBe(400);
    expect((await vote(bilal, ["nonsense"])).statusCode).toBe(400);
    await vote(bilal, [yes!.id]);
    await vote(bilal, [no!.id]);
    await vote(omar, [no!.id]);

    const seen = (await activities(bilal)).polls[0]!;
    expect(seen.voters).toBe(2);
    expect(seen.options.map((option) => option.votes)).toEqual([0, 2]);
    expect(seen.myVotes).toEqual([no!.id]);

    expect((await call(bilal, "POST", `/polls/${poll!.id}/close`)).statusCode).toBe(403);
    await call(host, "POST", `/polls/${poll!.id}/close`);
    expect((await vote(omar, [yes!.id])).statusCode).toBe(409);
  });

  it("orders questions by upvotes and lets only hosts or the author remove them", async () => {
    const { call, activities, host, bilal, omar } = await meeting(app);
    await call(bilal, "POST", "/questions", { text: "First question" });
    await call(omar, "POST", "/questions", { text: "Popular question" });
    const popular = (await activities(host)).questions.find((q) => q.text === "Popular question")!;
    await call(host, "POST", `/questions/${popular.id}/vote`);
    await call(bilal, "POST", `/questions/${popular.id}/vote`);

    let list = (await activities(bilal)).questions;
    expect(list.map((q) => [q.text, q.votes, q.voted, q.mine])).toEqual([
      ["Popular question", 2, true, false],
      ["First question", 0, false, true],
    ]);
    // A second press takes the upvote back.
    await call(bilal, "POST", `/questions/${popular.id}/vote`);
    expect((await activities(bilal)).questions[0]!.votes).toBe(1);

    expect((await call(bilal, "POST", `/questions/${popular.id}/answered`, { answered: true })).statusCode).toBe(403);
    await call(host, "POST", `/questions/${popular.id}/answered`, { answered: true });
    list = (await activities(bilal)).questions;
    expect(list.map((q) => q.answered)).toEqual([false, true]);

    expect((await call(bilal, "DELETE", `/questions/${popular.id}`)).statusCode).toBe(403);
    expect((await call(omar, "DELETE", `/questions/${popular.id}`)).statusCode).toBe(200);
  });

  it("lets hosts run a timed agenda and adds up the time spent", async () => {
    const { call, activities, host, bilal } = await meeting(app);
    expect((await call(bilal, "POST", "/agenda", { title: "Budget", minutes: 5 })).statusCode).toBe(403);
    await call(host, "POST", "/agenda", { title: "Intro", minutes: 2 });
    await call(host, "POST", "/agenda", { title: "Budget", minutes: 5 });
    const [intro, budget] = (await activities(bilal)).agenda;

    await call(host, "POST", "/agenda/control", { action: "start", itemId: intro!.id });
    expect((await activities(bilal)).agenda[0]!.runningSince).not.toBeNull();
    await new Promise((resolve) => setTimeout(resolve, 1100));
    await call(host, "POST", "/agenda/control", { action: "start", itemId: budget!.id });

    const agenda = (await activities(bilal)).agenda;
    expect(agenda[0]!.runningSince).toBeNull();
    expect(agenda[0]!.spentSeconds).toBeGreaterThanOrEqual(1);
    expect(agenda[1]!.runningSince).not.toBeNull();
    expect((await call(bilal, "POST", "/agenda/control", { action: "stop" })).statusCode).toBe(403);
    await call(host, "POST", "/agenda/control", { action: "stop" });
    expect((await activities(bilal)).agenda.every((item) => item.runningSince === null)).toBe(true);
  });

  it("keeps a huddle private: invited people only, and no microphone in the main room", async () => {
    const { id, call, host, bilal, omar } = await meeting(app);
    const invite = await call(host, "POST", "/huddles", { identity: bilal.id });
    const { huddleId } = invite.json<{ huddleId: string }>();
    expect((await call(omar, "POST", "/side-room", { kind: "huddle", id: huddleId })).statusCode).toBe(403);
    // Only members can bring others in.
    expect((await call(omar, "POST", "/huddles", { identity: host.id, huddleId })).statusCode).toBe(403);

    stubs.update.mockClear();
    const entered = await call(bilal, "POST", "/side-room", { kind: "huddle", id: huddleId });
    expect(entered.statusCode).toBe(200);
    const grant = decodeJwt(entered.json<{ token: string }>().token).video as { room: string; canPublishSources: string[] };
    expect(grant.room).toBe(`side~${id}~huddle~${huddleId}`);
    expect(grant.canPublishSources).toEqual(["microphone"]);

    const narrowed = stubs.update.mock.calls.at(-1)!;
    expect(narrowed[1]).toBe(bilal.id);
    expect(narrowed[2].permission?.canPublishSources).not.toContain(TrackSource.MICROPHONE);
    expect(narrowed[2].permission?.canPublishSources).toContain(TrackSource.CAMERA);
    expect(narrowed[2].metadata?.away).toEqual({ kind: "huddle", id: huddleId });

    // A host changing settings meanwhile must not hand the microphone back.
    stubs.update.mockClear();
    await call(host, "PATCH", "/settings", { screenShare: "hosts" });
    const reapplied = stubs.update.mock.calls.find((entry) => entry[1] === bilal.id)!;
    expect(reapplied[2].permission?.canPublishSources).not.toContain(TrackSource.MICROPHONE);

    stubs.update.mockClear();
    await call(bilal, "DELETE", "/side-room");
    const restored = stubs.update.mock.calls.at(-1)!;
    expect(restored[2].permission?.canPublishSources).toContain(TrackSource.MICROPHONE);
    expect(restored[2].metadata?.away).toBeUndefined();
  });

  it("opens breakout rooms for the people assigned, and brings everyone back when they close", async () => {
    const { id, call, host, bilal, omar } = await meeting(app);
    const open = { names: ["Design", "Sales"], assignments: { [bilal.id]: 0, [omar.id]: 1 } };
    expect((await call(bilal, "POST", "/breakouts", open)).statusCode).toBe(403);
    const opened = await call(host, "POST", "/breakouts", open);
    expect(opened.statusCode).toBe(201);
    const { rooms } = opened.json<{ rooms: Array<{ id: string }> }>();
    const [design, sales] = rooms;
    expect((await call(host, "POST", "/breakouts", open)).statusCode).toBe(409);

    const enter = (person: Person, room: string) => call(person, "POST", "/side-room", { kind: "breakout", id: room });
    expect((await enter(bilal, sales!.id)).statusCode).toBe(403);
    stubs.update.mockClear();
    expect((await enter(bilal, design!.id)).statusCode).toBe(200);
    // Nothing at all may be published to the main room from a breakout room.
    expect(stubs.update.mock.calls.at(-1)![2].permission).toMatchObject({ canPublish: false, canPublishSources: [] });
    // Hosts may visit any room.
    expect((await enter(host, sales!.id)).statusCode).toBe(200);

    await call(host, "PATCH", "/breakouts", { userId: bilal.id, roomId: sales!.id });
    expect((await enter(bilal, sales!.id)).statusCode).toBe(200);
    expect(stubs.remove).toHaveBeenCalledWith(`side~${id}~breakout~${design!.id}`, bilal.id);

    stubs.update.mockClear();
    expect((await call(host, "DELETE", "/breakouts")).statusCode).toBe(200);
    for (const person of [host, bilal]) {
      const last = stubs.update.mock.calls.filter((entry) => entry[1] === person.id).at(-1)!;
      expect(last[2].permission).toMatchObject({ canPublish: true });
      expect(last[2].metadata?.away).toBeUndefined();
    }
    expect((await enter(bilal, sales!.id)).statusCode).toBe(403);
  });
});

describe("shared notes and whiteboard (needs docker compose services)", () => {
  // Two API instances: edits must cross between them through Redis.
  let first: FastifyInstance;
  let second: FastifyInstance;
  const ports: number[] = [];

  beforeAll(async () => {
    for (const app of [(first = await testServer()), (second = await testServer())]) {
      standInForLiveKit(app);
      const address = await app.listen({ port: 0, host: "127.0.0.1" });
      ports.push(Number(new URL(address).port));
    }
  });

  afterAll(async () => {
    await first.close();
    await second.close();
  });

  function open(person: Person, port: number, name: string, origin = "http://localhost:5173") {
    const cookie = person.client.cookieHeader();
    class SessionSocket extends WebSocket {
      constructor(url: string) {
        super(url, { headers: { cookie, origin } });
      }
    }
    const socket = new HocuspocusProviderWebsocket({ url: `ws://127.0.0.1:${port}/ws/collab`, WebSocketPolyfill: SessionSocket });
    const document = new Y.Doc();
    let provider!: HocuspocusProvider;
    const result = new Promise<"synced" | "refused">((resolve) => {
      provider = new HocuspocusProvider({
        websocketProvider: socket,
        name,
        document,
        token: "session",
        onSynced: () => resolve("synced"),
        onAuthenticationFailed: () => resolve("refused"),
      });
      provider.attach();
    });
    const close = () => {
      provider.destroy();
      socket.destroy();
    };
    return { document, result, close };
  }

  it("syncs between people in the meeting, saves it, and refuses everyone else", async () => {
    const { activities, host, bilal, outsider } = await meeting(first);
    const { sessionId } = await activities(host);
    const name = collabDocumentName(sessionId);

    const stranger = open(outsider, ports[0]!, name);
    expect(await stranger.result).toBe("refused");
    stranger.close();

    const writer = open(host, ports[0]!, name);
    const reader = open(bilal, ports[1]!, name);
    expect(await writer.result).toBe("synced");
    expect(await reader.result).toBe("synced");
    writer.document.getText("check").insert(0, "agreed on Friday");
    await vi.waitFor(() => expect(reader.document.getText("check").toString()).toBe("agreed on Friday"), { timeout: 5000 });

    const saved = async () => {
      const response = await host.client.request({ url: `/api/sessions/${sessionId}/document` });
      const copy = new Y.Doc();
      const { state } = response.json<{ state: string | null }>();
      if (state) {
        Y.applyUpdate(copy, Buffer.from(state, "base64"));
      }
      return copy.getText("check").toString();
    };
    writer.close();
    reader.close();
    await vi.waitFor(async () => expect(await saved()).toBe("agreed on Friday"), { timeout: 15_000 });
    expect((await outsider.client.request({ url: `/api/sessions/${sessionId}/document` })).statusCode).toBe(404);
  });
});
