import { createDb } from "@lumio/db";
import Fastify, { type FastifyInstance } from "fastify";
import { Redis } from "ioredis";
import type { Config } from "./config";
import { healthRoutes } from "./routes/health";

export type AppDeps = {
  config: Config;
  db: ReturnType<typeof createDb>["db"];
  sql: ReturnType<typeof createDb>["sql"];
  redis: Redis;
};

declare module "fastify" {
  interface FastifyInstance {
    deps: AppDeps;
  }
}

/** Builds the Fastify app. Infrastructure clients are created here and closed on shutdown. */
export async function buildServer(config: Config): Promise<FastifyInstance> {
  const app = Fastify({
    trustProxy: config.TRUST_PROXY,
    logger: {
      level: config.LOG_LEVEL,
      // Never log secrets, tokens, chat content or transcripts.
      redact: {
        paths: ["req.headers.cookie", "req.headers.authorization", "res.headers['set-cookie']"],
        remove: true,
      },
    },
    bodyLimit: 1_048_576,
  });

  const database = createDb(config.DATABASE_URL);
  const redis = new Redis(config.REDIS_URL, { lazyConnect: false, maxRetriesPerRequest: 2 });
  redis.on("error", (error: Error) => app.log.warn({ err: error.message }, "redis error"));

  app.decorate("deps", { config, db: database.db, sql: database.sql, redis });

  app.addHook("onClose", async () => {
    await database.close();
    redis.disconnect();
  });

  await app.register(healthRoutes, { prefix: "/api" });

  return app;
}
