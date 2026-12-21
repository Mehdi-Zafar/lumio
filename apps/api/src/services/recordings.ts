import { randomUUID } from "node:crypto";
import { meeting, recording, type Database } from "@lumio/db";
import { AppError, type Recording } from "@lumio/shared";
import { and, eq, inArray, lt } from "drizzle-orm";
import { EgressStatus, EncodedFileOutput, EncodedFileType, EncodingOptionsPreset, S3Upload, ServerError, type EgressInfo } from "livekit-server-sdk";
import type { Config } from "../config";
import type { SessionUser } from "../http";
import type { LiveKit } from "../livekit";
import { settingsOf, type MeetingRow } from "./meetings";
import type { RoomStates } from "./room-state";
import type { Sessions } from "./sessions";
import type { Storage } from "./storage";

export type RecordingRow = typeof recording.$inferSelect;

/** A recording that has not reported back after this long is checked against the recorder. */
const RECONCILE_AFTER_MS = 20_000;
/** A job the recorder has never heard of is given up after this long. */
const ABANDON_AFTER_MS = 10 * 60_000;
/** Playback links must outlast a long viewing session with seeking. */
const PLAYBACK_LINK_SECONDS = 4 * 60 * 60;

const active: RecordingRow["status"][] = ["starting", "recording"];
const unfinished: RecordingRow["status"][] = ["starting", "recording", "processing"];

const noRecording = () => new AppError("not_found", "That recording does not exist, or you cannot open it.");

export function toRecording(row: RecordingRow): Recording {
  return {
    id: row.id,
    status: row.status,
    startedAt: row.startedAt?.toISOString() ?? null,
    createdAt: row.createdAt.toISOString(),
    durationMs: row.durationMs,
    sizeBytes: row.sizeBytes,
  };
}

const nanosToMillis = (nanos: bigint) => Number(nanos / 1_000_000n);

