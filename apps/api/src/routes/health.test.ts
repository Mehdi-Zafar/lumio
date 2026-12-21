import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { loadConfig } from "../config";
import { buildServer } from "../server";

describe("GET /api/health (needs docker compose services)", () => {
  let app: Awaited<ReturnType<typeof buildServer>>;

  beforeAll(async () => {
    app = await buildServer(loadConfig({ ...process.env, LOG_LEVEL: "silent" }));
  });

  afterAll(async () => {
    await app.close();
  });

  it("reports Postgres and Redis as healthy", async () => {
    const response = await app.inject({ method: "GET", url: "/api/health" });
    expect(response.statusCode).toBe(200);
    expect(response.json()).toEqual({ status: "ok", database: "ok", redis: "ok" });
  });
});

describe("loadConfig", () => {
  it("ignores the AI providers until AI is switched on", () => {
    const env = {
      BETTER_AUTH_SECRET: "test-secret-0123456789abcdefghijklmnop",
      LIVEKIT_API_KEY: "devkey",
      LIVEKIT_API_SECRET: "lumio-dev-secret-change-me-0123456789abcdef",
      STT_PROVIDER: "openai-compatible",
      LLM_PROVIDER: "openai-compatible",
    };
    expect(loadConfig(env)).toMatchObject({ STT_PROVIDER: "none", LLM_PROVIDER: "none" });
    expect(loadConfig({ ...env, AI_ENABLED: "false" })).toMatchObject({ STT_PROVIDER: "none", LLM_PROVIDER: "none" });
    expect(loadConfig({ ...env, AI_ENABLED: "true" })).toMatchObject({ STT_PROVIDER: "openai-compatible", LLM_PROVIDER: "openai-compatible" });
  });

  it("rejects an invalid app origin with a readable message", () => {
    expect(() => loadConfig({ APP_ORIGIN: "not a url" })).toThrow(/APP_ORIGIN/);
  });
});
