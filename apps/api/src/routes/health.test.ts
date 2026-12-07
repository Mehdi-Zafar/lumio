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
  it("rejects an invalid app origin with a readable message", () => {
    expect(() => loadConfig({ APP_ORIGIN: "not a url" })).toThrow(/APP_ORIGIN/);
  });
});
