import { topics, WaitingParticipant } from "@lumio/shared";
import type { Redis } from "ioredis";
import type { RealtimeHub } from "../realtime/hub";

/** A waiting entry disappears if its browser stops checking in for this long (tab closed, network gone). */
const STALE_AFTER_MS = 45_000;
/** Admissions, removals and passcode passes are remembered for the length of a long meeting. */
const MEMORY_TTL_SECONDS = 12 * 60 * 60;

const keys = {
  waiting: (meetingId: string) => `lobby:${meetingId}:seen`,
  details: (meetingId: string) => `lobby:${meetingId}:who`,
  admitted: (meetingId: string) => `lobby:${meetingId}:admitted`,
  removed: (meetingId: string) => `meeting:${meetingId}:removed`,
  passed: (meetingId: string) => `meeting:${meetingId}:passcode-ok`,
  /** `who` is a user or an address: see `countPasscodeAttempt`. */
  attempts: (meetingId: string, who: string) => `meeting:${meetingId}:passcode-attempts:${who}`,
};

export function createLobby(redis: Redis, hub: RealtimeHub) {
  async function list(meetingId: string): Promise<WaitingParticipant[]> {
    const cutoff = Date.now() - STALE_AFTER_MS;
    await redis.zremrangebyscore(keys.waiting(meetingId), "-inf", cutoff);
    const ids = await redis.zrangebyscore(keys.waiting(meetingId), cutoff, "+inf");
    if (ids.length === 0) {
      return [];
    }
    const raw = await redis.hmget(keys.details(meetingId), ...ids);
    const entries: WaitingParticipant[] = [];
    for (const value of raw) {
      const parsed = value ? WaitingParticipant.safeParse(JSON.parse(value)) : null;
      if (parsed?.success) {
        entries.push(parsed.data);
      }
    }
    return entries.sort((a, b) => a.since - b.since);
  }

  async function notifyHosts(meetingId: string): Promise<void> {
    await hub.publish(topics.meetingHosts(meetingId), { type: "lobby.updated", meetingId, waiting: await list(meetingId) });
  }

  async function touch(meetingId: string, entry: WaitingParticipant): Promise<void> {
    const isNew = (await redis.zscore(keys.waiting(meetingId), entry.userId)) === null;
    await redis.zadd(keys.waiting(meetingId), Date.now(), entry.userId);
    if (isNew) {
      await redis.hset(keys.details(meetingId), entry.userId, JSON.stringify(entry));
      await notifyHosts(meetingId);
    }
  }

  async function isWaiting(meetingId: string, userId: string): Promise<boolean> {
    return (await redis.zscore(keys.waiting(meetingId), userId)) !== null;
  }

  async function leave(meetingId: string, userId: string): Promise<void> {
    await redis.zrem(keys.waiting(meetingId), userId);
    await redis.hdel(keys.details(meetingId), userId);
    await notifyHosts(meetingId);
  }

  async function admit(meetingId: string, userId: string): Promise<void> {
    await redis.sadd(keys.admitted(meetingId), userId);
    await redis.expire(keys.admitted(meetingId), MEMORY_TTL_SECONDS);
    await leave(meetingId, userId);
    await hub.publish(topics.user(userId), { type: "lobby.admitted", meetingId });
  }

  async function deny(meetingId: string, userId: string): Promise<void> {
    await leave(meetingId, userId);
    await hub.publish(topics.user(userId), { type: "lobby.denied", meetingId });
  }

  async function isAdmitted(meetingId: string, userId: string): Promise<boolean> {
    return (await redis.sismember(keys.admitted(meetingId), userId)) === 1;
  }

  async function markRemoved(meetingId: string, userId: string): Promise<void> {
    await redis.sadd(keys.removed(meetingId), userId);
    await redis.expire(keys.removed(meetingId), MEMORY_TTL_SECONDS);
    await redis.srem(keys.admitted(meetingId), userId);
  }

  async function isRemoved(meetingId: string, userId: string): Promise<boolean> {
    return (await redis.sismember(keys.removed(meetingId), userId)) === 1;
  }

  async function markPasscodePassed(meetingId: string, userId: string): Promise<void> {
    await redis.sadd(keys.passed(meetingId), userId);
    await redis.expire(keys.passed(meetingId), MEMORY_TTL_SECONDS);
  }

  async function hasPassedPasscode(meetingId: string, userId: string): Promise<boolean> {
    return (await redis.sismember(keys.passed(meetingId), userId)) === 1;
  }

  /**
   * Counts a passcode attempt by `who` (`u:<user id>` or `ip:<network>`); returns how many were made in the
   * current 15-minute window. Counted before the passcode is checked, so parallel guesses cannot slip through.
   */
  async function countPasscodeAttempt(meetingId: string, who: string): Promise<number> {
    const key = keys.attempts(meetingId, who);
    const count = await redis.incr(key);
    if (count === 1) {
      await redis.expire(key, 15 * 60);
    }
    return count;
  }

  /** Takes back an attempt that turned out right, so an office full of people does not use up its address. */
  async function forgivePasscodeAttempt(meetingId: string, who: string): Promise<void> {
    await redis.decr(keys.attempts(meetingId, who));
  }

  /** Forgets passcode passes, e.g. after the host changes the passcode. */
  async function resetPasscodePasses(meetingId: string): Promise<void> {
    await redis.del(keys.passed(meetingId));
  }

  return {
    list,
    touch,
    isWaiting,
    leave,
    admit,
    deny,
    isAdmitted,
    markRemoved,
    isRemoved,
    markPasscodePassed,
    hasPassedPasscode,
    countPasscodeAttempt,
    forgivePasscodeAttempt,
    resetPasscodePasses,
    notifyHosts,
  };
}

export type Lobby = ReturnType<typeof createLobby>;
