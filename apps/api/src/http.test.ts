import Fastify, { type FastifyRequest } from "fastify";
import { describe, expect, it } from "vitest";
import { installSecurityHeaders, loggedRequest, networkOf } from "./http";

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

describe("networkOf", () => {
  it("counts an IPv4 address by itself and an IPv6 /64 as one", () => {
    expect(networkOf("203.0.113.7")).toBe("203.0.113.7");
    expect(networkOf("::ffff:203.0.113.7")).toBe("203.0.113.7");
    expect(networkOf("2001:db8:1:2:aaaa::1")).toBe(networkOf("2001:DB8:0001:2:bbbb:cccc:dddd:eeee"));
    expect(networkOf("2001:db8:1:2::1")).not.toBe(networkOf("2001:db8:1:3::1"));
    expect(networkOf("2001:db8::1")).toBe("2001:db8:0:0::/64");
    expect(networkOf("::1")).toBe("0:0:0:0::/64");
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
