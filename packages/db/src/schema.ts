// All tables live in this file so drizzle-kit sees one schema. Columns are camelCase in TypeScript and
// snake_case in Postgres (casing: "snake_case").
import { sql } from "drizzle-orm";
import { boolean, index, jsonb, pgEnum, pgTable, text, timestamp, uniqueIndex } from "drizzle-orm/pg-core";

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
  },
  (table) => [uniqueIndex("meeting_code_idx").on(table.code), index("meeting_host_idx").on(table.hostId)],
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
