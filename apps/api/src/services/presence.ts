import { meetingParticipant, userStatus, type Database } from "@lumio/db";
import { topics, type Presence, type UserStatusKind } from "@lumio/shared";
import { and, gt, inArray, isNull } from "drizzle-orm";
import type { Redis } from "ioredis";
import type { RealtimeHub } from "../realtime/hub";

/** A connection that has not been refreshed for this long no longer counts (its API instance died). */
const CONNECTION_TTL_MS = 90_000;
/** Join rows older than this are not treated as "in a meeting" even if a leave was never recorded. */
const MEETING_WINDOW_MS = 12 * 60 * 60 * 1000;

const keys = {
  connections: (userId: string) => `presence:conns:${userId}`,
  idle: (userId: string) => `presence:idle:${userId}`,
  last: (userId: string) => `presence:last:${userId}`,
};

/**
 * Who is online. Each app socket is a member of a per-user sorted set scored by its last heartbeat, so
 * several tabs and API instances combine correctly: online if any socket is active, away if every socket
 * is idle, offline when none is left. Changes are published on `presence:<userId>`.
 */
export function createPresence(db: Database, redis: Redis, hub: RealtimeHub) {
  async function liveState(userId: string): Promise<Presence["state"]> {
    const cutoff = Date.now() - CONNECTION_TTL_MS;
    await redis.zremrangebyscore(keys.connections(userId), "-inf", cutoff);
    const live = await redis.zrange(keys.connections(userId), 0, -1);
    if (live.length === 0) {
      return "offline";
    }
    const idle = new Set(await redis.smembers(keys.idle(userId)));
    return live.every((id) => idle.has(id)) ? "away" : "online";
  }

  async function lookup(userIds: string[]): Promise<Presence[]> {
    if (userIds.length === 0) {
      return [];
    }
    const unique = [...new Set(userIds)];
    const since = new Date(Date.now() - MEETING_WINDOW_MS);
    const [statuses, meetings, states] = await Promise.all([
      db.select().from(userStatus).where(inArray(userStatus.userId, unique)),
      db
        .selectDistinct({ userId: meetingParticipant.userId })
        .from(meetingParticipant)
        .where(and(inArray(meetingParticipant.userId, unique), isNull(meetingParticipant.leftAt), gt(meetingParticipant.joinedAt, since))),
      Promise.all(unique.map((id) => liveState(id))),
    ]);
    const statusOf = new Map(statuses.map((row) => [row.userId, row]));
    const inMeeting = new Set(meetings.map((row) => row.userId));
    return unique.map((userId, index) => {
      const status = statusOf.get(userId);
      const state = states[index] ?? "offline";
      return {
        userId,
        state,
        status: (status?.status ?? "auto") as UserStatusKind,
        statusText: status?.text ?? null,
        // A meeting only counts while the person is connected somewhere.
        inMeeting: state !== "offline" && inMeeting.has(userId),
      };
    });
  }

  async function get(userId: string): Promise<Presence> {
    const [presence] = await lookup([userId]);
    return presence ?? { userId, state: "offline", status: "auto", statusText: null, inMeeting: false };
  }

  /** Recomputes a user's presence and publishes it if anything changed. */
  async function changed(userId: string): Promise<void> {
    const presence = await get(userId);
    const serialized = JSON.stringify(presence);
    const previous = await redis.getset(keys.last(userId), serialized);
    await redis.expire(keys.last(userId), 24 * 60 * 60);
    if (previous !== serialized) {
      await hub.publish(topics.presence(userId), { type: "presence", presence });
    }
  }

  async function connect(userId: string, connectionId: string): Promise<void> {
    await redis.zadd(keys.connections(userId), Date.now(), connectionId);
    await redis.expire(keys.connections(userId), 24 * 60 * 60);
    await changed(userId);
  }

  async function disconnect(userId: string, connectionId: string): Promise<void> {
    await redis.zrem(keys.connections(userId), connectionId);
    await redis.srem(keys.idle(userId), connectionId);
    await changed(userId);
  }

  async function setIdle(userId: string, connectionId: string, idle: boolean): Promise<void> {
    if (idle) {
      await redis.sadd(keys.idle(userId), connectionId);
      await redis.expire(keys.idle(userId), 24 * 60 * 60);
    } else {
      await redis.srem(keys.idle(userId), connectionId);
    }
    await changed(userId);
  }

  /** Heartbeat for sockets still open on this instance. */
  async function refresh(entries: Array<{ userId: string; connectionId: string }>): Promise<void> {
    const now = Date.now();
    await Promise.all(entries.map((entry) => redis.zadd(keys.connections(entry.userId), now, entry.connectionId)));
  }

  return { lookup, get, changed, connect, disconnect, setIdle, refresh };
}

export type PresenceService = ReturnType<typeof createPresence>;