/** Server-side recording with LiveKit Egress: one composited MP4 per recording, stored in S3. */
export function createRecordings(deps: {
  db: Database;
  config: Config;
  livekit: LiveKit;
  storage: Storage;
  sessions: Sessions;
  roomState: RoomStates;
  log: { warn: (details: object, message: string) => void };
}) {
  const { db, config, livekit, storage, sessions, roomState, log } = deps;

  function fileOutput(key: string): EncodedFileOutput {
    return new EncodedFileOutput({
      fileType: EncodedFileType.MP4,
      filepath: key,
      disableManifest: true,
      output: {
        case: "s3",
        value: new S3Upload({
          accessKey: config.S3_ACCESS_KEY,
          secret: config.S3_SECRET_KEY,
          endpoint: config.S3_EGRESS_ENDPOINT || config.S3_ENDPOINT,
          region: config.S3_REGION,
          bucket: config.S3_BUCKET,
          forcePathStyle: config.S3_FORCE_PATH_STYLE,
        }),
      },
    });
  }

  async function start(row: MeetingRow, viewer: SessionUser): Promise<Recording> {
    if (settingsOf(row).encrypted) {
      throw new AppError("forbidden", "This meeting is end-to-end encrypted, so it cannot be recorded.");
    }
    const sid = await livekit.roomSid(row.id);
    const session = sid ? await sessions.ensure(row.id, sid) : null;
    if (!session || (await livekit.participants(row.id)).length === 0) {
      throw new AppError("conflict", "Join the meeting before you start recording.");
    }

    const id = randomUUID();
    const storageKey = `recordings/${row.id}/${id}.mp4`;
    const inserted = await db
      .insert(recording)
      .values({ id, meetingId: row.id, sessionId: session.id, startedById: viewer.id, storageKey })
      .onConflictDoNothing()
      .returning();
    const created = inserted[0];
    if (!created) {
      throw new AppError("conflict", "This meeting is already being recorded.");
    }

    // People are told before the first frame is captured.
    await roomState.publish(row.id);
    try {
      await storage.ensureBucket();
      const info = await livekit.egress.startRoomCompositeEgress(row.id, fileOutput(storageKey), {
        layout: "grid",
        encodingOptions: EncodingOptionsPreset.H264_720P_30,
      });
      await db.update(recording).set({ egressId: info.egressId }).where(eq(recording.id, id));
    } catch (error) {
      log.warn({ err: error instanceof Error ? error.message : error }, "recording could not start");
      await db.update(recording).set({ status: "failed", endedAt: new Date() }).where(eq(recording.id, id));
      await roomState.publish(row.id);
      throw new AppError("unavailable", "Recording could not start. Check that the recording service is running.");
    }
    return toRecording(created);
  }

  async function stop(row: MeetingRow): Promise<void> {
    const rows = await db
      .update(recording)
      .set({ status: "processing" })
      .where(and(eq(recording.meetingId, row.id), inArray(recording.status, active)))
      .returning();
    await roomState.publish(row.id);
    for (const current of rows) {
      if (!current.egressId) {
        continue;
      }
      try {
        await livekit.egress.stopEgress(current.egressId);
      } catch {
        // Already finished; the webhook or the reconcile job records how it ended.
      }
    }
  }

  /** Applies the recorder's view of a job (from a webhook or a poll). */
  async function handleEgress(info: EgressInfo): Promise<void> {
    const rows = await db.select().from(recording).where(eq(recording.egressId, info.egressId)).limit(1);
    const current = rows[0];
    if (!current || current.status === "ready" || current.status === "failed") {
      return;
    }
    const file = info.fileResults[0];
    const startedAt = file && file.startedAt > 0n ? new Date(nanosToMillis(file.startedAt)) : current.startedAt;

    let change: Partial<RecordingRow>;
    switch (info.status) {
      case EgressStatus.EGRESS_STARTING:
        return;
      case EgressStatus.EGRESS_ACTIVE:
        // A late "active" report must not undo a stop that is already under way.
        change = { status: current.status === "processing" ? "processing" : "recording", startedAt };
        break;
      case EgressStatus.EGRESS_ENDING:
        change = { status: "processing", startedAt };
        break;
      case EgressStatus.EGRESS_COMPLETE:
      case EgressStatus.EGRESS_LIMIT_REACHED:
        change =
          file && file.size > 0n
            ? {
                status: "ready",
                startedAt,
                durationMs: nanosToMillis(file.duration),
                sizeBytes: Number(file.size),
                endedAt: new Date(),
              }
            : { status: "failed", endedAt: new Date() };
        break;
      default:
        change = { status: "failed", endedAt: new Date() };
    }
    await db.update(recording).set(change).where(eq(recording.id, current.id));
    if (change.status !== "recording") {
      await roomState.publish(current.meetingId);
    }
  }

  /** The recorder forgets its jobs when it restarts, and then says so with an error rather than an empty list. */
  async function findJob(egressId: string) {
    try {
      return (await livekit.egress.listEgress({ egressId }))[0];
    } catch (error) {
      if (error instanceof ServerError && error.code === "not_found") {
        return undefined;
      }
      throw error;
    }
  }

  /** Catches recordings whose webhooks were lost, so none stays "recording" for ever. */
  async function reconcile(): Promise<void> {
    const stale = await db
      .select()
      .from(recording)
      .where(and(inArray(recording.status, unfinished), lt(recording.createdAt, new Date(Date.now() - RECONCILE_AFTER_MS))))
      .limit(50);
    for (const current of stale) {
      const job = current.egressId ? await findJob(current.egressId) : undefined;
      if (job) {
        await handleEgress(job);
      } else if (Date.now() - current.createdAt.getTime() > ABANDON_AFTER_MS) {
        await db.update(recording).set({ status: "failed", endedAt: new Date() }).where(eq(recording.id, current.id));
        await roomState.publish(current.meetingId);
      }
    }
  }

  async function forSession(sessionId: string): Promise<Recording[]> {
    const rows = await db.select().from(recording).where(eq(recording.sessionId, sessionId)).orderBy(recording.createdAt);
    return rows.map(toRecording);
  }

  async function requireRecording(recordingId: string): Promise<RecordingRow> {
    const rows = await db.select().from(recording).where(eq(recording.id, recordingId)).limit(1);
    const row = rows[0];
    if (!row) {
      throw noRecording();
    }
    return row;
  }

  /** A short-lived storage link, after checking that the viewer was in the meeting. */
  async function playbackUrl(recordingId: string, viewer: SessionUser, download = false): Promise<string> {
    const row = await requireRecording(recordingId);
    await sessions.require(row.sessionId, viewer);
    if (row.status !== "ready") {
      throw new AppError("conflict", "This recording is not ready yet.");
    }
    return storage.downloadUrl(row.storageKey, {
      fileName: `recording-${row.createdAt.toISOString().slice(0, 10)}.mp4`,
      contentType: "video/mp4",
      inline: !download,
      expiresInSeconds: PLAYBACK_LINK_SECONDS,
    });
  }

  async function remove(recordingId: string, viewer: SessionUser): Promise<void> {
    const row = await requireRecording(recordingId);
    const rows = await db.select({ hostId: meeting.hostId }).from(meeting).where(eq(meeting.id, row.meetingId)).limit(1);
    if (rows[0]?.hostId !== viewer.id) {
      throw new AppError("forbidden", "Only the host can delete a recording.");
    }
    if (unfinished.includes(row.status)) {
      throw new AppError("conflict", "Wait for the recording to finish before deleting it.");
    }
    await storage.remove([row.storageKey]);
    await db.delete(recording).where(eq(recording.id, row.id));
  }

  /** Deletes finished recordings older than the retention period, when one is set. */
  async function prune(): Promise<number> {
    if (config.RECORDING_RETENTION_DAYS === 0) {
      return 0;
    }
    const cutoff = new Date(Date.now() - config.RECORDING_RETENTION_DAYS * 24 * 60 * 60 * 1000);
    const rows = await db
      .select({ id: recording.id, storageKey: recording.storageKey })
      .from(recording)
      .where(and(inArray(recording.status, ["ready", "failed"]), lt(recording.createdAt, cutoff)))
      .limit(500);
    if (rows.length === 0) {
      return 0;
    }
    // Files first: a failure leaves the row, so the next round tries again.
    await storage.remove(rows.map((row) => row.storageKey));
    await db.delete(recording).where(inArray(recording.id, rows.map((row) => row.id)));
    return rows.length;
  }

  return { start, stop, handleEgress, reconcile, forSession, playbackUrl, remove, prune };
}

export type Recordings = ReturnType<typeof createRecordings>;
