import { z } from "zod";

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

export const ParticipantRole = z.enum(["host", "cohost", "participant", "guest"]);
export type ParticipantRole = z.infer<typeof ParticipantRole>;

export const MeetingSettings = z.object({
  /** Reserved for later phases; parsed with defaults so older rows stay valid. */
  waitingRoom: z.boolean().default(false),
  locked: z.boolean().default(false),
});
export type MeetingSettings = z.infer<typeof MeetingSettings>;

export const CreateMeetingInput = z.object({
  title: MeetingTitle.optional(),
});
export type CreateMeetingInput = z.infer<typeof CreateMeetingInput>;

export const MeetingSummary = z.object({
  id: z.string(),
  code: MeetingCode,
  title: z.string(),
  hostName: z.string(),
  status: z.enum(["open", "live", "ended"]),
  /** Names of people currently in the call (from the media server), for "Sara and 2 others are here". */
  present: z.array(z.string()),
  isHost: z.boolean(),
});
export type MeetingSummary = z.infer<typeof MeetingSummary>;

export const JoinInput = z.object({
  displayName: DisplayName,
});
export type JoinInput = z.infer<typeof JoinInput>;

export const JoinResponse = z.object({
  /** Short-lived LiveKit access token, minted by the API. */
  token: z.string(),
  /** Public LiveKit WebSocket URL the browser connects to. */
  serverUrl: z.string(),
  role: ParticipantRole,
  identity: z.string(),
  meeting: z.object({ id: z.string(), code: z.string(), title: z.string() }),
});
export type JoinResponse = z.infer<typeof JoinResponse>;

/** Participant metadata stored on the LiveKit participant (set by the server only). */
export const ParticipantMetadata = z.object({
  role: ParticipantRole,
  userId: z.string(),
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
