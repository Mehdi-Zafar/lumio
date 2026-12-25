import { randomInt, randomUUID } from "node:crypto";
import { meeting, meetingCohost, meetingParticipant, personalRoom, user, type Database } from "@lumio/db";
import {
  AppError,
  generateMeetingCode,
  MeetingSettings,
  nextOccurrence,
  type MeetingSchedule,
  type ParticipantRole,
  type ScheduledMeeting,
  type UpdateScheduleInput,
} from "@lumio/shared";
import { and, desc, eq, isNull, lte, or, sql } from "drizzle-orm";
import type { SessionUser } from "../http";

export type MeetingRow = typeof meeting.$inferSelect;

export function settingsOf(row: MeetingRow): MeetingSettings {
  return MeetingSettings.parse(row.settings ?? {});
}

const firstName = (name: string) => name.split(/\s+/)[0] ?? name;
const cannotCreate = () => new AppError("unavailable", "Could not create a meeting right now. Please try again.");

/** A random code used by neither a meeting nor a personal room. */
async function unusedCode(db: Database): Promise<string> {
  for (let attempt = 0; attempt < 5; attempt += 1) {
    const code = generateMeetingCode((max) => randomInt(max));
    const meetings = await db.select({ id: meeting.id }).from(meeting).where(eq(meeting.code, code)).limit(1);
    const rooms = await db.select({ userId: personalRoom.userId }).from(personalRoom).where(eq(personalRoom.code, code)).limit(1);
    if (meetings.length === 0 && rooms.length === 0) {
      return code;
    }
  }
  throw cannotCreate();
}

function scheduleColumns(schedule: MeetingSchedule) {
  return {
    scheduledStart: new Date(schedule.startsAt),
    durationMinutes: schedule.durationMinutes,
    recurrence: schedule.recurrence,
    timeZone: schedule.timeZone,
  };
}

export function scheduleOf(row: MeetingRow): MeetingSchedule | null {
  if (!row.scheduledStart || !row.durationMinutes || !row.timeZone || !row.recurrence) {
    return null;
  }
  return {
    startsAt: row.scheduledStart.toISOString(),
    durationMinutes: row.durationMinutes,
    timeZone: row.timeZone,
    recurrence: row.recurrence,
  };
}

export async function createMeeting(
  db: Database,
  host: SessionUser,
  options: { title?: string | undefined; schedule?: MeetingSchedule | undefined; settings?: MeetingSettings } = {},
): Promise<MeetingRow> {
  const inserted = await db
    .insert(meeting)
    .values({
      id: randomUUID(),
      code: await unusedCode(db),
      title: options.title ?? `${firstName(host.name)}'s meeting`,
      hostId: host.id,
      kind: options.schedule ? "scheduled" : "instant",
      ...(options.schedule ? scheduleColumns(options.schedule) : {}),
      ...(options.settings ? { settings: options.settings } : {}),
    })
    .onConflictDoNothing()
    .returning();
  const row = inserted[0];
  if (!row) {
    throw cannotCreate();
  }
  return row;
}

/** The code of this account's permanent room, created the first time it is asked for. */
export async function ensurePersonalRoom(db: Database, owner: SessionUser): Promise<string> {
  const find = async () => {
    const rows = await db.select({ code: personalRoom.code }).from(personalRoom).where(eq(personalRoom.userId, owner.id)).limit(1);
    return rows[0]?.code;
  };
  const existing = await find();
  if (existing) {
    return existing;
  }
  await db.insert(personalRoom).values({ userId: owner.id, code: await unusedCode(db) }).onConflictDoNothing();
  const created = await find();
  if (!created) {
    throw cannotCreate();
  }
  return created;
}

async function latestWithCode(db: Database, code: string): Promise<MeetingRow | null> {
  const rows = await db.select().from(meeting).where(eq(meeting.code, code)).orderBy(desc(meeting.createdAt)).limit(1);
  return rows[0] ?? null;
}

/**
 * The meeting behind a code. A personal room starts a fresh meeting once the last one is over, so its chat,
 * recordings and waiting room never carry over to the next guests.
 */
