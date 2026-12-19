import { randomUUID } from "node:crypto";
import { meeting, meetingSession, sessionAttendee, user, type Database } from "@lumio/db";
import { AppError, type SessionRef } from "@lumio/shared";
import { and, desc, eq, gt, inArray, isNull, ne, or, sql } from "drizzle-orm";
import type { SessionUser } from "../http";

export type SessionRow = typeof meetingSession.$inferSelect;

const noSession = () => new AppError("not_found", "That meeting page does not exist, or you were not in the meeting.");

export function sessionRef(row: Pick<SessionRow, "id" | "startedAt" | "endedAt">): SessionRef {
  return { id: row.id, startedAt: row.startedAt.toISOString(), endedAt: row.endedAt?.toISOString() ?? null };
}

/**
 * Sessions are the runs of a meeting room. They are created from LiveKit's webhooks (and on demand by the
 * recorder and the transcriber), keyed by the room's sid, so events that arrive out of order agree.
 */
export function createSessions(db: Database) {
  /** The session for this run of the room; null if the meeting is unknown or the sid belongs to another one. */
  async function ensure(meetingId: string, roomSid: string): Promise<SessionRow | null> {
    const exists = await db.select({ id: meeting.id }).from(meeting).where(eq(meeting.id, meetingId)).limit(1);
    if (exists.length === 0) {
      return null;
    }
    await db.insert(meetingSession).values({ id: randomUUID(), meetingId, roomSid, startedAt: new Date() }).onConflictDoNothing();
    const rows = await db.select().from(meetingSession).where(eq(meetingSession.roomSid, roomSid)).limit(1);
    const row = rows[0];
    return row && row.meetingId === meetingId ? row : null;
  }

  async function attendeeJoined(sessionId: string, userId: string, displayName: string): Promise<void> {
    const rows = await db.select({ isAnonymous: user.isAnonymous }).from(user).where(eq(user.id, userId)).limit(1);
    const account = rows[0];
    if (!account) {
      return;
    }
    await db
      .insert(sessionAttendee)
      .values({ sessionId, userId, displayName, isGuest: Boolean(account.isAnonymous) })
      .onConflictDoUpdate({ target: [sessionAttendee.sessionId, sessionAttendee.userId], set: { displayName, leftAt: null } });
  }

  /** When this person first connected in this run. */
  async function joinedAt(sessionId: string, userId: string): Promise<Date | null> {
    const rows = await db
      .select({ joinedAt: sessionAttendee.joinedAt })
      .from(sessionAttendee)
      .where(and(eq(sessionAttendee.sessionId, sessionId), eq(sessionAttendee.userId, userId)))
      .limit(1);
    return rows[0]?.joinedAt ?? null;
  }

  async function attendeeLeft(sessionId: string, userId: string): Promise<void> {
    await db
      .update(sessionAttendee)
      .set({ leftAt: new Date() })
      .where(and(eq(sessionAttendee.sessionId, sessionId), eq(sessionAttendee.userId, userId)));
  }

  /** Ends the run of this room and returns the ids of the sessions that were closed. */
  async function close(roomSid: string): Promise<string[]> {
    const now = new Date();
    const rows = await db
      .update(meetingSession)
      .set({ endedAt: now })
      .where(and(eq(meetingSession.roomSid, roomSid), isNull(meetingSession.endedAt)))
      .returning({ id: meetingSession.id });
    const ids = rows.map((row) => row.id);
    if (ids.length > 0) {
      await db
        .update(sessionAttendee)
        .set({ leftAt: now })
        .where(and(inArray(sessionAttendee.sessionId, ids), isNull(sessionAttendee.leftAt)));
    }
    return ids;
  }

  /** Someone the host removed loses the page of the run they were removed from. */
  async function markRemoved(meetingId: string, userId: string): Promise<void> {
    await db.execute(sql`
      update session_attendee a set removed_at = now()
      from meeting_session s
      where a.session_id = s.id and s.meeting_id = ${meetingId} and s.ended_at is null and a.user_id = ${userId}
    `);
  }

  /** Runs of a meeting whose page this person may open: the host sees all, others the ones they were in. */
  async function accessible(meetingId: string, viewer: SessionUser): Promise<SessionRef[]> {
    const rows = await db
      .selectDistinct({ id: meetingSession.id, startedAt: meetingSession.startedAt, endedAt: meetingSession.endedAt })
      .from(meetingSession)
      .innerJoin(meeting, eq(meeting.id, meetingSession.meetingId))
      .leftJoin(
        sessionAttendee,
        and(eq(sessionAttendee.sessionId, meetingSession.id), eq(sessionAttendee.userId, viewer.id), isNull(sessionAttendee.removedAt)),
      )
      .where(and(eq(meetingSession.meetingId, meetingId), or(eq(meeting.hostId, viewer.id), eq(sessionAttendee.userId, viewer.id))))
      .orderBy(desc(meetingSession.startedAt))
      .limit(50);
    return rows.map(sessionRef);
  }

  /** The session and its meeting, if this person may see its recording and transcript. Otherwise 404. */
  async function require(sessionId: string, viewer: SessionUser) {
    const rows = await db
      .select({ session: meetingSession, meeting })
      .from(meetingSession)
      .innerJoin(meeting, eq(meeting.id, meetingSession.meetingId))
      .where(eq(meetingSession.id, sessionId))
      .limit(1);
    const found = rows[0];
    if (!found) {
      throw noSession();
    }
    const isHost = found.meeting.hostId === viewer.id;
    if (!isHost) {
      const attended = await db
        .select({ userId: sessionAttendee.userId })
        .from(sessionAttendee)
        .where(and(eq(sessionAttendee.sessionId, sessionId), eq(sessionAttendee.userId, viewer.id), isNull(sessionAttendee.removedAt)))
        .limit(1);
      if (attended.length === 0) {
        throw noSession();
      }
    }
    return { ...found, isHost };
  }

  async function attendees(sessionId: string) {
    const rows = await db
      .select()
      .from(sessionAttendee)
      .where(and(eq(sessionAttendee.sessionId, sessionId), isNull(sessionAttendee.removedAt)))
      .orderBy(sessionAttendee.joinedAt);
    return rows.map((row) => ({
      name: row.displayName,
      isGuest: row.isGuest,
      joinedAt: row.joinedAt.toISOString(),
      leftAt: row.leftAt?.toISOString() ?? null,
    }));
  }

  /** When the next run of the same meeting began, which bounds this run's chat. */
  async function nextStart(row: SessionRow): Promise<Date | null> {
    const rows = await db
      .select({ startedAt: meetingSession.startedAt })
      .from(meetingSession)
      // Not by time alone: the column keeps microseconds and `row.startedAt` does not, so a session would
      // otherwise count as coming after itself.
      .where(
        and(eq(meetingSession.meetingId, row.meetingId), ne(meetingSession.id, row.id), gt(meetingSession.startedAt, row.startedAt)),
      )
      .orderBy(meetingSession.startedAt)
      .limit(1);
    return rows[0]?.startedAt ?? null;
  }

  return { ensure, attendeeJoined, joinedAt, attendeeLeft, close, markRemoved, accessible, require, attendees, nextStart };
}

export type Sessions = ReturnType<typeof createSessions>;
