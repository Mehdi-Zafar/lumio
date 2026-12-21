import { createServer, type Server } from "node:net";
import type { FastifyInstance } from "fastify";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { TestClient, testServer } from "../test-utils";

/** Just enough SMTP to receive what the API sends. */
function mailSink() {
  const messages: string[] = [];
  const server: Server = createServer((socket) => {
    let data = false;
    let body = "";
    let pending = "";
    socket.write("220 sink\r\n");
    socket.on("data", (chunk: Buffer) => {
      pending += chunk.toString("utf8");
      let end = pending.indexOf("\r\n");
      for (; end >= 0; end = pending.indexOf("\r\n")) {
        const line = pending.slice(0, end);
        pending = pending.slice(end + 2);
        if (data) {
          if (line === ".") {
            data = false;
            messages.push(body);
            socket.write("250 ok\r\n");
          } else {
            body += `${line}\n`;
          }
          continue;
        }
        if (/^DATA/i.test(line)) {
          data = true;
          body = "";
          socket.write("354 go\r\n");
        } else if (/^QUIT/i.test(line)) {
          socket.end("221 bye\r\n");
        } else {
          socket.write("250 ok\r\n");
        }
      }
    });
    socket.on("error", () => undefined);
  });
  return { server, messages };
}

/** Undoes quoted-printable, which nodemailer uses for long lines. */
const decoded = (mail: string) => mail.replace(/=\n/g, "").replace(/=([0-9A-F]{2})/g, (_match, hex: string) => String.fromCharCode(Number.parseInt(hex, 16)));

describe("account mail (needs docker compose services)", () => {
  const sink = mailSink();
  let app: FastifyInstance;

  beforeAll(async () => {
    await new Promise<void>((resolve) => sink.server.listen(0, "127.0.0.1", resolve));
    const address = sink.server.address();
    const port = typeof address === "object" && address ? address.port : 0;
    app = await testServer({ SMTP_URL: `smtp://127.0.0.1:${port}` });
  });

  afterAll(async () => {
    await app.close();
    sink.server.close();
  });

  const linkIn = (mail: string) => /https?:\/\/\S+/.exec(decoded(mail))?.[0] ?? "";

  it("offers reset and verification only when mail is set up", async () => {
    const config = await app.inject({ url: "/api/config" });
    expect(config.json()).toMatchObject({ passwordReset: true, emailVerification: false });
    const without = await testServer();
    expect((await without.inject({ url: "/api/config" })).json()).toMatchObject({ passwordReset: false, pushPublicKey: null });
    await without.close();
  });

  it("confirms an address and resets a password through the mailed links", async () => {
    const client = new TestClient(app);
    const email = await client.signUp("Reset Person");
    await vi.waitFor(() => expect(sink.messages.some((mail) => mail.includes("Confirm your Lumio email"))).toBe(true));

    const requested = await client.request({
      method: "POST",
      url: "/api/auth/request-password-reset",
      payload: { email, redirectTo: "/reset-password" },
    });
    expect(requested.statusCode).toBe(200);
    await vi.waitFor(() => expect(sink.messages.some((mail) => mail.includes("Reset your Lumio password"))).toBe(true));

    // The mailed link leads to the API, which forwards to the app with the one-time token.
    const link = new URL(linkIn(sink.messages.find((mail) => mail.includes("Reset your Lumio password")) ?? ""));
    const forwarded = await app.inject({ url: `${link.pathname}${link.search}` });
    expect(forwarded.statusCode).toBe(302);
    const token = new URL(String(forwarded.headers.location), "http://localhost:5173").searchParams.get("token") ?? "";
    expect(token.length).toBeGreaterThan(10);

    const reset = await client.request({ method: "POST", url: "/api/auth/reset-password", payload: { token, newPassword: "a-new-long-password" } });
    expect(reset.statusCode).toBe(200);
    const again = await client.request({ method: "POST", url: "/api/auth/reset-password", payload: { token, newPassword: "another-long-one" } });
    expect(again.statusCode).toBe(400);

    const fresh = new TestClient(app);
    const old = await fresh.request({ method: "POST", url: "/api/auth/sign-in/email", payload: { email, password: "correct-horse-battery" } });
    expect(old.statusCode).toBe(401);
    const signedIn = await fresh.request({ method: "POST", url: "/api/auth/sign-in/email", payload: { email, password: "a-new-long-password" } });
    expect(signedIn.statusCode).toBe(200);
  });

  it("does not say whether an address has an account", async () => {
    const client = new TestClient(app);
    const response = await client.request({
      method: "POST",
      url: "/api/auth/request-password-reset",
      payload: { email: "nobody-here@example.com", redirectTo: "/reset-password" },
    });
    expect(response.statusCode).toBe(200);
  });
});
