import { randomUUID } from "node:crypto";
import {
  AppError,
  Breakouts,
  isHostRole,
  SideRoomRef,
  type OpenBreakouts,
  type ParticipantRole,
  type SideRoomJoin,
} from "@lumio/shared";
import type { Redis } from "ioredis";
import { TrackSource } from "livekit-server-sdk";
import type { LiveKit } from "../livekit";
import { settingsOf, type MeetingRow } from "./meetings";
import type { Moderation } from "./moderation";
import { allowedSources } from "./permissions";

/** Breakouts and huddles are only meaningful while the meeting runs, so they live in Redis. */
const TTL_SECONDS = 12 * 60 * 60;
const PREFIX = "side~";

const keys = {
  breakouts: (meetingId: string) => `meeting:${meetingId}:breakouts`,
  huddle: (meetingId: string, huddleId: string) => `meeting:${meetingId}:huddle:${huddleId}`,
  rooms: (meetingId: string) => `meeting:${meetingId}:side-rooms`,
};

const shortId = () => randomUUID().replace(/-/g, "").slice(0, 12);

/** The media room behind a side room. It can never collide with a meeting id. */
export const sideRoomName = (meetingId: string, ref: SideRoomRef) => `${PREFIX}${meetingId}~${ref.kind}~${ref.id}`;

export function parseSideRoomName(name: string): { meetingId: string; ref: SideRoomRef } | null {
  if (!name.startsWith(PREFIX)) {
    return null;
  }
  const [meetingId, kind, id] = name.slice(PREFIX.length).split("~");
  const ref = SideRoomRef.safeParse({ kind, id });
  return meetingId && ref.success ? { meetingId, ref: ref.data } : null;
}

export async function breakoutsOf(redis: Redis, meetingId: string): Promise<Breakouts | null> {
  const raw = await redis.get(keys.breakouts(meetingId));
  if (!raw) {
    return null;
  }
  const parsed = Breakouts.safeParse(JSON.parse(raw));
  return parsed.success ? parsed.data : null;
}

