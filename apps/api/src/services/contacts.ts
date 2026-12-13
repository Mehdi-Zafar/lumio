import { contact, meeting, meetingParticipant, user, type Database } from "@lumio/db";
import { AppError, type Contact, type MeetingHistoryEntry } from "@lumio/shared";
import { and, desc, eq, sql } from "drizzle-orm";
import type { SessionUser } from "../http";
import type { PresenceService } from "./presence";

/** The newest run of a meeting (correlated to the outer `meeting` row) that this person connected to. */
const latestAttendedSession = (userId: string) => sql`
  select s.id from meeting_session s
  join session_attendee a on a.session_id = s.id and a.user_id = ${userId} and a.removed_at is null
  where s.meeting_id = meeting.id
  order by s.started_at desc
  limit 1`;

export function createContacts(db: Database, presence: PresenceService) {
  /**
   * Of `ids`, the people whose presence `viewerId` may see: contacts (either direction) and anyone sharing a
   * DM or channel. Meeting chat alone does not count, so joining a big meeting reveals nobody's status.
   */
  async function visible(viewerId: string, ids: string[]): Promise<Set<string>> {
    if (ids.length === 0) {
      return new Set();
    }
    const rows = (await db.execute(sql`
      select distinct t.user_id from (
        select contact_id as user_id from contact where owner_id = ${viewerId}
        union select owner_id as user_id from contact where contact_id = ${viewerId}
        union select other.user_id from conversation_member mine
          join conversation c on c.id = mine.conversation_id and c.kind <> 'meeting'
          join conversation_member other on other.conversation_id = mine.conversation_id
          where mine.user_id = ${viewerId}
      ) t
      where t.user_id in ${ids}
    `)) as unknown as Array<{ user_id: string }>;
    const allowed = new Set(rows.map((row) => row.user_id));
    if (ids.includes(viewerId)) {
      allowed.add(viewerId);
    }
    return allowed;
  }

  async function list(viewer: SessionUser): Promise<Contact[]> {
    const rows = await db
      .select({ id: user.id, name: user.name, email: user.email })
      .from(contact)
      .innerJoin(user, eq(user.id, contact.contactId))
      .where(eq(contact.ownerId, viewer.id))
      .orderBy(user.name);
    const presences = new Map((await presence.lookup(rows.map((row) => row.id))).map((entry) => [entry.userId, entry]));
    return rows.map((row) => ({
      ...row,
      presence: presences.get(row.id) ?? { userId: row.id, state: "offline", status: "auto", statusText: null, inMeeting: false },
    }));
  }

  async function add(viewer: SessionUser, email: string): Promise<void> {
    const rows = await db.select({ id: user.id, isAnonymous: user.isAnonymous }).from(user).where(eq(user.email, email)).limit(1);
    const target = rows[0];
    if (!target || target.isAnonymous) {
      throw new AppError("not_found", "No Lumio account uses that address. Ask them to sign up first.");
    }
    if (target.id === viewer.id) {
      throw new AppError("bad_request", "That is your own address.");
    }
    await db.insert(contact).values({ ownerId: viewer.id, contactId: target.id }).onConflictDoNothing();
  }

  async function remove(viewer: SessionUser, contactId: string): Promise<void> {
    await db.delete(contact).where(and(eq(contact.ownerId, viewer.id), eq(contact.contactId, contactId)));
  }

  /** The meetings someone joined, newest first, with their chat for after the call. */
  async function meetingHistory(viewer: SessionUser): Promise<MeetingHistoryEntry[]> {
    const rows = await db
      .select({
        meetingId: meeting.id,
        code: meeting.code,
        title: meeting.title,
        status: meeting.status,
        joinedAt: sql<Date>`max(${meetingParticipant.joinedAt})`,
        leftAt: sql<Date | null>`max(${meetingParticipant.leftAt})`,
        conversationId: sql<string | null>`(select c.id from conversation c where c.meeting_id = ${meeting.id})`,
        sessionId: sql<string | null>`(${latestAttendedSession(viewer.id)})`,
        hasRecording: sql<boolean>`exists(select 1 from recording r where r.session_id = (${latestAttendedSession(viewer.id)}) and r.status <> 'failed')`,
        hasTranscript: sql<boolean>`exists(select 1 from transcript_segment t where t.session_id = (${latestAttendedSession(viewer.id)}))`,
      })
      .from(meetingParticipant)
      .innerJoin(meeting, eq(meeting.id, meetingParticipant.meetingId))
      .where(eq(meetingParticipant.userId, viewer.id))
      .groupBy(meeting.id)
      .orderBy(desc(sql`max(${meetingParticipant.joinedAt})`))
      .limit(30);
    return rows.map((row) => ({
      meetingId: row.meetingId,
      code: row.code,
      title: row.title,
      status: row.status,
      conversationId: row.conversationId,
      sessionId: row.sessionId,
      hasRecording: row.hasRecording,
      hasTranscript: row.hasTranscript,
      joinedAt: new Date(row.joinedAt).toISOString(),
      leftAt: row.leftAt ? new Date(row.leftAt).toISOString() : null,
    }));
  }

  return { visible, list, add, remove, meetingHistory };
}

export type Contacts = ReturnType<typeof createContacts>;