export async function findMeetingByCode(db: Database, code: string): Promise<MeetingRow> {
  const latest = await latestWithCode(db, code);
  if (latest && !(latest.kind === "personal" && latest.status === "ended")) {
    return latest;
  }
  const rooms = await db
    .select({ room: personalRoom, ownerName: user.name })
    .from(personalRoom)
    .innerJoin(user, eq(user.id, personalRoom.userId))
    .where(eq(personalRoom.code, code))
    .limit(1);
  const found = rooms[0];
  if (!found) {
    if (latest) {
      return latest;
    }
    throw new AppError("not_found", "We could not find a meeting with that code. Check the link and try again.");
  }
  // Two people opening the room at once: the unique index lets one insert win.
  await db
    .insert(meeting)
    .values({
      id: randomUUID(),
      code,
      title: `${firstName(found.ownerName)}'s room`,
      hostId: found.room.userId,
      kind: "personal",
      settings: found.room.settings,
    })
    .onConflictDoNothing();
  const opened = await latestWithCode(db, code);
  if (!opened) {
    throw cannotCreate();
  }
  return opened;
}

export async function updateSchedule(db: Database, row: MeetingRow, input: UpdateScheduleInput): Promise<void> {
  if (row.kind !== "scheduled" || row.cancelledAt) {
    throw new AppError("bad_request", "Only a scheduled meeting can be rescheduled.");
  }
  const change = {
    ...(input.title ? { title: input.title } : {}),
    ...(input.schedule ? scheduleColumns(input.schedule) : {}),
  };
  if (Object.keys(change).length > 0) {
    await db.update(meeting).set(change).where(eq(meeting.id, row.id));
  }
}

/** Cancelling keeps the row, so past runs of a repeating meeting keep their pages. */
export async function cancelMeeting(db: Database, row: MeetingRow): Promise<void> {
  if (row.kind !== "scheduled") {
    throw new AppError("bad_request", "Only a scheduled meeting can be cancelled.");
  }
  await db.update(meeting).set({ cancelledAt: new Date() }).where(eq(meeting.id, row.id));
}

/** Scheduled meetings this person hosts or has joined that still have an occurrence ahead, soonest first. */
export async function upcomingMeetings(db: Database, viewer: SessionUser, now = new Date()): Promise<ScheduledMeeting[]> {
  const rows = await db
    .select()
    .from(meeting)
    .where(
      and(
        eq(meeting.kind, "scheduled"),
        isNull(meeting.cancelledAt),
        or(
          eq(meeting.hostId, viewer.id),
          sql`exists(select 1 from meeting_participant p where p.meeting_id = ${meeting.id} and p.user_id = ${viewer.id})`,
        ),
      ),
    )
    .orderBy(desc(meeting.createdAt))
    .limit(200);
  const upcoming: ScheduledMeeting[] = [];
  for (const row of rows) {
    const schedule = scheduleOf(row);
    const next = schedule ? nextOccurrence(schedule, now) : null;
    if (schedule && next) {
      upcoming.push({ code: row.code, title: row.title, isHost: row.hostId === viewer.id, schedule, nextStartsAt: next.toISOString() });
    }
  }
  return upcoming.sort((a, b) => a.nextStartsAt.localeCompare(b.nextStartsAt));
}

export async function findMeetingById(db: Database, id: string): Promise<MeetingRow | null> {
  const rows = await db.select().from(meeting).where(eq(meeting.id, id)).limit(1);
  return rows[0] ?? null;
}

export async function hostNameOf(db: Database, row: MeetingRow): Promise<string> {
  const rows = await db.select({ name: user.name }).from(user).where(eq(user.id, row.hostId)).limit(1);
  return rows[0]?.name ?? "Host";
}

