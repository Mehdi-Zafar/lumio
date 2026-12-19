import { z } from "zod";
import { MeetingSchedule } from "./schedule";
import { SideRoomRef } from "./side-rooms";

/** Meeting codes look like "kqd-mvwx-pta": lowercase letters without ambiguous characters. */
export const MEETING_CODE_ALPHABET = "abcdefghjkmnpqrstuvwxyz";
export const MeetingCode = z
  .string()
  .trim()
  .toLowerCase()
  .regex(/^[a-z]{3}-[a-z]{4}-[a-z]{3}$/, "That is not a valid meeting code.");

export function generateMeetingCode(random: (max: number) => number): string {
  const pick = (count: number) =>
    Array.from({ length: count }, () => MEETING_CODE_ALPHABET[random(MEETING_CODE_ALPHABET.length)]).join("");
  return `${pick(3)}-${pick(4)}-${pick(3)}`;
}

/** Accepts a bare code or a full invite link and returns the code, or null. */
export function extractMeetingCode(input: string): string | null {
  const match = /([a-z]{3}-[a-z]{4}-[a-z]{3})/i.exec(input.trim());
  return match?.[1]?.toLowerCase() ?? null;
}

export const DisplayName = z
  .string()
  .trim()
  .min(1, "Enter a name so others know who you are.")
  .max(60, "Keep your name under 60 characters.");

export const MeetingTitle = z.string().trim().min(1, "Give the meeting a title.").max(120);

export const Passcode = z
  .string()
  .trim()
  .min(4, "Passcodes are at least 4 characters.")
  .max(32, "Passcodes are at most 32 characters.");

export const ParticipantRole = z.enum(["host", "cohost", "participant", "guest"]);
export type ParticipantRole = z.infer<typeof ParticipantRole>;

export function isHostRole(role: ParticipantRole | undefined | null): boolean {
  return role === "host" || role === "cohost";
}

/** Stored meeting settings. Parsed with defaults so older rows stay valid. */
export const MeetingSettings = z.object({
  waitingRoom: z.boolean().default(false),
  locked: z.boolean().default(false),
  /** scrypt hash of the passcode; never sent to clients. */
  passcodeHash: z.string().nullable().default(null),
  /** Who may share their screen. */
  screenShare: z.enum(["everyone", "hosts"]).default("everyone"),
  /** When false, participants stay muted unless a host allows them to speak. */
  allowUnmute: z.boolean().default(true),
  /** When false, only hosts and co-hosts can post in the meeting chat. */
  allowChat: z.boolean().default(true),
  /** Live captions and a saved transcript. Off until a host turns it on, and again after each run. */
  transcription: z.boolean().default(false),
  /** The AI assistant (suggestions, catch-up, summary). Needs transcription, and resets with it. */
  assistant: z.boolean().default(false),
  /** Audio, video and screens are encrypted end to end. Chosen when the meeting is created. */
  encrypted: z.boolean().default(false),
  /** A digest of the meeting's key, so a wrong key is noticed before joining. It does not reveal the key. */
  encryptionCheck: z.string().max(64).nullable().default(null),
});
export type MeetingSettings = z.infer<typeof MeetingSettings>;

/** Settings as clients see them (no hash). */
export const PublicMeetingSettings = MeetingSettings.omit({ passcodeHash: true }).extend({
  hasPasscode: z.boolean(),
});
export type PublicMeetingSettings = z.infer<typeof PublicMeetingSettings>;

export function publicSettings(settings: MeetingSettings): PublicMeetingSettings {
  const { passcodeHash, ...rest } = settings;
  return { ...rest, hasPasscode: passcodeHash !== null };
}

export const UpdateMeetingSettingsInput = z
  .object({
    waitingRoom: z.boolean(),
    locked: z.boolean(),
    /** A new passcode, or null to remove it. */
    passcode: Passcode.nullable(),
    screenShare: z.enum(["everyone", "hosts"]),
    allowUnmute: z.boolean(),
    allowChat: z.boolean(),
  })
  .partial();
export type UpdateMeetingSettingsInput = z.infer<typeof UpdateMeetingSettingsInput>;

export const CreateMeetingInput = z.object({
  title: MeetingTitle.optional(),
  /** Present for a scheduled meeting; absent for one that starts now. */
  schedule: MeetingSchedule.optional(),
  waitingRoom: z.boolean().optional(),
  passcode: Passcode.optional(),
  /** Present for an end-to-end encrypted meeting; only meetings that start now can be encrypted. */
  encryptionCheck: z.string().regex(/^[A-Za-z0-9_-]{43}$/).optional(),
});
export type CreateMeetingInput = z.infer<typeof CreateMeetingInput>;

export const MeetingKind = z.enum(["instant", "scheduled", "personal"]);
export type MeetingKind = z.infer<typeof MeetingKind>;

