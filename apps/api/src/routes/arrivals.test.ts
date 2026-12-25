import { AccessToken, ParticipantInfo, TrackSource } from "livekit-server-sdk";
import type { FastifyInstance } from "fastify";
import { createHash } from "node:crypto";
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { sideRoomName } from "../services/side-rooms";
import { TestClient, testServer } from "../test-utils";

/** Who the (stand-in) media server says is connected, keyed by "room|identity". */
const connected = new Map<string, ParticipantInfo>();

const { CAMERA, MICROPHONE, SCREEN_SHARE, SCREEN_SHARE_AUDIO } = TrackSource;

type Metadata = { role: string; userId: string; canSpeak?: boolean; away?: { kind: string; id: string } };

/** LiveKit cannot revoke a token, so what an old one would bring back is undone when its holder connects. */
describe("connecting with a token from before (needs docker compose services)", () => {
  let app: FastifyInstance;
  let removed: ReturnType<typeof vi.spyOn>;
  let updated: ReturnType<typeof vi.spyOn>;

  beforeAll(async () => {
    app = await testServer();
    const { livekit } = app.deps;
    vi.spyOn(livekit, "findParticipant").mockImplementation(async (room, identity) => connected.get(`${room}|${identity}`) ?? null);
    vi.spyOn(livekit, "participants").mockImplementation(async (room) =>
      [...connected].filter(([key]) => key.startsWith(`${room}|`)).map(([, info]) => info),
    );
    vi.spyOn(livekit, "roomSid").mockImplementation(async (room) => `RM_${room}`);
    vi.spyOn(livekit, "setRoomMetadata").mockResolvedValue(undefined);
    removed = vi.spyOn(livekit.rooms, "removeParticipant").mockResolvedValue(undefined);
    updated = vi.spyOn(livekit, "updateParticipant").mockResolvedValue(undefined);
    await app.ready();
  });

  beforeEach(() => {
    connected.clear();
    removed.mockClear();
    updated.mockClear();
  });

  afterAll(async () => {
    await app.close();
  });

  async function account(name: string) {
    const client = new TestClient(app);
    await client.signUp(name);
    const session = (await client.request({ url: "/api/auth/get-session" })).json<{ user: { id: string } }>();
    return { client, id: session.user.id };
  }

  async function meeting() {
    const host = await account("Sara Ahmed");
    const member = await account("Bilal Khan");
    const { id, code } = (await host.client.request({ method: "POST", url: "/api/meetings", payload: {} })).json<{ id: string; code: string }>();
    const post = (path: string, payload: object) => host.client.request({ method: "POST", url: `/api/meetings/${code}${path}`, payload });
    const settings = (payload: object) => host.client.request({ method: "PATCH", url: `/api/meetings/${code}/settings`, payload });
    return { id, host, member, post, settings };
  }

  function connect(room: string, identity: string, metadata: Partial<Metadata>, sources = [CAMERA, MICROPHONE, SCREEN_SHARE, SCREEN_SHARE_AUDIO]) {
    const info = new ParticipantInfo({
      identity,
      metadata: JSON.stringify({ role: "participant", userId: identity, ...metadata }),
      permission: { canPublish: true, canPublishSources: sources },
    });
    connected.set(`${room}|${identity}`, info);
  }

  async function joined(room: string, identity: string) {
    const body = JSON.stringify({ event: "participant_joined", room: { name: room, sid: `RM_${room}` }, participant: { identity, name: "Bilal Khan" } });
    const token = new AccessToken(app.deps.config.LIVEKIT_API_KEY, app.deps.config.LIVEKIT_API_SECRET);
    token.sha256 = createHash("sha256").update(body).digest("base64");
    const response = await app.inject({
      method: "POST",
      url: "/api/livekit/webhook",
      headers: { "content-type": "application/webhook+json", authorization: await token.toJwt() },
      payload: body,
    });
    expect(response.statusCode).toBe(200);
  }

  it("turns away someone the host removed, and does not list them as having come back", async () => {
    const { id, member, post } = await meeting();
    connect(id, member.id, {});
    expect((await post(`/participants/${member.id}`, { action: "remove" })).statusCode).toBe(200);
    removed.mockClear();
    const attended = vi.spyOn(app.deps.sessions, "ensure");

    await joined(id, member.id);
    expect(removed).toHaveBeenCalledWith(id, member.id);
    expect(attended).not.toHaveBeenCalled();
    attended.mockRestore();
  });

  it("leaves an ordinary arrival alone", async () => {
    const { id, member, host } = await meeting();
    connect(id, member.id, {});
    connect(id, host.id, { role: "host" });
    await joined(id, member.id);
    await joined(id, host.id);
    expect(removed).not.toHaveBeenCalled();
    expect(updated).not.toHaveBeenCalled();
  });

  it("takes back rights the host has withdrawn since the token was made", async () => {
    const { id, member, settings } = await meeting();
    await settings({ screenShare: "hosts", allowUnmute: false });
    connect(id, member.id, { role: "cohost" });
    await joined(id, member.id);
    expect(updated).toHaveBeenCalledWith(
      id,
      member.id,
      expect.objectContaining({
        metadata: expect.objectContaining({ role: "participant" }),
        permission: expect.objectContaining({ canPublishSources: [CAMERA] }),
      }),
    );
  });

  it("lets only those who belong into a side room", async () => {
    const { id, member, host, post } = await meeting();
    connect(id, member.id, {});
    connect(id, host.id, { role: "host" });
    expect((await post("/breakouts", { names: ["Red", "Blue"], assignments: { [member.id]: 0 } })).statusCode).toBeLessThan(300);
    const breakouts = JSON.parse((await app.deps.redis.get(`meeting:${id}:breakouts`)) ?? "{}") as { rooms: { id: string }[] };
    const [red, blue] = breakouts.rooms.map((room) => ({ kind: "breakout" as const, id: room.id }));

    await joined(sideRoomName(id, blue!), member.id);
    expect(removed).toHaveBeenCalledWith(sideRoomName(id, blue!), member.id);
    removed.mockClear();

    // The right room, but the main room can still hear them.
    connect(sideRoomName(id, red!), member.id, {});
    await joined(sideRoomName(id, red!), member.id);
    expect(removed).not.toHaveBeenCalled();
    expect(updated).toHaveBeenCalledWith(
      id,
      member.id,
      expect.objectContaining({ metadata: expect.objectContaining({ away: red }), permission: expect.objectContaining({ canPublish: false }) }),
    );
  });
});
