// All tables live in this file so drizzle-kit sees one schema. Columns are camelCase in TypeScript and
// snake_case in Postgres (casing: "snake_case").
import { sql } from "drizzle-orm";
import { bigint, boolean, customType, index, integer, jsonb, pgEnum, pgTable, primaryKey, text, timestamp, uniqueIndex, type AnyPgColumn } from "drizzle-orm/pg-core";

const bytes = customType<{ data: Uint8Array; driverData: Buffer }>({
  dataType: () => "bytea",
  toDriver: (value) => Buffer.from(value),
  fromDriver: (value) => new Uint8Array(value),
});

const createdAt = () => timestamp({ withTimezone: true }).notNull().defaultNow();
const updatedAt = () =>
  timestamp({ withTimezone: true })
    .notNull()
    .defaultNow()
    .$onUpdate(() => new Date());

// ---------------------------------------------------------------------------------------------
// Better Auth core tables (model names must stay user/session/account/verification).
// ---------------------------------------------------------------------------------------------

export const user = pgTable("user", {
  id: text().primaryKey(),
  name: text().notNull(),
  email: text().notNull().unique(),
  emailVerified: boolean().notNull().default(false),
  image: text(),
  /** Set by the anonymous plugin for guests who joined by link without an account. */
  isAnonymous: boolean().default(false),
  createdAt: createdAt(),
  updatedAt: updatedAt(),
});

