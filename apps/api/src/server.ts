import rateLimit from "@fastify/rate-limit";
import websocket from "@fastify/websocket";
import { isHostRole } from "@lumio/shared";
import { createDb } from "@lumio/db";
import { fromNodeHeaders } from "better-auth/node";
import Fastify, { type FastifyInstance } from "fastify";
import { Redis } from "ioredis";
import { createAuth, googleEnabled, type Auth } from "./auth";
import type { Config } from "./config";
import { installErrorHandler, installSecurityHeaders, loggedRequest, type SessionUser } from "./http";
import { createLiveKit, type LiveKit } from "./livekit";
import { authRoutes } from "./routes/auth";
import { healthRoutes } from "./routes/health";
import { livekitWebhookRoutes } from "./routes/livekit-webhook";
import { chatRoutes } from "./routes/chat";
import { meetingRoutes } from "./routes/meetings";
import { networkRoutes } from "./routes/network";
import { recordingRoutes } from "./routes/recordings";
import { workspaceRoutes } from "./routes/workspace";
import { activityRoutes } from "./routes/activities";
import { outcomeRoutes } from "./routes/outcomes";
import { sideRoomRoutes } from "./routes/side-rooms";
import { wsRoutes } from "./routes/ws";
import { RealtimeHub } from "./realtime/hub";
import { createActivities, type ActivitiesService } from "./services/activities";
import { createAssistant, type Assistant } from "./services/assistant";
import { createCalls, type Calls } from "./services/calls";
import { createCollab, type Collab } from "./services/collab";
import { createMailer, type Mailer } from "./services/email";
import { createPush, type Push } from "./services/push";
import { createInCall } from "./services/in-call";
import { createLlm } from "./services/llm";
import { createOutcomes, type Outcomes } from "./services/outcomes";
import { createChat, type Chat } from "./services/chat";
import { createContacts, type Contacts } from "./services/contacts";
import { createLobby, type Lobby } from "./services/lobby";
import { findMeetingById, roleFor } from "./services/meetings";
import { createModeration, type Moderation } from "./services/moderation";
import { createNotifications, type Notifications } from "./services/notifications";
import { createPresence, type PresenceService } from "./services/presence";
import { createRecordings, type Recordings } from "./services/recordings";
import { createRoomState, type RoomStates } from "./services/room-state";
import { createSessions, type Sessions } from "./services/sessions";
import { createSideRooms, type SideRooms } from "./services/side-rooms";
import { createStorage, type Storage } from "./services/storage";
import { createTranscription, type Transcription } from "./services/transcription";

