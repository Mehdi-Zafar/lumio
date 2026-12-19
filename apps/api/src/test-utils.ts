import type { FastifyInstance, InjectOptions } from "fastify";
import { loadConfig } from "./config";
import { buildServer } from "./server";

export async function testServer(env: Record<string, string> = {}): Promise<FastifyInstance> {
  return buildServer(loadConfig({ ...process.env, LOG_LEVEL: "silent", NODE_ENV: "test", ...env }));
}

/** A tiny cookie jar around app.inject so tests act like a browser session. */
export class TestClient {
  private cookies = new Map<string, string>();

  constructor(private readonly app: FastifyInstance) {}

  cookieHeader(): string {
    return [...this.cookies].map(([name, value]) => `${name}=${value}`).join("; ");
  }

  async request(options: InjectOptions & { url: string }) {
    const cookieHeader = this.cookieHeader();
    const response = await this.app.inject({
      ...options,
      headers: {
        origin: "http://localhost:5173",
        ...(cookieHeader ? { cookie: cookieHeader } : {}),
        ...options.headers,
      },
    });
    for (const cookie of response.cookies) {
      if (cookie.value === "" || cookie.maxAge === 0) {
        this.cookies.delete(cookie.name);
      } else {
        this.cookies.set(cookie.name, cookie.value);
      }
    }
    return response;
  }

  async signUp(name: string): Promise<string> {
    const email = `${name.toLowerCase().replace(/\s+/g, ".")}.${Date.now()}.${Math.random().toString(36).slice(2, 7)}@example.com`;
    const response = await this.request({
      method: "POST",
      url: "/api/auth/sign-up/email",
      payload: { name, email, password: "correct-horse-battery" },
    });
    if (response.statusCode !== 200) {
      throw new Error(`sign-up failed: ${response.statusCode} ${response.body}`);
    }
    return email;
  }

  async signInAsGuest(): Promise<void> {
    const response = await this.request({ method: "POST", url: "/api/auth/sign-in/anonymous", payload: {} });
    if (response.statusCode !== 200) {
      throw new Error(`guest sign-in failed: ${response.statusCode} ${response.body}`);
    }
  }
}

export function decodeJwt(token: string): Record<string, unknown> {
  const payload = token.split(".")[1] ?? "";
  return JSON.parse(Buffer.from(payload, "base64url").toString("utf8")) as Record<string, unknown>;
}
