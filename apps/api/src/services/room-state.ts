import { recording, type Database } from "@lumio/db";
import type { RoomState } from "@lumio/shared";
import { and, desc, eq, inArray } from "drizzle-orm";
import type { LiveKit } from "../livekit";
import type { Redis } from "ioredis";
import { findMeetingById, settingsOf } from "./meetings";
import { breakoutsOf } from "./side-rooms";

/**
 * "Recording", "transcribing" and the open breakout rooms as everyone in the call sees them. All are derived
 * from stored state here, so there is one place that decides what participants are told.
 */
export function createRoomState(db: Database, livekit: LiveKit, redis: Redis) {
  async function isRecording(meetingId: string): Promise<boolean> {
    const rows = await db
      .select({ id: recording.id })
      .from(recording)
      .where(and(eq(recording.meetingId, meetingId), inArray(recording.status, ["starting", "recording"])))
      .limit(1);
    return rows.length > 0;
  }

  async function lastRecordingFailed(meetingId: string): Promise<boolean> {
    const rows = await db
      .select({ status: recording.status })
      .from(recording)
      .where(eq(recording.meetingId, meetingId))
      .orderBy(desc(recording.createdAt))
      .limit(1);
    return rows[0]?.status === "failed";
  }

  async function publish(meetingId: string): Promise<void> {
    const row = await findMeetingById(db, meetingId);
    if (!row) {
      return;
    }
    const state: RoomState = {
      recording: await isRecording(meetingId),
      recordingFailed: await lastRecordingFailed(meetingId),
      transcription: settingsOf(row).transcription,
      assistant: settingsOf(row).assistant,
      breakouts: await breakoutsOf(redis, meetingId),
    };
    await livekit.setRoomMetadata(meetingId, JSON.stringify(state));
  }

  return { isRecording, publish };
}

export type RoomStates = ReturnType<typeof createRoomState>;