export const UpdateScheduleInput = z.object({ title: MeetingTitle.optional(), schedule: MeetingSchedule.optional() });
export type UpdateScheduleInput = z.infer<typeof UpdateScheduleInput>;

export const ScheduledMeeting = z.object({
  code: z.string(),
  title: z.string(),
  isHost: z.boolean(),
  schedule: MeetingSchedule,
  /** The next occurrence that has not finished yet. */
  nextStartsAt: z.string(),
});
export type ScheduledMeeting = z.infer<typeof ScheduledMeeting>;

export const MeetingSummary = z.object({
  id: z.string(),
  code: MeetingCode,
  title: z.string(),
  hostName: z.string(),
  status: z.enum(["open", "live", "ended"]),
  /** Names of people currently in the call (from the media server), for "Sara and 2 others are here". */
  present: z.array(z.string()),
  /** The viewer's role if they joined now. */
  viewerRole: ParticipantRole.nullable(),
  isHost: z.boolean(),
  settings: PublicMeetingSettings,
  kind: MeetingKind,
  schedule: MeetingSchedule.nullable(),
  /** A cancelled meeting cannot be joined. */
  cancelled: z.boolean(),
  /** Being recorded right now. */
  recording: z.boolean(),
});
export type MeetingSummary = z.infer<typeof MeetingSummary>;

export const JoinInput = z.object({
  displayName: DisplayName,
  passcode: z.string().max(64).optional(),
});
export type JoinInput = z.infer<typeof JoinInput>;

export const JoinResponse = z.object({
  status: z.literal("joined"),
  /** Short-lived LiveKit access token, minted by the API. */
  token: z.string(),
  /** Public LiveKit WebSocket URL the browser connects to. */
  serverUrl: z.string(),
  role: ParticipantRole,
  identity: z.string(),
  meeting: z.object({ id: z.string(), code: z.string(), title: z.string() }),
  /** The meeting's chat conversation (persists after the call). */
  conversationId: z.string(),
});
export type JoinResponse = z.infer<typeof JoinResponse>;

export const WaitingResponse = z.object({
  status: z.literal("waiting"),
  meeting: z.object({ id: z.string(), code: z.string(), title: z.string() }),
});
export type WaitingResponse = z.infer<typeof WaitingResponse>;

export type JoinResult = JoinResponse | WaitingResponse;

/** Participant metadata stored on the LiveKit participant (set by the server only). */
export const ParticipantMetadata = z.object({
  role: ParticipantRole,
  userId: z.string(),
  /** Host allowed this participant to speak while "allowUnmute" is off. */
  canSpeak: z.boolean().optional(),
  /** Set while they are in a breakout room or side huddle. */
  away: SideRoomRef.optional(),
});
export type ParticipantMetadata = z.infer<typeof ParticipantMetadata>;

export function parseParticipantMetadata(raw: string | undefined): ParticipantMetadata | null {
  if (!raw) {
    return null;
  }
  try {
    const parsed = ParticipantMetadata.safeParse(JSON.parse(raw));
    return parsed.success ? parsed.data : null;
  } catch {
    return null;
  }
}

/** LiveKit participant attribute holding the time a hand was raised (ms since epoch), set by the server. */
export const HAND_ATTRIBUTE = "lumio.hand";

export const WaitingParticipant = z.object({
  userId: z.string(),
  displayName: z.string(),
  isGuest: z.boolean(),
  since: z.number(),
});
export type WaitingParticipant = z.infer<typeof WaitingParticipant>;

export const HostAction = z.discriminatedUnion("action", [
  z.object({ action: z.literal("mute"), kind: z.enum(["audio", "video", "screen"]) }),
  z.object({ action: z.literal("remove") }),
  z.object({ action: z.literal("set-role"), role: z.enum(["cohost", "participant"]) }),
  z.object({ action: z.literal("allow-speak"), allowed: z.boolean() }),
  z.object({ action: z.literal("lower-hand") }),
]);
export type HostAction = z.infer<typeof HostAction>;

export const HandInput = z.object({ raised: z.boolean() });

/** "Sara, Bilal and 2 others are already here." */
export function describePresent(names: readonly string[]): string {
  const first = (name: string) => name.split(/\s+/)[0] ?? name;
  if (names.length === 0) {
    return "No one else is here yet.";
  }
  if (names.length === 1) {
    return `${first(names[0] ?? "")} is already here.`;
  }
  if (names.length === 2) {
    return `${first(names[0] ?? "")} and ${first(names[1] ?? "")} are already here.`;
  }
  const others = names.length - 2;
  return `${first(names[0] ?? "")}, ${first(names[1] ?? "")} and ${others} ${others === 1 ? "other" : "others"} are already here.`;
}
