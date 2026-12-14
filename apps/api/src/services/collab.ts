import { Redis as RedisSync } from "@hocuspocus/extension-redis";
import { Hocuspocus } from "@hocuspocus/server";
import { meetingSession, sessionDocument, type Database } from "@lumio/db";
import { collabDocumentName, COLLAB_DOCUMENT_PREFIX } from "@lumio/shared";
import { eq, sql } from "drizzle-orm";
import type { FastifyInstance } from "fastify";
import { Redis } from "ioredis";
import type { WebSocket } from "ws";
import * as Y from "yjs";
import type { LiveKit } from "../livekit";

/** A document past this size stops accepting changes; notes and drawings are far smaller. */
const MAX_DOCUMENT_BYTES = 5 * 1024 * 1024;
/** How often an open connection is checked again: the meeting may have ended or the person left. */
const RECHECK_MS = 30_000;

type Context = { userId: string; meetingId?: string; checkedAt?: number };

/**
 * The shared notes and whiteboard: one Yjs document per session, synced over `/ws/collab` and saved to
 * Postgres. Only people currently in the meeting can open it; the meeting page reads the saved copy.
 */
export function createCollab(deps: { db: Database; redisUrl: string; livekit: LiveKit; log: FastifyInstance["log"] }) {
  const { db, redisUrl, livekit, log } = deps;
  const sockets = new Map<string, Set<WebSocket>>();

  const sessionIdOf = (documentName: string) =>
    documentName.startsWith(COLLAB_DOCUMENT_PREFIX) ? documentName.slice(COLLAB_DOCUMENT_PREFIX.length) : "";

  /** The meeting of a session that is still running and that this person is in right now. */
  async function meetingFor(documentName: string, userId: string): Promise<string> {
    const rows = await db
      .select({ meetingId: meetingSession.meetingId, endedAt: meetingSession.endedAt })
      .from(meetingSession)
      .where(eq(meetingSession.id, sessionIdOf(documentName)))
      .limit(1);
    const session = rows[0];
    if (!session || session.endedAt || !(await livekit.findParticipant(session.meetingId, userId))) {
      throw new Error("Not allowed");
    }
    return session.meetingId;
  }

  async function storedSize(sessionId: string): Promise<number> {
    const rows = await db
      .select({ size: sql<number>`octet_length(${sessionDocument.state})::int` })
      .from(sessionDocument)
      .where(eq(sessionDocument.sessionId, sessionId));
    return rows[0]?.size ?? 0;
  }

  async function load(sessionId: string): Promise<Uint8Array | null> {
    const rows = await db
      .select({ state: sessionDocument.state })
      .from(sessionDocument)
      .where(eq(sessionDocument.sessionId, sessionId))
      .limit(1);
    return rows[0]?.state ?? null;
  }

  const hocuspocus = new Hocuspocus<Context>({
    quiet: true,
    debounce: 2000,
    maxDebounce: 10_000,
    // Keeps documents in step when several API instances serve the same meeting.
    extensions: [
      new RedisSync({
        prefix: "collab",
        createClient: () => {
          const client = new Redis(redisUrl);
          client.on("error", (error: Error) => log.warn({ err: error.message }, "collaboration redis error"));
          // The extension is typed against its own copy of ioredis.
          return client as never;
        },
      }),
    ],
    async onAuthenticate({ documentName, context, connectionConfig }) {
      context.meetingId = await meetingFor(documentName, context.userId);
      context.checkedAt = Date.now();
      if ((await storedSize(sessionIdOf(documentName))) > MAX_DOCUMENT_BYTES) {
        connectionConfig.readOnly = true;
      }
    },
    async beforeHandleMessage({ documentName, context }) {
      if (Date.now() - (context.checkedAt ?? 0) > RECHECK_MS) {
        context.checkedAt = Date.now();
        await meetingFor(documentName, context.userId);
      }
    },
    async onLoadDocument({ documentName, document }) {
      const state = await load(sessionIdOf(documentName));
      if (state) {
        Y.applyUpdate(document, state);
      }
    },
    async onStoreDocument({ documentName, document }) {
      const state = Y.encodeStateAsUpdate(document);
      await db
        .insert(sessionDocument)
        .values({ sessionId: sessionIdOf(documentName), state })
        .onConflictDoUpdate({ target: sessionDocument.sessionId, set: { state, updatedAt: new Date() } });
    },
  });

  function connect(socket: WebSocket, headers: Headers, userId: string) {
    const connection = hocuspocus.handleConnection(socket as never, new Request("http://collab/ws/collab", { headers }), { userId });
    const own = sockets.get(userId) ?? new Set<WebSocket>();
    own.add(socket);
    sockets.set(userId, own);
    return {
      message: (data: Buffer) => connection.handleMessage(new Uint8Array(data)),
      pong: () => connection.touch(),
      closed: (code: number, reason: string) => {
        connection.handleClose({ code, reason });
        own.delete(socket);
        if (own.size === 0) {
          sockets.delete(userId);
        }
      },
    };
  }

  /** Disconnects someone at once, e.g. when they are removed. Reconnecting is checked like any first visit. */
  function kick(userId: string): void {
    for (const socket of sockets.get(userId) ?? []) {
      socket.close(4403, "Access ended");
    }
  }

  /** The document as it is now: from memory if open here, otherwise the saved copy. */
  async function snapshot(sessionId: string): Promise<Uint8Array | null> {
    const open = hocuspocus.documents.get(collabDocumentName(sessionId));
    return open && !open.isLoading ? Y.encodeStateAsUpdate(open) : load(sessionId);
  }

  async function exists(sessionId: string): Promise<boolean> {
    return (await storedSize(sessionId)) > 0;
  }

  /** Saves what is still pending and lets go of Redis. */
  async function close(): Promise<void> {
    hocuspocus.closeConnections();
    hocuspocus.flushPendingStores();
    const deadline = Date.now() + 5000;
    while (hocuspocus.getDocumentsCount() > 0 && Date.now() < deadline) {
      await new Promise((resolve) => setTimeout(resolve, 100));
    }
    await hocuspocus.hooks("onDestroy", { instance: hocuspocus });
  }

  return { connect, kick, snapshot, exists, close };
}

export type Collab = ReturnType<typeof createCollab>;
