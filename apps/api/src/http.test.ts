import Fastify, { type FastifyRequest } from "fastify";
import { describe, expect, it } from "vitest";
import { installSecurityHeaders, loggedRequest } from "./http";

const logged = (url: string) => loggedRequest({ method: "GET", url, host: "lumio.test", ip: "203.0.113.7" } as FastifyRequest).url;

describe("loggedRequest", () => {
  it("keeps the path and drops everything that can carry a secret or private words", () => {
    expect(logged("/api/meetings/abc-defg-hij/join")).toBe("/api/meetings/abc-defg-hij/join");
    expect(logged("/api/search?q=salary+review")).toBe("/api/search");
    expect(logged("/api/auth/callback/google?code=4%2F0Ab&state=x")).toBe("/api/auth/callback/google");
    expect(logged("/api/auth/verify-email?token=secret")).toBe("/api/auth/verify-email");
    expect(logged("/api/auth/reset-password/s3cret-token?callbackURL=%2Freset")).toBe("/api/auth/reset-password/[token]");
  });
});

describe("installSecurityHeaders", () => {
  it("covers every answer and leaves a chosen cache policy alone", async () => {
    const app = Fastify();
    installSecurityHeaders(app);
    app.get("/plain", async () => ({ ok: true }));
    app.get("/cached", async (_request, reply) => reply.header("cache-control", "private, max-age=240").send({ ok: true }));
    const plain = await app.inject("/plain");
    expect(plain.headers).toMatchObject({
      "x-content-type-options": "nosniff",
      "x-frame-options": "DENY",
      "referrer-policy": "no-referrer",
      "content-security-policy": "default-src 'none'; frame-ancestors 'none'",
      "cache-control": "no-store",
    });
    expect((await app.inject("/cached")).headers["cache-control"]).toBe("private, max-age=240");
    expect((await app.inject("/missing")).headers["x-content-type-options"]).toBe("nosniff");
    await app.close();
  });
});