export const session = pgTable(
  "session",
  {
    id: text().primaryKey(),
    expiresAt: timestamp({ withTimezone: true }).notNull(),
    token: text().notNull().unique(),
    ipAddress: text(),
    userAgent: text(),
    userId: text()
      .notNull()
      .references(() => user.id, { onDelete: "cascade" }),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (table) => [index("session_user_idx").on(table.userId)],
);

export const account = pgTable(
  "account",
  {
    id: text().primaryKey(),
    accountId: text().notNull(),
    providerId: text().notNull(),
    userId: text()
      .notNull()
      .references(() => user.id, { onDelete: "cascade" }),
    accessToken: text(),
    refreshToken: text(),
    idToken: text(),
    accessTokenExpiresAt: timestamp({ withTimezone: true }),
    refreshTokenExpiresAt: timestamp({ withTimezone: true }),
    scope: text(),
    password: text(),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (table) => [index("account_user_idx").on(table.userId)],
);

export const verification = pgTable(
  "verification",
  {
    id: text().primaryKey(),
    identifier: text().notNull(),
    value: text().notNull(),
    expiresAt: timestamp({ withTimezone: true }).notNull(),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (table) => [index("verification_identifier_idx").on(table.identifier)],
);

// ---------------------------------------------------------------------------------------------
// Meetings
// ---------------------------------------------------------------------------------------------

export const meetingKind = pgEnum("meeting_kind", ["instant", "scheduled", "personal"]);
export const meetingStatus = pgEnum("meeting_status", ["open", "live", "ended"]);
export const recurrence = pgEnum("recurrence", ["none", "daily", "weekdays", "weekly", "biweekly", "monthly"]);
export const participantRole = pgEnum("participant_role", ["host", "cohost", "participant", "guest"]);

export const meeting = pgTable(
  "meeting",
  {
    id: text().primaryKey(),
    /** Human-friendly code used in invite links, e.g. "kqd-mvwx-pta". */
    code: text().notNull(),
    title: text().notNull(),
    hostId: text()
      .notNull()
      .references(() => user.id, { onDelete: "cascade" }),
    kind: meetingKind().notNull().default("instant"),
    status: meetingStatus().notNull().default("open"),
    /** Validated with MeetingSettings from @lumio/shared. */
    settings: jsonb().notNull().default(sql`'{}'::jsonb`),
    createdAt: createdAt(),
    startedAt: timestamp({ withTimezone: true }),
    endedAt: timestamp({ withTimezone: true }),
    /** Set for scheduled meetings: the first occurrence. Repeats keep its wall-clock time in `timeZone`. */
    scheduledStart: timestamp({ withTimezone: true }),
    durationMinutes: integer(),
    recurrence: recurrence(),
    timeZone: text(),
    cancelledAt: timestamp({ withTimezone: true }),
  },
  (table) => [
    // A personal room keeps one code across many meetings, only one of which is not over.
    uniqueIndex("meeting_code_idx").on(table.code).where(sql`${table.kind} <> 'personal'`),
    uniqueIndex("meeting_personal_code_idx").on(table.code).where(sql`${table.kind} = 'personal' and ${table.status} <> 'ended'`),
    index("meeting_code_lookup_idx").on(table.code, table.createdAt),
    index("meeting_host_idx").on(table.hostId),
  ],
);

/** Each account's permanent room. Every use of it is its own meeting row, so chat and history never mix. */
export const personalRoom = pgTable(
  "personal_room",
  {
    userId: text()
      .primaryKey()
      .references(() => user.id, { onDelete: "cascade" }),
    code: text().notNull(),
    /** MeetingSettings carried into the next use of the room. */
    settings: jsonb().notNull().default(sql`'{}'::jsonb`),
    createdAt: createdAt(),
  },
  (table) => [uniqueIndex("personal_room_code_idx").on(table.code)],
);

/** One row per join session, used for history, roles and "who is here". */
export const meetingParticipant = pgTable(
  "meeting_participant",
  {
    id: text().primaryKey(),
    meetingId: text()
      .notNull()
      .references(() => meeting.id, { onDelete: "cascade" }),
    userId: text()
      .notNull()
      .references(() => user.id, { onDelete: "cascade" }),
    displayName: text().notNull(),
    role: participantRole().notNull(),
    joinedAt: createdAt(),
    leftAt: timestamp({ withTimezone: true }),
  },
  (table) => [
    index("participant_meeting_idx").on(table.meetingId),
    index("participant_user_idx").on(table.userId),
  ],
);

/** People the host promoted to co-host; kept so the role survives a rejoin. */
export const meetingCohost = pgTable(
  "meeting_cohost",
  {
    meetingId: text()
      .notNull()
      .references(() => meeting.id, { onDelete: "cascade" }),
    userId: text()
      .notNull()
      .references(() => user.id, { onDelete: "cascade" }),
    createdAt: createdAt(),
  },
  (table) => [uniqueIndex("cohost_meeting_user_idx").on(table.meetingId, table.userId)],
);

// ---------------------------------------------------------------------------------------------
// Chat: meeting chat, direct messages and channels
// ---------------------------------------------------------------------------------------------

export const conversationKind = pgEnum("conversation_kind", ["meeting", "dm", "channel"]);
export const messageKind = pgEnum("message_kind", ["text", "call"]);

export const conversation = pgTable(
  "conversation",
  {
    id: text().primaryKey(),
    kind: conversationKind().notNull(),
    /** Set for meeting chat: one conversation per meeting. */
    meetingId: text().references(() => meeting.id, { onDelete: "cascade" }),
    /** Set for DMs: the two user ids, sorted and joined with ":", so a pair has one conversation. */
    dmKey: text(),
    /** Channel name ("launch-plan"). */
    name: text(),
    topic: text(),
    isPrivate: boolean().notNull().default(false),
    createdBy: text().references(() => user.id, { onDelete: "set null" }),
    createdAt: createdAt(),
    lastMessageAt: timestamp({ withTimezone: true }),
    /** An archived channel stays readable, takes no new messages and is left out of the channel browser. */
    archivedAt: timestamp({ withTimezone: true }),
  },
  (table) => [
    uniqueIndex("conversation_meeting_idx").on(table.meetingId),
    uniqueIndex("conversation_dm_idx").on(table.dmKey),
    uniqueIndex("conversation_channel_name_idx").on(table.name),
  ],
);

export const conversationMember = pgTable(
  "conversation_member",
  {
    conversationId: text()
      .notNull()
      .references(() => conversation.id, { onDelete: "cascade" }),
    userId: text()
      .notNull()
      .references(() => user.id, { onDelete: "cascade" }),
    joinedAt: createdAt(),
    /** Messages after this are unread. */
    lastReadAt: timestamp({ withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    primaryKey({ columns: [table.conversationId, table.userId] }),
    index("conversation_member_user_idx").on(table.userId),
  ],
);

export const message = pgTable(
  "message",
  {
    id: text().primaryKey(),
    conversationId: text()
      .notNull()
      .references(() => conversation.id, { onDelete: "cascade" }),
    /** Null once the author's account is gone; `authorName` keeps what others saw. */
    authorId: text().references(() => user.id, { onDelete: "set null" }),
    authorName: text().notNull(),
    authorIsGuest: boolean().notNull().default(false),
    kind: messageKind().notNull().default("text"),
    /** Markdown; mentions are `<@userId>`. Empty once deleted. */
    body: text().notNull().default(""),
    /** Thread replies point at the top-level message. */
    parentId: text().references((): AnyPgColumn => message.id, { onDelete: "cascade" }),
    replyCount: integer().notNull().default(0),
    lastReplyAt: timestamp({ withTimezone: true }),
    callId: text(),
    clientId: text(),
    createdAt: createdAt(),
    editedAt: timestamp({ withTimezone: true }),
    deletedAt: timestamp({ withTimezone: true }),
  },
  (table) => [
    index("message_conversation_idx").on(table.conversationId, table.createdAt),
    index("message_parent_idx").on(table.parentId, table.createdAt),
    index("message_search_idx").using("gin", sql`to_tsvector('simple', ${table.body})`),
    /** A retried send (same author and client id) returns the first message instead of posting twice. */
    uniqueIndex("message_client_idx")
      .on(table.authorId, table.clientId)
      .where(sql`${table.clientId} is not null`),
  ],
);

export const messageReaction = pgTable(
  "message_reaction",
  {
    messageId: text()
      .notNull()
      .references(() => message.id, { onDelete: "cascade" }),
    userId: text()
      .notNull()
      .references(() => user.id, { onDelete: "cascade" }),
    emoji: text().notNull(),
    createdAt: createdAt(),
  },
  (table) => [primaryKey({ columns: [table.messageId, table.userId, table.emoji] })],
);

export const messageMention = pgTable(
  "message_mention",
  {
    messageId: text()
      .notNull()
      .references(() => message.id, { onDelete: "cascade" }),
    userId: text()
      .notNull()
      .references(() => user.id, { onDelete: "cascade" }),
  },
  (table) => [primaryKey({ columns: [table.messageId, table.userId] }), index("message_mention_user_idx").on(table.userId)],
);

/** Files shared in chat. Stored in S3; `messageId` is set once the message is sent. */
export const chatFile = pgTable(
  "chat_file",
  {
    id: text().primaryKey(),
    conversationId: text()
      .notNull()
      .references(() => conversation.id, { onDelete: "cascade" }),
    uploaderId: text().references(() => user.id, { onDelete: "set null" }),
    messageId: text().references(() => message.id, { onDelete: "cascade" }),
    name: text().notNull(),
    contentType: text().notNull(),
    size: integer().notNull(),
    storageKey: text().notNull(),
    createdAt: createdAt(),
  },
  (table) => [index("chat_file_message_idx").on(table.messageId), index("chat_file_conversation_idx").on(table.conversationId)],
);

// ---------------------------------------------------------------------------------------------
// Workspace: contacts, status, calls, notifications
// ---------------------------------------------------------------------------------------------

export const contact = pgTable(
  "contact",
  {
    ownerId: text()
      .notNull()
      .references(() => user.id, { onDelete: "cascade" }),
    contactId: text()
      .notNull()
      .references(() => user.id, { onDelete: "cascade" }),
    createdAt: createdAt(),
  },
  (table) => [primaryKey({ columns: [table.ownerId, table.contactId] }), index("contact_contact_idx").on(table.contactId)],
);

export const userStatusKind = pgEnum("user_status_kind", ["auto", "busy", "dnd"]);

export const userStatus = pgTable("user_status", {
  userId: text()
    .primaryKey()
    .references(() => user.id, { onDelete: "cascade" }),
  status: userStatusKind().notNull().default("auto"),
  text: text(),
  updatedAt: updatedAt(),
});

export const callStatus = pgEnum("call_status", ["ringing", "active", "ended", "missed", "cancelled"]);
export const inviteeState = pgEnum("invitee_state", ["ringing", "accepted", "declined", "missed"]);

export const call = pgTable(
  "call",
  {
    id: text().primaryKey(),
    conversationId: text()
      .notNull()
      .references(() => conversation.id, { onDelete: "cascade" }),
    meetingId: text()
      .notNull()
      .references(() => meeting.id, { onDelete: "cascade" }),
    callerId: text()
      .notNull()
      .references(() => user.id, { onDelete: "cascade" }),
    status: callStatus().notNull().default("ringing"),
    /** The call message posted in the conversation. */
    messageId: text(),
    createdAt: createdAt(),
    answeredAt: timestamp({ withTimezone: true }),
    endedAt: timestamp({ withTimezone: true }),
  },
  (table) => [
    index("call_conversation_idx").on(table.conversationId),
    uniqueIndex("call_meeting_idx").on(table.meetingId),
    index("call_status_idx").on(table.status),
  ],
);

export const callInvitee = pgTable(
  "call_invitee",
  {
    callId: text()
      .notNull()
      .references(() => call.id, { onDelete: "cascade" }),
    userId: text()
      .notNull()
      .references(() => user.id, { onDelete: "cascade" }),
    state: inviteeState().notNull().default("ringing"),
    ringsUntil: timestamp({ withTimezone: true }).notNull(),
    respondedAt: timestamp({ withTimezone: true }),
  },
  (table) => [
    primaryKey({ columns: [table.callId, table.userId] }),
    index("call_invitee_user_idx").on(table.userId, table.state),
    index("call_invitee_ringing_idx").on(table.state, table.ringsUntil),
  ],
);

export const notificationKind = pgEnum("notification_kind", ["mention", "reply", "missed_call"]);

export const notification = pgTable(
  "notification",
  {
    id: text().primaryKey(),
    userId: text()
      .notNull()
      .references(() => user.id, { onDelete: "cascade" }),
    kind: notificationKind().notNull(),
    conversationId: text().references(() => conversation.id, { onDelete: "cascade" }),
    messageId: text().references(() => message.id, { onDelete: "cascade" }),
    threadId: text(),
    actorId: text().references(() => user.id, { onDelete: "set null" }),
    actorName: text().notNull(),
    preview: text().notNull().default(""),
    createdAt: createdAt(),
    readAt: timestamp({ withTimezone: true }),
  },
  (table) => [index("notification_user_idx").on(table.userId, table.createdAt)],
);
// ---------------------------------------------------------------------------------------------
// Sessions, recordings and transcripts
// ---------------------------------------------------------------------------------------------

/** One run of a meeting room, from the first connection to the last. A meeting page shows one session. */
export const meetingSession = pgTable(
  "meeting_session",
  {
    id: text().primaryKey(),
    meetingId: text()
      .notNull()
      .references(() => meeting.id, { onDelete: "cascade" }),
    /** LiveKit's id for this run of the room. */
    roomSid: text().notNull(),
    startedAt: createdAt(),
    endedAt: timestamp({ withTimezone: true }),
    /** The AI assistant was on at some point during this run. */
    assistant: boolean().notNull().default(false),
  },
  (table) => [uniqueIndex("session_room_sid_idx").on(table.roomSid), index("session_meeting_idx").on(table.meetingId, table.startedAt)],
);

/** Who actually connected during a session. This is what grants access to its recording and transcript. */
export const sessionAttendee = pgTable(
  "session_attendee",
  {
    sessionId: text()
      .notNull()
      .references(() => meetingSession.id, { onDelete: "cascade" }),
    userId: text()
      .notNull()
      .references(() => user.id, { onDelete: "cascade" }),
    displayName: text().notNull(),
    isGuest: boolean().notNull().default(false),
    joinedAt: createdAt(),
    leftAt: timestamp({ withTimezone: true }),
    /** A host removed them; they lose access to the meeting page. */
    removedAt: timestamp({ withTimezone: true }),
  },
  (table) => [primaryKey({ columns: [table.sessionId, table.userId] }), index("attendee_user_idx").on(table.userId)],
);

export const recordingStatus = pgEnum("recording_status", ["starting", "recording", "processing", "ready", "failed"]);

export const recording = pgTable(
  "recording",
  {
    id: text().primaryKey(),
    meetingId: text()
      .notNull()
      .references(() => meeting.id, { onDelete: "cascade" }),
    sessionId: text()
      .notNull()
      .references(() => meetingSession.id, { onDelete: "cascade" }),
    /** Null until the recorder accepts the job. */
    egressId: text(),
    status: recordingStatus().notNull().default("starting"),
    startedById: text().references(() => user.id, { onDelete: "set null" }),
    storageKey: text().notNull(),
    sizeBytes: bigint({ mode: "number" }),
    durationMs: integer(),
    /** When the first frame was written; transcript lines are placed relative to this. */
    startedAt: timestamp({ withTimezone: true }),
    createdAt: createdAt(),
    endedAt: timestamp({ withTimezone: true }),
  },
  (table) => [
    uniqueIndex("recording_egress_idx").on(table.egressId),
    /** At most one recording runs per meeting. */
    uniqueIndex("recording_active_idx")
      .on(table.meetingId)
      .where(sql`${table.status} in ('starting', 'recording')`),
    index("recording_session_idx").on(table.sessionId),
  ],
);

export const transcriptSegment = pgTable(
  "transcript_segment",
  {
    id: text().primaryKey(),
    sessionId: text()
      .notNull()
      .references(() => meetingSession.id, { onDelete: "cascade" }),
    userId: text().references(() => user.id, { onDelete: "set null" }),
    speakerName: text().notNull(),
    text: text().notNull(),
    startedAt: timestamp({ withTimezone: true }).notNull(),
    endedAt: timestamp({ withTimezone: true }).notNull(),
  },
  (table) => [index("transcript_session_idx").on(table.sessionId, table.startedAt)],
);

// ---------------------------------------------------------------------------------------------
// Collaboration and activities. All of it belongs to one run of a meeting.
// ---------------------------------------------------------------------------------------------

/** The shared notes and whiteboard of a session, as one Yjs document. */
export const sessionDocument = pgTable("session_document", {
  sessionId: text()
    .primaryKey()
    .references(() => meetingSession.id, { onDelete: "cascade" }),
  state: bytes().notNull(),
  updatedAt: updatedAt(),
});

export const poll = pgTable(
  "poll",
  {
    id: text().primaryKey(),
    sessionId: text()
      .notNull()
      .references(() => meetingSession.id, { onDelete: "cascade" }),
    question: text().notNull(),
    /** Array of { id, text }. */
    options: jsonb().$type<Array<{ id: string; text: string }>>().notNull(),
    multiple: boolean().notNull().default(false),
    createdById: text().references(() => user.id, { onDelete: "set null" }),
    createdByName: text().notNull(),
    createdAt: createdAt(),
    closedAt: timestamp({ withTimezone: true }),
  },
  (table) => [index("poll_session_idx").on(table.sessionId, table.createdAt)],
);

export const pollVote = pgTable(
  "poll_vote",
  {
    pollId: text()
      .notNull()
      .references(() => poll.id, { onDelete: "cascade" }),
    userId: text()
      .notNull()
      .references(() => user.id, { onDelete: "cascade" }),
    optionId: text().notNull(),
  },
  (table) => [primaryKey({ columns: [table.pollId, table.userId, table.optionId] })],
);

export const question = pgTable(
  "question",
  {
    id: text().primaryKey(),
    sessionId: text()
      .notNull()
      .references(() => meetingSession.id, { onDelete: "cascade" }),
    authorId: text().references(() => user.id, { onDelete: "set null" }),
    authorName: text().notNull(),
    text: text().notNull(),
    createdAt: createdAt(),
    answeredAt: timestamp({ withTimezone: true }),
  },
  (table) => [index("question_session_idx").on(table.sessionId, table.createdAt)],
);

export const questionVote = pgTable(
  "question_vote",
  {
    questionId: text()
      .notNull()
      .references(() => question.id, { onDelete: "cascade" }),
    userId: text()
      .notNull()
      .references(() => user.id, { onDelete: "cascade" }),
  },
  (table) => [primaryKey({ columns: [table.questionId, table.userId] })],
);

export const agendaItem = pgTable(
  "agenda_item",
  {
    id: text().primaryKey(),
    sessionId: text()
      .notNull()
      .references(() => meetingSession.id, { onDelete: "cascade" }),
    position: integer().notNull(),
    title: text().notNull(),
    minutes: integer().notNull(),
    spentSeconds: integer().notNull().default(0),
    /** Set while this is the current item. */
    runningSince: timestamp({ withTimezone: true }),
  },
  (table) => [index("agenda_session_idx").on(table.sessionId, table.position)],
);

// ---------------------------------------------------------------------------------------------
// What a meeting leaves behind, and each account's preferences
// ---------------------------------------------------------------------------------------------

export const outcomeKind = pgEnum("outcome_kind", ["decision", "task"]);

/** Decisions and tasks that a person wrote or confirmed. The assistant's proposals are never stored here. */
export const outcome = pgTable(
  "outcome",
  {
    id: text().primaryKey(),
    sessionId: text()
      .notNull()
      .references(() => meetingSession.id, { onDelete: "cascade" }),
    kind: outcomeKind().notNull(),
    text: text().notNull(),
    owner: text(),
    suggested: boolean().notNull().default(false),
    confirmedById: text().references(() => user.id, { onDelete: "set null" }),
    confirmedByName: text().notNull(),
    /** When in the meeting it came up. */
    occurredAt: timestamp({ withTimezone: true }).notNull(),
    createdAt: createdAt(),
  },
  (table) => [index("outcome_session_idx").on(table.sessionId, table.occurredAt)],
);

/** A bookmark of the half minute before someone pressed the key. */
export const moment = pgTable(
  "moment",
  {
    id: text().primaryKey(),
    sessionId: text()
      .notNull()
      .references(() => meetingSession.id, { onDelete: "cascade" }),
    userId: text().references(() => user.id, { onDelete: "set null" }),
    authorName: text().notNull(),
    startedAt: timestamp({ withTimezone: true }).notNull(),
    endedAt: timestamp({ withTimezone: true }).notNull(),
  },
  (table) => [index("moment_session_idx").on(table.sessionId, table.startedAt)],
);

export const summaryStatus = pgEnum("summary_status", ["writing", "ready", "failed"]);

export const sessionSummary = pgTable("session_summary", {
  sessionId: text()
    .primaryKey()
    .references(() => meetingSession.id, { onDelete: "cascade" }),
  status: summaryStatus().notNull().default("writing"),
  overview: text().notNull().default(""),
  points: jsonb().$type<Array<{ at: string; text: string }>>().notNull().default(sql`'[]'::jsonb`),
  updatedAt: updatedAt(),
});

export const userPreferences = pgTable("user_preferences", {
  userId: text()
    .primaryKey()
    .references(() => user.id, { onDelete: "cascade" }),
  /** Validated with Preferences from @lumio/shared. */
  data: jsonb().notNull(),
  updatedAt: updatedAt(),
});

// ---------------------------------------------------------------------------------------------
// Web Push: browsers to reach when no Lumio tab is open
// ---------------------------------------------------------------------------------------------

export const pushSubscription = pgTable(
  "push_subscription",
  {
    id: text().primaryKey(),
    userId: text()
      .notNull()
      .references(() => user.id, { onDelete: "cascade" }),
    /** The push service URL the browser handed out. One row per browser, whoever last signed in on it. */
    endpoint: text().notNull(),
    p256dh: text().notNull(),
    auth: text().notNull(),
    createdAt: createdAt(),
  },
  (table) => [uniqueIndex("push_endpoint_idx").on(table.endpoint), index("push_user_idx").on(table.userId)],
);
