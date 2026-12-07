import type { FastifyInstance } from "fastify";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { decodeJwt, TestClient, testServer } from "../test-utils";

describe("meetings API (needs docker compose services)", () => {
  let app: FastifyInstance;

  beforeAll(async () => {
    app = await testServer();
  });

  afterAll(async () => {
    await app.close();
  });

  it("lets an account holder create a meeting and a guest join it by link", async () => {
    const host = new TestClient(app);
    await host.signUp("Sara Ahmed");

    const created = await host.request({ method: "POST", url: "/api/meetings", payload: { title: "Product sync" } });
    expect(created.statusCode).toBe(201);
    const { code } = created.json<{ code: string }>();
    expect(code).toMatch(/^[a-z]{3}-[a-z]{4}-[a-z]{3}$/);

    const summary = await host.request({ method: "GET", url: `/api/meetings/${code}` });
    expect(summary.json()).toMatchObject({ title: "Product sync", hostName: "Sara Ahmed", isHost: true });

    const hostJoin = await host.request({
      method: "POST",
      url: `/api/meetings/${code}/join`,
      payload: { displayName: "ignored for accounts" },
    });
    expect(hostJoin.statusCode).toBe(200);
    const hostBody = hostJoin.json<{ token: string; role: string; serverUrl: string }>();
    expect(hostBody.role).toBe("host");
    const claims = decodeJwt(hostBody.token);
    expect(claims.name).toBe("Sara Ahmed");
    expect(claims.video).toMatchObject({ roomJoin: true, canPublish: true, roomAdmin: false, canUpdateOwnMetadata: false });
    // Short-lived: ten minutes or less.
    expect(Number(claims.exp) - Number(claims.nbf ?? claims.iat ?? 0)).toBeLessThanOrEqual(600);

    const guest = new TestClient(app);
    await guest.signInAsGuest();
    const guestJoin = await guest.request({
      method: "POST",
      url: `/api/meetings/${code}/join`,
      payload: { displayName: "Hina Noor" },
    });
    expect(guestJoin.statusCode).toBe(200);
    const guestBody = guestJoin.json<{ token: string; role: string }>();
    expect(guestBody.role).toBe("guest");
    expect(decodeJwt(guestBody.token).name).toBe("Hina Noor");
  });

  it("does not let guests create meetings", async () => {
    const guest = new TestClient(app);
    await guest.signInAsGuest();
    const response = await guest.request({ method: "POST", url: "/api/meetings", payload: {} });
    expect(response.statusCode).toBe(403);
  });

  it("requires a session to join and validates input", async () => {
    const anonymous = new TestClient(app);
    const unauthorized = await anonymous.request({
      method: "POST",
      url: "/api/meetings/abc-defg-hjk/join",
      payload: { displayName: "x" },
    });
    expect(unauthorized.statusCode).toBe(401);
    expect(unauthorized.json()).toMatchObject({ error: { code: "unauthorized" } });

    const invalid = await anonymous.request({ method: "GET", url: "/api/meetings/not-a-code" });
    expect(invalid.statusCode).toBe(400);

    const missing = await anonymous.request({ method: "GET", url: "/api/meetings/zzz-zzzz-zzz" });
    expect(missing.statusCode).toBe(404);
  });

  it("rejects an empty guest name with a readable message", async () => {
    const host = new TestClient(app);
    await host.signUp("Bilal Khan");
    const { code } = (await host.request({ method: "POST", url: "/api/meetings", payload: {} })).json<{ code: string }>();
    const guest = new TestClient(app);
    await guest.signInAsGuest();
    const response = await guest.request({
      method: "POST",
      url: `/api/meetings/${code}/join`,
      payload: { displayName: "   " },
    });
    expect(response.statusCode).toBe(400);
    expect(response.json()).toMatchObject({ error: { message: "Enter a name so others know who you are." } });
  });
});
