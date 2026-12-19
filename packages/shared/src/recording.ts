import { z } from "zod";
import { Message } from "./chat";
import { AgendaItem, Poll, Question } from "./activities";
import { MeetingSummaryDoc, Moment, Outcome } from "./assistant";
import { Breakouts } from "./side-rooms";

/** The name the transcription agent registers with; the API dispatches it into rooms by this name. */
export const TRANSCRIBER_AGENT_NAME = "lumio-transcriber";

/**
 * Live state of a meeting, stored as LiveKit room metadata. Only the server can write it, and everyone in the
 * room (guests included) is told when it changes.
 */
export const RoomState = z.object({
  recording: z.boolean().default(false),
  /** The latest recording ended in failure; people in the call are told nothing was saved. */
  recordingFailed: z.boolean().default(false),
  transcription: z.boolean().default(false),
  /** What is said and written is being read by the AI assistant. */
  assistant: z.boolean().default(false),
  /** Set while breakout rooms are open. */
  breakouts: Breakouts.nullable().default(null),
});
export type RoomState = z.infer<typeof RoomState>;

export function parseRoomState(raw: string | undefined): RoomState {
  const none: RoomState = { recording: false, recordingFailed: false, transcription: false, assistant: false, breakouts: null };
  if (!raw) {
    return none;
  }
  try {
    const parsed = RoomState.safeParse(JSON.parse(raw));
    return parsed.success ? parsed.data : none;
  } catch {
    return none;
  }
}

/** A finished line of speech, sent by the agent on the caption data channel. */
export const CaptionMessage = z.object({
  id: z.string().max(64),
  speakerId: z.string().max(64),
  speakerName: z.string().max(60),
  text: z.string().max(4000),
});
export type CaptionMessage = z.infer<typeof CaptionMessage>;

export const TranscriptSegmentInput = z.object({
  /** Chosen by the agent, so a retried upload is stored once. */
  id: z.uuid(),
  speakerId: z.string().min(1).max(64),
  speakerName: z.string().min(1).max(60),
  text: z.string().trim().min(1).max(4000),
  startedAt: z.iso.datetime(),
  endedAt: z.iso.datetime(),
});
export type TranscriptSegmentInput = z.infer<typeof TranscriptSegmentInput>;

export const TranscriptUpload = z.object({
  /** LiveKit's id for this run of the room. */
  roomSid: z.string().min(1).max(64),
  segments: z.array(TranscriptSegmentInput).min(1).max(50),
});
export type TranscriptUpload = z.infer<typeof TranscriptUpload>;

export const RecordingStatus = z.enum(["starting", "recording", "processing", "ready", "failed"]);
export type RecordingStatus = z.infer<typeof RecordingStatus>;

export const Recording = z.object({
  id: z.string(),
  status: RecordingStatus,
  /** When the first frame was written; transcript times are lined up against this. */
  startedAt: z.string().nullable(),
  createdAt: z.string(),
  durationMs: z.number().nullable(),
  sizeBytes: z.number().nullable(),
});
export type Recording = z.infer<typeof Recording>;

export const TranscriptSegment = z.object({
  id: z.string(),
  speakerId: z.string().nullable(),
  speakerName: z.string(),
  text: z.string(),
  startedAt: z.string(),
  endedAt: z.string(),
});
export type TranscriptSegment = z.infer<typeof TranscriptSegment>;

export const SessionRef = z.object({ id: z.string(), startedAt: z.string(), endedAt: z.string().nullable() });
export type SessionRef = z.infer<typeof SessionRef>;

/** Everything on a meeting page: one run of a meeting, from the first join to the last leave. */
export const Recap = z.object({
  session: SessionRef,
  meeting: z.object({ code: z.string(), title: z.string() }),
  /** The host can delete the recording and transcript. */
  isHost: z.boolean(),
  attendees: z.array(z.object({ name: z.string(), isGuest: z.boolean(), joinedAt: z.string(), leftAt: z.string().nullable() })),
  recordings: z.array(Recording),
  transcript: z.array(TranscriptSegment),
  /** Meeting chat from this run; empty if the viewer is not in the chat. */
  chat: z.array(Message),
  agenda: z.array(AgendaItem),
  polls: z.array(Poll),
  questions: z.array(Question),
  /** The AI assistant was on during this run. */
  assistant: z.boolean(),
  /** A summary can be written: the assistant was on and this server has a language model. */
  canSummarize: z.boolean(),
  summary: MeetingSummaryDoc.nullable(),
  outcomes: z.array(Outcome),
  moments: z.array(Moment),
  /** True when this run has shared notes or a whiteboard to load. */
  hasDocument: z.boolean(),
  /** Other runs of the same meeting that the viewer can open (recurring meetings). */
  otherSessions: z.array(SessionRef),
});
export type Recap = z.infer<typeof Recap>;

/**
 * Where a transcript line falls in a recording, in seconds, or null if it was said before the recording
 * started or after it ended. A little slack covers clock jitter between the agent and the recorder.
 */
export function offsetInRecording(segment: Pick<TranscriptSegment, "startedAt" | "endedAt">, recording: Recording): number | null {
  if (!recording.startedAt || recording.durationMs === null) {
    return null;
  }
  const start = new Date(recording.startedAt).getTime();
  const begins = new Date(segment.startedAt).getTime() - start;
  const ends = new Date(segment.endedAt).getTime() - start;
  if (ends < 0 || begins > recording.durationMs + 1000) {
    return null;
  }
  return Math.max(0, begins / 1000);
}
