import { meeting, transcriptSegment, user, type Database } from "@lumio/db";
import { AppError, TRANSCRIBER_AGENT_NAME, type TranscriptSegment, type TranscriptUpload } from "@lumio/shared";
import { eq, inArray, sql } from "drizzle-orm";
import type { Redis } from "ioredis";
import type { Config } from "../config";
import type { LiveKit } from "../livekit";
import { findMeetingById, saveSettings, settingsOf, type MeetingRow } from "./meetings";
import type { RoomStates } from "./room-state";
import type { Sessions } from "./sessions";

/**
 * After transcription is switched off or the meeting ends, the agent may still deliver what was said just
 * before. A slow speech service can be some way behind, so this is generous.
 */
const FLUSH_GRACE_SECONDS = 120;
const graceKey = (meetingId: string) => `meeting:${meetingId}:transcript-flush`;

/** Opt-in live transcription: dispatches the agent and stores what it hears. Never logs transcript text. */
export function createTranscription(deps: {
  db: Database;
  redis: Redis;
  config: Config;
  livekit: LiveKit;
  sessions: Sessions;
  roomState: RoomStates;
}) {
  const { db, redis, config, livekit, sessions, roomState } = deps;
  const available = config.STT_PROVIDER !== "none";

  async function setEnabled(row: MeetingRow, enabled: boolean): Promise<void> {
    if (enabled && settingsOf(row).encrypted) {
      throw new AppError("forbidden", "This meeting is end-to-end encrypted, so it cannot be transcribed.");
    }
    if (enabled && !available) {
      throw new AppError("unavailable", "Transcription is not set up on this server.");
    }
    // The assistant reads the transcript, so switching transcription off switches it off too.
    const assistant = enabled && settingsOf(row).assistant;
    await saveSettings(db, row, { ...settingsOf(row), transcription: enabled, assistant });
    if (enabled) {
      await redis.del(graceKey(row.id));
    } else {
      await redis.set(graceKey(row.id), "1", "EX", FLUSH_GRACE_SECONDS);
    }
    // Everyone is told before the agent starts listening.
    await roomState.publish(row.id);
    if (enabled) {
      try {
        await livekit.dispatchAgent(row.id, TRANSCRIBER_AGENT_NAME);
      } catch {
        await saveSettings(db, row, { ...settingsOf(row), transcription: false, assistant: false });
        await roomState.publish(row.id);
        throw new AppError("unavailable", "Transcription could not start. Please try again.");
      }
    }
  }

  /**
   * Dispatches the agent again wherever it should be listening and is not: no worker was free when it was
   * first asked, or the worker restarted mid-meeting.
   */
  async function recover(): Promise<void> {
    if (!available) {
      return;
    }
    const wanted = await db
      .select({ id: meeting.id })
      .from(meeting)
      .where(sql`${meeting.settings}->>'transcription' = 'true'`)
      .limit(200);
    for (const { id } of wanted) {
      if (await livekit.agentMissing(id, TRANSCRIBER_AGENT_NAME)) {
        await livekit.dispatchAgent(id, TRANSCRIBER_AGENT_NAME);
      }
    }
  }

  /** Called before a finished room switches its transcription off, so the last lines are still accepted. */
  async function roomFinishing(meetingId: string): Promise<void> {
    const row = await findMeetingById(db, meetingId);
    if (row && settingsOf(row).transcription) {
      await redis.set(graceKey(meetingId), "1", "EX", FLUSH_GRACE_SECONDS);
    }
  }

  async function ingest(meetingId: string, upload: TranscriptUpload): Promise<number> {
    const row = await findMeetingById(db, meetingId);
    if (!row) {
      throw new AppError("not_found", "That meeting does not exist.");
    }
    if (!settingsOf(row).transcription && !(await redis.exists(graceKey(meetingId)))) {
      throw new AppError("forbidden", "Transcription is off for this meeting.");
    }
    const session = await sessions.ensure(meetingId, upload.roomSid);
    if (!session) {
      throw new AppError("bad_request", "That room run belongs to another meeting.");
    }
    const speakerIds = [...new Set(upload.segments.map((segment) => segment.speakerId))];
    const known = new Set((await db.select({ id: user.id }).from(user).where(inArray(user.id, speakerIds))).map((entry) => entry.id));
    const inserted = await db
      .insert(transcriptSegment)
      .values(
        upload.segments.map((segment) => ({
          id: segment.id,
          sessionId: session.id,
          userId: known.has(segment.speakerId) ? segment.speakerId : null,
          speakerName: segment.speakerName,
          text: segment.text,
          startedAt: new Date(segment.startedAt),
          endedAt: new Date(segment.endedAt),
        })),
      )
      .onConflictDoNothing()
      .returning({ id: transcriptSegment.id });
    return inserted.length;
  }

  async function forSession(sessionId: string): Promise<TranscriptSegment[]> {
    const rows = await db
      .select()
      .from(transcriptSegment)
      .where(eq(transcriptSegment.sessionId, sessionId))
      .orderBy(transcriptSegment.startedAt)
      .limit(20_000);
    return rows.map((row) => ({
      id: row.id,
      speakerId: row.userId,
      speakerName: row.speakerName,
      text: row.text,
      startedAt: row.startedAt.toISOString(),
      endedAt: row.endedAt.toISOString(),
    }));
  }

  async function removeForSession(sessionId: string): Promise<void> {
    await db.delete(transcriptSegment).where(eq(transcriptSegment.sessionId, sessionId));
  }

  return { available, setEnabled, recover, roomFinishing, ingest, forSession, removeForSession };
}

export type Transcription = ReturnType<typeof createTranscription>;