/** "host" or "cohost" if this user is one according to the database, otherwise null. */
export async function savedHostRole(db: Database, row: MeetingRow, userId: string): Promise<"host" | "cohost" | null> {
  if (row.hostId === userId) {
    return "host";
  }
  const cohost = await db
    .select({ userId: meetingCohost.userId })
    .from(meetingCohost)
    .where(and(eq(meetingCohost.meetingId, row.id), eq(meetingCohost.userId, userId)))
    .limit(1);
  return cohost.length > 0 ? "cohost" : null;
}

export async function roleFor(db: Database, row: MeetingRow, viewer: SessionUser): Promise<ParticipantRole> {
  return (await savedHostRole(db, row, viewer.id)) ?? (viewer.isAnonymous ? "guest" : "participant");
}

export async function setCohost(db: Database, meetingId: string, userId: string, cohost: boolean): Promise<void> {
  if (cohost) {
    await db.insert(meetingCohost).values({ meetingId, userId }).onConflictDoNothing();
    return;
  }
  await db.delete(meetingCohost).where(and(eq(meetingCohost.meetingId, meetingId), eq(meetingCohost.userId, userId)));
}

export async function saveSettings(db: Database, row: MeetingRow, settings: MeetingSettings): Promise<void> {
  await db.update(meeting).set({ settings }).where(eq(meeting.id, row.id));
  if (row.kind === "personal") {
    // Security choices carry into the next use of the room; a lock, transcription and the assistant do not.
    await db
      .update(personalRoom)
      .set({ settings: { ...settings, locked: false, transcription: false, assistant: false } })
      .where(eq(personalRoom.userId, row.hostId));
  }
}

/** Records a join session and gives guests the display name they chose. */
export async function recordJoin(
  db: Database,
  row: MeetingRow,
  viewer: SessionUser,
  displayName: string,
  role: ParticipantRole,
): Promise<void> {
  await db.transaction(async (tx) => {
    if (viewer.isAnonymous && viewer.name !== displayName) {
      await tx.update(user).set({ name: displayName }).where(eq(user.id, viewer.id));
    }
    // A user has at most one open session per meeting; a rejoin closes the stale one.
    await tx
      .update(meetingParticipant)
      .set({ leftAt: new Date() })
      .where(
        and(
          eq(meetingParticipant.meetingId, row.id),
          eq(meetingParticipant.userId, viewer.id),
          isNull(meetingParticipant.leftAt),
        ),
      );
    await tx.insert(meetingParticipant).values({
      id: randomUUID(),
      meetingId: row.id,
      userId: viewer.id,
      displayName,
      role,
    });
    if (row.status === "ended") {
      await tx.update(meeting).set({ status: "open", endedAt: null }).where(eq(meeting.id, row.id));
    }
  });
}

/**
 * Closes the session(s) that belong to a connection which has left. `connectedAt` is when that connection
 * joined the SFU; join rows are written before connecting, so a rejoin row created afterwards stays open.
 */
export async function markParticipantLeft(
  db: Database,
  meetingId: string,
  userId: string,
  connectedAt: Date,
): Promise<void> {
  await db
    .update(meetingParticipant)
    .set({ leftAt: new Date() })
    .where(
      and(
        eq(meetingParticipant.meetingId, meetingId),
        eq(meetingParticipant.userId, userId),
        isNull(meetingParticipant.leftAt),
        lte(meetingParticipant.joinedAt, connectedAt),
      ),
    );
}

export async function markRoomStarted(db: Database, meetingId: string): Promise<void> {
  await db.update(meeting).set({ status: "live", startedAt: new Date() }).where(eq(meeting.id, meetingId));
}

export async function markRoomFinished(db: Database, meetingId: string): Promise<void> {
  const now = new Date();
  await db.transaction(async (tx) => {
    // Transcription and the assistant are opted into per meeting, so the next run starts with them off.
    await tx
      .update(meeting)
      .set({ status: "ended", endedAt: now, settings: sql`${meeting.settings} - 'transcription' - 'assistant'` })
      .where(eq(meeting.id, meetingId));
    await tx
      .update(meetingParticipant)
      .set({ leftAt: now })
      .where(and(eq(meetingParticipant.meetingId, meetingId), isNull(meetingParticipant.leftAt)));
  });
}
