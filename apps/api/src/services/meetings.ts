import { randomInt, randomUUID } from "node:crypto";
import { meeting, meetingCohost, meetingParticipant, user, type Database } from "@lumio/db";
import { AppError, generateMeetingCode, MeetingSettings, type ParticipantRole } from "@lumio/shared";
import { and, eq, isNull, lte } from "drizzle-orm";
import type { SessionUser } from "../http";

export type MeetingRow = typeof meeting.$inferSelect;

export function settingsOf(row: MeetingRow): MeetingSettings {
  return MeetingSettings.parse(row.settings ?? {});
}

export async function createMeeting(db: Database, host: SessionUser, title?: string): Promise<MeetingRow> {
  const finalTitle = title ?? `${host.name.split(/\s+/)[0] ?? host.name}'s meeting`;
  // Codes are random; retry on the rare unique-index collision.
  for (let attempt = 0; attempt < 5; attempt += 1) {
    const code = generateMeetingCode((max) => randomInt(max));
    const inserted = await db
      .insert(meeting)
      .values({ id: randomUUID(), code, title: finalTitle, hostId: host.id, kind: "instant" })
      .onConflictDoNothing({ target: meeting.code })
      .returning();
    const row = inserted[0];
    if (row) {
      return row;
    }
  }
  throw new AppError("unavailable", "Could not create a meeting right now. Please try again.");
}

export async function findMeetingByCode(db: Database, code: string): Promise<MeetingRow> {
  const rows = await db.select().from(meeting).where(eq(meeting.code, code)).limit(1);
  const row = rows[0];
  if (!row) {
    throw new AppError("not_found", "We could not find a meeting with that code. Check the link and try again.");
  }
  return row;
}

export async function findMeetingById(db: Database, id: string): Promise<MeetingRow | null> {
  const rows = await db.select().from(meeting).where(eq(meeting.id, id)).limit(1);
  return rows[0] ?? null;
}

export async function hostNameOf(db: Database, row: MeetingRow): Promise<string> {
  const rows = await db.select({ name: user.name }).from(user).where(eq(user.id, row.hostId)).limit(1);
  return rows[0]?.name ?? "Host";
}

export async function roleFor(db: Database, row: MeetingRow, viewer: SessionUser): Promise<ParticipantRole> {
  if (row.hostId === viewer.id) {
    return "host";
  }
  const cohost = await db
    .select({ userId: meetingCohost.userId })
    .from(meetingCohost)
    .where(and(eq(meetingCohost.meetingId, row.id), eq(meetingCohost.userId, viewer.id)))
    .limit(1);
  if (cohost.length > 0) {
    return "cohost";
  }
  return viewer.isAnonymous ? "guest" : "participant";
}

export async function setCohost(db: Database, meetingId: string, userId: string, cohost: boolean): Promise<void> {
  if (cohost) {
    await db.insert(meetingCohost).values({ meetingId, userId }).onConflictDoNothing();
    return;
  }
  await db.delete(meetingCohost).where(and(eq(meetingCohost.meetingId, meetingId), eq(meetingCohost.userId, userId)));
}

export async function saveSettings(db: Database, meetingId: string, settings: MeetingSettings): Promise<void> {
  await db.update(meeting).set({ settings }).where(eq(meeting.id, meetingId));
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
    await tx.update(meeting).set({ status: "ended", endedAt: now }).where(eq(meeting.id, meetingId));
    await tx
      .update(meetingParticipant)
      .set({ leftAt: now })
      .where(and(eq(meetingParticipant.meetingId, meetingId), isNull(meetingParticipant.leftAt)));
  });
}