export type AppDeps = {
  config: Config;
  db: ReturnType<typeof createDb>["db"];
  sql: ReturnType<typeof createDb>["sql"];
  redis: Redis;
  auth: Auth;
  livekit: LiveKit;
  hub: RealtimeHub;
  lobby: Lobby;
  moderation: Moderation;
  storage: Storage;
  notifications: Notifications;
  chat: Chat;
  presence: PresenceService;
  contacts: Contacts;
  calls: Calls;
  sessions: Sessions;
  roomState: RoomStates;
  recordings: Recordings;
  transcription: Transcription;
  activities: ActivitiesService;
  collab: Collab;
  sideRooms: SideRooms;
  outcomes: Outcomes;
  assistant: Assistant;
  mailer: Mailer;
  push: Push;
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
      serializers: { req: loggedRequest },
    },
    bodyLimit: 1_048_576,
  });

  const database = createDb(config.DATABASE_URL);
  const redis = new Redis(config.REDIS_URL, { maxRetriesPerRequest: 2 });
  redis.on("error", (error: Error) => app.log.warn({ err: error.message }, "redis error"));
  const mailer = createMailer(config, app.log);
  const auth = createAuth(config, database.db, redis, mailer);
  const push = createPush(database.db, config, app.log);
  const livekit = createLiveKit(config);
  const hub = new RealtimeHub(redis, redis.duplicate(), app.log);
  const lobby = createLobby(redis, hub);
  const moderation = createModeration(database.db, livekit, lobby);
  const storage = createStorage(config);
  const notifications = createNotifications(database.db, hub, push);
  const chat = createChat(database.db, hub, storage, notifications);
  const presence = createPresence(database.db, redis, hub);
  const contacts = createContacts(database.db, presence);
  const calls = createCalls({ db: database.db, hub, chat, notifications, presence, ringSeconds: config.CALL_RING_SECONDS, push });
  const sessions = createSessions(database.db);
  const roomState = createRoomState(database.db, livekit, redis);
  const recordings = createRecordings({ db: database.db, config, livekit, storage, sessions, roomState, log: app.log });
  const transcription = createTranscription({ db: database.db, redis, config, livekit, sessions, roomState });
  const activities = createActivities(database.db);
  const sideRooms = createSideRooms({ redis, livekit, moderation, publishState: roomState.publish });
  const collab = createCollab({ db: database.db, redisUrl: config.REDIS_URL, livekit, log: app.log });
  const inCall = createInCall(database.db, livekit, sessions);
  const outcomes = createOutcomes(database.db, redis);
  const llm = createLlm(config);
  const assistant = createAssistant({ db: database.db, redis, config, llm, livekit, sessions, transcription, roomState, outcomes, log: app.log });
  // Removal from a meeting closes that person's shared documents on every instance.
  hub.onRevoked((userId, topic) => {
    if (topic.startsWith("doc:")) {
      collab.kick(userId);
    }
  });
  hub.usePresence({
    connect: presence.connect,
    disconnect: presence.disconnect,
    activity: presence.setIdle,
    heartbeat: presence.refresh,
  });

  // Only a meeting's hosts and co-hosts hear about its waiting room.
  hub.authorize("meeting:", async (user, topic) => {
    const match = /^meeting:([^:]+):hosts$/.exec(topic);
    const row = match?.[1] ? await findMeetingById(database.db, match[1]) : null;
    return row ? isHostRole(await roleFor(database.db, row, user)) : false;
  });
  // Conversation events reach members only.
  hub.authorize("conv:", async (user, topic) => chat.isMember(topic.slice("conv:".length), user.id));
  // Presence is visible to contacts and people who share a DM or channel.
  hub.authorize("presence:", async (user, topic) => {
    const target = topic.slice("presence:".length);
    return !user.isAnonymous && (await contacts.visible(user.id, [target])).has(target);
  });

  app.decorate("deps", {
    config,
    db: database.db,
    sql: database.sql,
    redis,
    auth,
    livekit,
    hub,
    lobby,
    moderation,
    storage,
    notifications,
    chat,
    presence,
    contacts,
    calls,
    sessions,
    roomState,
    recordings,
    transcription,
    activities,
    collab,
    sideRooms,
    outcomes,
    assistant,
    mailer,
    push,
  });
  app.decorateRequest("sessionUser", null);

  // Background jobs: ring timeouts and the assistant every few seconds, recordings whose webhooks were lost and
  // missing transcription agents every 15 seconds, abandoned uploads hourly.
  // All are safe on several instances.
  const jobs = [
    setInterval(() => {
      calls.sweep().catch((error: unknown) => app.log.warn({ err: error instanceof Error ? error.message : error }, "call sweep failed"));
    }, 3000),
    setInterval(() => {
      assistant.tick().catch((error: unknown) => app.log.warn({ err: error instanceof Error ? error.message : error }, "assistant job failed"));
    }, 5000),
    setInterval(() => {
      recordings.reconcile().catch((error: unknown) => app.log.warn({ err: error instanceof Error ? error.message : error }, "recording check failed"));
      transcription.recover().catch((error: unknown) => app.log.warn({ err: error instanceof Error ? error.message : error }, "transcription check failed"));
    }, 15_000),
    setInterval(() => {
      chat.cleanupOrphanFiles().catch((error: unknown) => app.log.warn({ err: error instanceof Error ? error.message : error }, "file cleanup failed"));
      recordings.prune().catch((error: unknown) => app.log.warn({ err: error instanceof Error ? error.message : error }, "recording retention failed"));
    }, 60 * 60 * 1000),
  ];
  for (const job of jobs) {
    job.unref();
  }

  app.addHook("onClose", async () => {
    for (const job of jobs) {
      clearInterval(job);
    }
    storage.close();
    mailer.close();
    await collab.close();
    await hub.close();
    await database.close();
    redis.disconnect();
  });

  installErrorHandler(app);
  installSecurityHeaders(app);

  await app.register(rateLimit, {
    global: true,
    max: 300,
    timeWindow: "1 minute",
    redis,
    nameSpace: "rl:",
    skipOnError: true,
    // Runs after the session hook so limits apply per signed-in user, falling back to the client IP.
    hook: "preHandler",
    keyGenerator: (request) => (request.sessionUser ? `u:${request.sessionUser.id}` : `ip:${request.ip || "unknown"}`),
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

  // Shared documents can send a large first sync; the app socket checks its own, much smaller, limit.
  await app.register(websocket, { options: { maxPayload: 1_048_576 } });
  await app.register(wsRoutes(hub, collab));
  await app.register(healthRoutes, { prefix: "/api" });
  await app.register(authRoutes(auth), { prefix: "/api" });
  await app.register(livekitWebhookRoutes(livekit, moderation), { prefix: "/api" });
  await app.register(meetingRoutes(livekit, lobby, moderation), { prefix: "/api" });
  await app.register(networkRoutes, { prefix: "/api" });
  await app.register(recordingRoutes, { prefix: "/api" });
  await app.register(activityRoutes(inCall), { prefix: "/api" });
  await app.register(sideRoomRoutes(inCall), { prefix: "/api" });
  await app.register(outcomeRoutes(inCall), { prefix: "/api" });
  await app.register(chatRoutes(chat), { prefix: "/api" });
  await app.register(workspaceRoutes({ contacts, presence, calls, notifications, push }), { prefix: "/api" });

  app.get("/api/config", async () => ({
    googleSignIn: googleEnabled(config),
    transcription: transcription.available,
    assistant: assistant.available,
    passwordReset: mailer.enabled,
    emailVerification: mailer.enabled && config.EMAIL_VERIFICATION,
    pushPublicKey: push.publicKey,
    recordingRetentionDays: config.RECORDING_RETENTION_DAYS,
  }));

  return app;
}
