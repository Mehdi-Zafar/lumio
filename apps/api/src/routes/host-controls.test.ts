import type { FastifyInstance } from "fastify";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { decodeJwt, TestClient, testServer } from "../test-utils";

async function setup(app: FastifyInstance) {
  const host = new TestClient(app);
  await host.signUp("Sara Ahmed");
  const { code } = (await host.request({ method: "POST", url: "/api/meetings", payload: { title: "Sync" } })).json<{
    code: string;
  }>();
  const member = new TestClient(app);
  await member.signUp("Bilal Khan");
  return { host, member, code };
}

const join = (client: TestClient, code: string, extra: Record<string, unknown> = {}) =>
  client.request({ method: "POST", url: `/api/meetings/${code}/join`, payload: { displayName: "x", ...extra } });

describe("host controls (needs docker compose services)", () => {
  let app: FastifyInstance;

  beforeAll(async () => {
    app = await testServer();
    await app.ready();
  });

  afterAll(async () => {
    await app.close();
  });

  it("only hosts can change settings", async () => {
    const { member, code } = await setup(app);
    const response = await member.request({ method: "PATCH", url: `/api/meetings/${code}/settings`, payload: { locked: true } });
    expect(response.statusCode).toBe(403);
  });

  it("requires the passcode, rejects wrong ones and limits attempts", async () => {
    const { host, member, code } = await setup(app);
    const set = await host.request({ method: "PATCH", url: `/api/meetings/${code}/settings`, payload: { passcode: "4321" } });
    expect(set.json()).toMatchObject({ settings: { hasPasscode: true } });
    expect(JSON.stringify(set.json())).not.toContain("scrypt");

    const missing = await join(member, code);
    expect(missing.statusCode).toBe(401);
    expect(missing.json()).toMatchObject({ error: { details: { reason: "passcode_required" } } });

    const wrong = await join(member, code, { passcode: "0000" });
    expect(wrong.statusCode).toBe(403);
    expect(wrong.json()).toMatchObject({ error: { message: "That passcode is not right." } });

    const right = await join(member, code, { passcode: "4321" });
    expect(right.statusCode).toBe(200);
    // Remembered for rejoining.
    expect((await join(member, code)).statusCode).toBe(200);

    // The host joins without a passcode.
    expect((await join(host, code)).statusCode).toBe(200);

    const attacker = new TestClient(app);
    await attacker.signInAsGuest();
    const statuses: number[] = [];
    for (let i = 0; i < 6; i += 1) {
      statuses.push((await join(attacker, code, { passcode: `bad${i}` })).statusCode);
    }
    expect(statuses.slice(0, 5)).toEqual([403, 403, 403, 403, 403]);
    expect(statuses[5]).toBe(429);
    // Even the right passcode is refused while rate limited.
    expect((await join(attacker, code, { passcode: "4321" })).statusCode).toBe(429);
  });

  it("limits wrong passcodes per network, so new guest accounts do not help", async () => {
    const { host, member, code } = await setup(app);
    await host.request({ method: "PATCH", url: `/api/meetings/${code}/settings`, payload: { passcode: "4321" } });
    // Right answers are not counted against the network.
    expect((await join(member, code, { passcode: "4321" })).statusCode).toBe(200);
    const statuses: number[] = [];
    for (let account = 0; account < 5; account += 1) {
      const guest = new TestClient(app);
      await guest.signInAsGuest();
      for (let i = 0; i < 4; i += 1) {
        statuses.push((await join(guest, code, { passcode: `bad${account}${i}` })).statusCode);
      }
    }
    expect(statuses).toEqual(Array<number>(20).fill(403));
    const fresh = new TestClient(app);
    await fresh.signInAsGuest();
    expect((await join(fresh, code, { passcode: "4321" })).statusCode).toBe(429);
  });

  it("refuses new joins when locked, except for the host", async () => {
    const { host, member, code } = await setup(app);
    await host.request({ method: "PATCH", url: `/api/meetings/${code}/settings`, payload: { locked: true } });
    const refused = await join(member, code);
    expect(refused.statusCode).toBe(403);
    expect(refused.json()).toMatchObject({ error: { message: "This meeting is locked. Ask the host to unlock it." } });
    expect((await join(host, code)).statusCode).toBe(200);
  });

  it("holds joiners in the waiting room and tells hosts in real time", async () => {
    const { host, member, code } = await setup(app);
    const summary = (await host.request({ method: "GET", url: `/api/meetings/${code}` })).json<{ id: string }>();
    await host.request({ method: "PATCH", url: `/api/meetings/${code}/settings`, payload: { waitingRoom: true } });

    // Host listens on the meeting's hosts topic over the app WebSocket.
    const socket = await app.injectWS("/ws", { headers: { cookie: host.cookieHeader(), origin: "http://localhost:5173" } });
    const events: Array<{ type: string; waiting?: Array<{ displayName: string }> }> = [];
    socket.on("message", (data: Buffer) => events.push(JSON.parse(data.toString())));
    socket.send(JSON.stringify({ type: "subscribe", topic: `meeting:${summary.id}:hosts` }));
    await expect.poll(() => events.some((event) => event.type === "subscribed")).toBe(true);

    const waiting = await join(member, code);
    expect(waiting.statusCode).toBe(202);
    expect(waiting.json()).toMatchObject({ status: "waiting" });

    await expect
      .poll(() => events.find((event) => event.type === "lobby.updated" && event.waiting?.length === 1))
      .toBeTruthy();
    const lobby = await host.request({ method: "GET", url: `/api/meetings/${code}/lobby` });
    expect(lobby.json()).toMatchObject({ waiting: [{ displayName: "Bilal Khan", isGuest: false }] });

    // A participant cannot see or manage the lobby.
    expect((await member.request({ method: "GET", url: `/api/meetings/${code}/lobby` })).statusCode).toBe(403);

    const memberId = (lobby.json() as { waiting: Array<{ userId: string }> }).waiting[0]?.userId ?? "";
    const admit = await host.request({ method: "POST", url: `/api/meetings/${code}/lobby/${memberId}/admit` });
    expect(admit.statusCode).toBe(200);
    const joined = await join(member, code);
    expect(joined.statusCode).toBe(200);
    expect(joined.json()).toMatchObject({ status: "joined", role: "participant" });
    socket.terminate();
  });

  it("does not let other users subscribe to a meeting's host topic", async () => {
    const { host, member, code } = await setup(app);
    const summary = (await host.request({ method: "GET", url: `/api/meetings/${code}` })).json<{ id: string }>();
    const socket = await app.injectWS("/ws", { headers: { cookie: member.cookieHeader(), origin: "http://localhost:5173" } });
    const events: Array<{ type: string }> = [];
    socket.on("message", (data: Buffer) => events.push(JSON.parse(data.toString())));
    socket.send(JSON.stringify({ type: "subscribe", topic: `meeting:${summary.id}:hosts` }));
    await expect.poll(() => events.some((event) => event.type === "error")).toBe(true);
    expect(events.some((event) => event.type === "subscribed")).toBe(false);
    socket.terminate();
  });

  it("drops microphone from participant tokens when unmuting is not allowed", async () => {
    const { host, member, code } = await setup(app);
    await host.request({ method: "PATCH", url: `/api/meetings/${code}/settings`, payload: { allowUnmute: false, screenShare: "hosts" } });
    const participantToken = decodeJwt((await join(member, code)).json<{ token: string }>().token);
    const hostToken = decodeJwt((await join(host, code)).json<{ token: string }>().token);
    // TrackSource: CAMERA=1, MICROPHONE=2, SCREEN_SHARE=3, SCREEN_SHARE_AUDIO=4
    expect((participantToken.video as { canPublishSources: unknown[] }).canPublishSources).toEqual(["camera"]);
    expect((hostToken.video as { canPublishSources: unknown[] }).canPublishSources).toEqual([
      "camera",
      "microphone",
      "screen_share",
      "screen_share_audio",
    ]);
  });
});
