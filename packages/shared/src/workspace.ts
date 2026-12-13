import { z } from "zod";
import { CallStatus } from "./chat";

/** Computed from open app connections: online, away (idle everywhere) or offline. */
export const PresenceState = z.enum(["online", "away", "offline"]);
export type PresenceState = z.infer<typeof PresenceState>;

/** Chosen by the person. "auto" follows presence; "dnd" silences calls and notifications. */
export const UserStatusKind = z.enum(["auto", "busy", "dnd"]);
export type UserStatusKind = z.infer<typeof UserStatusKind>;

export const Presence = z.object({
  userId: z.string(),
  state: PresenceState,
  status: UserStatusKind,
  statusText: z.string().nullable(),
  /** In a Lumio meeting right now. */
  inMeeting: z.boolean(),
});
export type Presence = z.infer<typeof Presence>;

export const UpdateStatusInput = z.object({
  status: UserStatusKind,
  text: z.string().trim().max(80, "Keep your status under 80 characters.").nullable().default(null),
});
export type UpdateStatusInput = z.input<typeof UpdateStatusInput>;

/** "Do not disturb", "In a meeting", "Away"… for a presence dot's label. */
export function describePresence(presence: Presence | undefined): string {
  if (!presence || presence.state === "offline") {
    return "Offline";
  }
  if (presence.status === "dnd") {
    return "Do not disturb";
  }
  if (presence.inMeeting) {
    return "In a meeting";
  }
  if (presence.status === "busy") {
    return "Busy";
  }
  return presence.state === "away" ? "Away" : "Online";
}

export const Contact = z.object({
  id: z.string(),
  name: z.string(),
  email: z.string(),
  presence: Presence,
});
export type Contact = z.infer<typeof Contact>;

export const AddContactInput = z.object({
  email: z.email("Enter an email address.").trim().toLowerCase(),
});

export const StartDmInput = z.union([z.object({ userId: z.string().max(64) }), z.object({ email: z.email().trim().toLowerCase() })]);
export type StartDmInput = z.infer<typeof StartDmInput>;

export const AddMembersInput = z.object({
  userIds: z.array(z.string().max(64)).max(100).default([]),
  emails: z.array(z.email().trim().toLowerCase()).max(20).default([]),
});
export type AddMembersInput = z.input<typeof AddMembersInput>;

// ----- Calls ------------------------------------------------------------------------------------------

export const InviteeState = z.enum(["ringing", "accepted", "declined", "missed"]);
export type InviteeState = z.infer<typeof InviteeState>;

export const StartCallInput = z.object({ conversationId: z.string().max(64) });

/** A call as the person being rung sees it. */
export const IncomingCall = z.object({
  id: z.string(),
  meetingCode: z.string(),
  conversationId: z.string(),
  conversationKind: z.enum(["dm", "channel"]),
  /** "Sara Ahmed" for a DM, "#launch-plan" for a channel. */
  title: z.string(),
  caller: z.object({ id: z.string(), name: z.string() }),
  startedAt: z.string(),
  /** When the ring stops and the call counts as missed. */
  ringsUntil: z.string(),
  /** Ring without sound (the person is busy). */
  silent: z.boolean(),
});
export type IncomingCall = z.infer<typeof IncomingCall>;

export const CallState = z.object({
  id: z.string(),
  meetingCode: z.string(),
  conversationId: z.string(),
  status: CallStatus,
  callerId: z.string(),
  invitees: z.array(z.object({ id: z.string(), name: z.string(), state: InviteeState })),
});
export type CallState = z.infer<typeof CallState>;

export const StartCallResponse = z.object({ call: CallState, joinExisting: z.boolean() });
export type StartCallResponse = z.infer<typeof StartCallResponse>;

// ----- Notifications ----------------------------------------------------------------------------------

export const NotificationKind = z.enum(["mention", "reply", "missed_call"]);
export type NotificationKind = z.infer<typeof NotificationKind>;

export const AppNotification = z.object({
  id: z.string(),
  kind: NotificationKind,
  conversationId: z.string().nullable(),
  messageId: z.string().nullable(),
  /** The thread a reply or mention belongs to, so the link can open it. */
  threadId: z.string().nullable(),
  actor: z.object({ id: z.string().nullable(), name: z.string() }),
  /** Conversation title, e.g. "#launch-plan". */
  context: z.string(),
  /** Short plain-text preview; empty for missed calls. */
  preview: z.string(),
  createdAt: z.string(),
  readAt: z.string().nullable(),
});
export type AppNotification = z.infer<typeof AppNotification>;

export const NotificationList = z.object({
  notifications: z.array(AppNotification),
  unread: z.number().int(),
});
export type NotificationList = z.infer<typeof NotificationList>;

export const MeetingHistoryEntry = z.object({
  meetingId: z.string(),
  code: z.string(),
  title: z.string(),
  conversationId: z.string().nullable(),
  joinedAt: z.string(),
  leftAt: z.string().nullable(),
  status: z.string(),
  /** The latest run of this meeting that the viewer attended, which has a meeting page. */
  sessionId: z.string().nullable(),
  hasRecording: z.boolean(),
  hasTranscript: z.boolean(),
});
export type MeetingHistoryEntry = z.infer<typeof MeetingHistoryEntry>;