export function createSideRooms(deps: {
  redis: Redis;
  livekit: LiveKit;
  moderation: Moderation;
  /** Tells everyone in the main room what is open now. */
  publishState: (meetingId: string) => Promise<void>;
}) {
  const { redis, livekit, moderation, publishState } = deps;

  async function saveBreakouts(meetingId: string, breakouts: Breakouts): Promise<void> {
    await redis.set(keys.breakouts(meetingId), JSON.stringify(breakouts), "EX", TTL_SECONDS);
  }

  async function openBreakouts(row: MeetingRow, input: OpenBreakouts): Promise<Breakouts> {
    if (await breakoutsOf(redis, row.id)) {
      throw new AppError("conflict", "Breakout rooms are already open.");
    }
    const rooms = input.names.map((name) => ({ id: shortId(), name }));
    const assignments: Record<string, string> = {};
    for (const [userId, index] of Object.entries(input.assignments)) {
      const room = rooms[index];
      if (room) {
        assignments[userId] = room.id;
      }
    }
    const breakouts = { rooms, assignments };
    await saveBreakouts(row.id, breakouts);
    await publishState(row.id);
    return breakouts;
  }

  async function assign(row: MeetingRow, userId: string, roomId: string | null): Promise<void> {
    const breakouts = await breakoutsOf(redis, row.id);
    if (!breakouts) {
      throw new AppError("conflict", "Breakout rooms are not open.");
    }
    if (roomId !== null && !breakouts.rooms.some((room) => room.id === roomId)) {
      throw new AppError("not_found", "That breakout room does not exist.");
    }
    const { [userId]: _previous, ...others } = breakouts.assignments;
    await saveBreakouts(row.id, { ...breakouts, assignments: roomId ? { ...others, [userId]: roomId } : others });
    await publishState(row.id);
  }

  async function deleteRooms(meetingId: string, only?: SideRoomRef["kind"]): Promise<void> {
    const names = await redis.smembers(keys.rooms(meetingId));
    for (const name of names) {
      if (only && parseSideRoomName(name)?.ref.kind !== only) {
        continue;
      }
      await livekit.rooms.deleteRoom(name).catch(() => {});
      await redis.srem(keys.rooms(meetingId), name);
    }
  }

  async function closeBreakouts(row: MeetingRow): Promise<void> {
    await redis.del(keys.breakouts(row.id));
    // Clients see this and walk back by themselves; what follows covers any that do not.
    await publishState(row.id);
    for (const person of await livekit.participants(row.id)) {
      if (livekit.metadataOf(person)?.away?.kind === "breakout") {
        await moderation.setAway(row, person.identity, null);
      }
    }
    await deleteRooms(row.id, "breakout");
  }

  /** Invites someone to a private huddle, creating one unless the inviter is already in it. */
  async function huddle(row: MeetingRow, from: { userId: string; name: string }, identity: string, huddleId?: string): Promise<string> {
    if (identity === from.userId) {
      throw new AppError("bad_request", "Pick someone else to huddle with.");
    }
    const target = await livekit.findParticipant(row.id, identity);
    if (!target) {
      throw new AppError("not_found", "That person is no longer in the meeting.");
    }
    if (livekit.metadataOf(target)?.away?.kind === "breakout") {
      throw new AppError("conflict", "They are in a breakout room.");
    }
    if (huddleId && !(await redis.sismember(keys.huddle(row.id, huddleId), from.userId))) {
      throw new AppError("forbidden", "You are not in that huddle.");
    }
    const id = huddleId ?? shortId();
    await redis.sadd(keys.huddle(row.id, id), from.userId, identity);
    await redis.expire(keys.huddle(row.id, id), TTL_SECONDS);
    await livekit.notify(row.id, { kind: "huddle-invite", huddleId: id, fromName: from.name }, [identity]);
    return id;
  }

  async function decline(row: MeetingRow, huddleId: string, who: { userId: string; name: string }): Promise<void> {
    const key = keys.huddle(row.id, huddleId);
    if (!(await redis.sismember(key, who.userId))) {
      return;
    }
    await redis.srem(key, who.userId);
    const others = await redis.smembers(key);
    if (others.length > 0) {
      await livekit.notify(row.id, { kind: "huddle-declined", name: who.name }, others);
    }
  }

  async function mayEnter(row: MeetingRow, userId: string, role: ParticipantRole, ref: SideRoomRef): Promise<boolean> {
    if (ref.kind === "huddle") {
      return (await redis.sismember(keys.huddle(row.id, ref.id), userId)) === 1;
    }
    const breakouts = await breakoutsOf(redis, row.id);
    if (!breakouts?.rooms.some((room) => room.id === ref.id)) {
      return false;
    }
    return isHostRole(role) || breakouts.assignments[userId] === ref.id;
  }

  /**
   * Gives someone who is in the meeting a token for a side room. Their rights in the main room are narrowed
   * first, so nothing said in the side room can also be heard there.
   */
  async function enter(row: MeetingRow, userId: string, role: ParticipantRole, ref: SideRoomRef): Promise<SideRoomJoin> {
    const inMain = await livekit.findParticipant(row.id, userId);
    if (!inMain) {
      throw new AppError("forbidden", "Join the meeting first.");
    }
    if (!(await mayEnter(row, userId, role, ref))) {
      throw new AppError("forbidden", ref.kind === "huddle" ? "You were not invited to that huddle." : "That is not your breakout room.");
    }
    const metadata = livekit.metadataOf(inMain);
    const previous = metadata?.away;
    if (previous && (previous.id !== ref.id || previous.kind !== ref.kind)) {
      await livekit.rooms.removeParticipant(sideRoomName(row.id, previous), userId).catch(() => {});
    }
    await moderation.setAway(row, userId, ref);

    const name = sideRoomName(row.id, ref);
    await redis.sadd(keys.rooms(row.id), name);
    await redis.expire(keys.rooms(row.id), TTL_SECONDS);
    const all = allowedSources(role, settingsOf(row), metadata?.canSpeak === true);
    // A huddle is a conversation: audio only. Cameras stay in the main room.
    const sources = ref.kind === "huddle" ? all.filter((source) => source === TrackSource.MICROPHONE) : all;
    const token = await livekit.mintToken({
      room: name,
      identity: userId,
      name: inMain.name || userId,
      metadata: { role, userId },
      sources,
    });
    return { token, serverUrl: livekit.publicUrl };
  }

  /** Back to the main room: disconnects the side room and restores what they may send. */
  async function leave(row: MeetingRow, userId: string): Promise<void> {
    const inMain = await livekit.findParticipant(row.id, userId);
    const away = inMain ? livekit.metadataOf(inMain)?.away : undefined;
    if (!away) {
      return;
    }
    await livekit.rooms.removeParticipant(sideRoomName(row.id, away), userId).catch(() => {});
    await moderation.setAway(row, userId, null);
  }

  /** A side room connection dropped (from the webhook). Restores them unless they have already gone back in. */
  async function disconnected(row: MeetingRow, userId: string, ref: SideRoomRef): Promise<void> {
    const inMain = await livekit.findParticipant(row.id, userId);
    const away = inMain ? livekit.metadataOf(inMain)?.away : undefined;
    if (!away || away.id !== ref.id || away.kind !== ref.kind) {
      return;
    }
    if (await livekit.findParticipant(sideRoomName(row.id, ref), userId)) {
      return;
    }
    await moderation.setAway(row, userId, null);
  }

  /**
   * Someone connected to a side room. An old token outlives being moved, removed or the room closing, so check
   * that they still belong there, and that the main room cannot hear them.
   */
  async function arrived(row: MeetingRow, userId: string, ref: SideRoomRef): Promise<void> {
    const name = sideRoomName(row.id, ref);
    const inMain = await livekit.findParticipant(row.id, userId);
    const metadata = inMain ? livekit.metadataOf(inMain) : null;
    const elsewhere = metadata?.away && (metadata.away.id !== ref.id || metadata.away.kind !== ref.kind);
    if (!metadata || elsewhere || !(await mayEnter(row, userId, metadata.role, ref))) {
      await livekit.rooms.removeParticipant(name, userId).catch(() => {});
      return;
    }
    // They may have left again by the time this runs.
    if (!metadata.away && (await livekit.findParticipant(name, userId))) {
      await moderation.setAway(row, userId, ref);
    }
  }

  /** Someone left or was removed from the meeting, so they leave its side rooms too. */
  async function expel(meetingId: string, userId: string): Promise<void> {
    for (const name of await redis.smembers(keys.rooms(meetingId))) {
      await livekit.rooms.removeParticipant(name, userId).catch(() => {});
    }
  }

  /** The meeting is over. */
  async function closeAll(meetingId: string): Promise<void> {
    await redis.del(keys.breakouts(meetingId));
    await deleteRooms(meetingId);
  }

  return { openBreakouts, assign, closeBreakouts, huddle, decline, enter, leave, arrived, disconnected, expel, closeAll };
}

export type SideRooms = ReturnType<typeof createSideRooms>;
