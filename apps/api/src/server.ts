import rateLimit from "@fastify/rate-limit";
import { createDb } from "@lumio/db";
import { fromNodeHeaders } from "better-auth/node";
import Fastify, { type FastifyInstance } from "fastify";
import { Redis } from "ioredis";
import { createAuth, googleEnabled, type Auth } from "./auth";
import type { Config } from "./config";
import { installErrorHandler, type SessionUser } from "./http";
import { createLiveKit, type LiveKit } from "./livekit";
import { authRoutes } from "./routes/auth";
import { healthRoutes } from "./routes/health";
import { livekitWebhookRoutes } from "./routes/livekit-webhook";
import { meetingRoutes } from "./routes/meetings";
import { networkRoutes } from "./routes/network";

export type AppDeps = {
  config: Config;
  db: ReturnType<typeof createDb>["db"];
  sql: ReturnType<typeof createDb>["sql"];
  redis: Redis;
  auth: Auth;
  livekit: LiveKit;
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
      // Never log secrets, tokens, chat content or transcripts: request bodies are not logged at all,
      // and auth-bearing headers are removed.
      redact: {
        paths: ["req.headers.cookie", "req.headers.authorization", "res.headers['set-cookie']"],
        remove: true,
      },
    },
    bodyLimit: 1_048_576,
  });

  const database = createDb(config.DATABASE_URL);
  const redis = new Redis(config.REDIS_URL, { maxRetriesPerRequest: 2 });
  redis.on("error", (error: Error) => app.log.warn({ err: error.message }, "redis error"));
  const auth = createAuth(config, database.db, redis);
  const livekit = createLiveKit(config);

  app.decorate("deps", { config, db: database.db, sql: database.sql, redis, auth, livekit });
  app.decorateRequest("sessionUser", null);

  app.addHook("onClose", async () => {
    await database.close();
    redis.disconnect();
  });

  installErrorHandler(app);

  await app.register(rateLimit, {
    global: true,
    max: 300,
    timeWindow: "1 minute",
    redis,
    nameSpace: "rl:",
    skipOnError: true,
  });

  // Resolve the session cookie once per API request (auth routes handle their own).
  app.addHook("onRequest", async (request) => {
    if (!request.url.startsWith("/api/") || request.url.startsWith("/api/auth/")) {
      return;
    }
    const result = await auth.api.getSession({ headers: fromNodeHeaders(request.headers) });
    if (result) {
      const sessionUser: SessionUser = {
        id: result.user.id,
        name: result.user.name,
        email: result.user.email,
        isAnonymous: Boolean((result.user as { isAnonymous?: boolean | null }).isAnonymous),
      };
      request.sessionUser = sessionUser;
    }
  });

  await app.register(healthRoutes, { prefix: "/api" });
  await app.register(authRoutes(auth), { prefix: "/api" });
  await app.register(livekitWebhookRoutes(livekit), { prefix: "/api" });
  await app.register(meetingRoutes(livekit), { prefix: "/api" });
  await app.register(networkRoutes, { prefix: "/api" });

  app.get("/api/config", async () => ({ googleSignIn: googleEnabled(config) }));

  return app;
}
