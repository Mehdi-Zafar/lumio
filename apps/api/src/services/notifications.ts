import { randomUUID } from "node:crypto";
import { conversation, meeting, notification, type Database } from "@lumio/db";
import { topics, type AppNotification, type NotificationKind, type NotificationList } from "@lumio/shared";
import { and, desc, eq, inArray, isNull, sql } from "drizzle-orm";
import type { RealtimeHub } from "../realtime/hub";
import type { Push } from "./push";

const PREVIEW_LENGTH = 140;

type NotificationRow = typeof notification.$inferSelect;

/** Turns a markdown body into a short plain-text preview ("@Sara can you check the `build`?"). */
export function previewOf(body: string, names: Map<string, string>): string {
  const withNames = body.replace(/<@([A-Za-z0-9_-]{1,64})>/g, (_match, id: string) => `@${names.get(id) ?? "someone"}`);
  const plain = withNames
    .replace(/```[\s\S]*?```/g, "[code]")
    .replace(/[*_~`>#]/g, "")
    .replace(/\[([^\]]*)\]\([^)]*\)/g, "$1")
    .replace(/\s+/g, " ")
    .trim();
  return plain.length > PREVIEW_LENGTH ? `${plain.slice(0, PREVIEW_LENGTH - 1)}…` : plain;
}

/** A push message is dropped if the browser is not reachable within a day. */
const PUSH_TTL_SECONDS = 24 * 60 * 60;

const headlines: Record<NotificationKind, (actor: string, context: string) => string> = {
  mention: (actor, context) => `${actor} mentioned you in ${context}`,
  reply: (actor, context) => `${actor} replied to your message in ${context}`,
  missed_call: (actor) => `Missed call from ${actor}`,
};

export function createNotifications(db: Database, hub: RealtimeHub, push: Push) {
  async function contextTitles(conversationIds: string[]): Promise<Map<string, string>> {
    if (conversationIds.length === 0) {
      return new Map();
    }
    const rows = await db
      .select({ id: conversation.id, kind: conversation.kind, name: conversation.name, meetingTitle: meeting.title })
      .from(conversation)
      .leftJoin(meeting, eq(meeting.id, conversation.meetingId))
      .where(inArray(conversation.id, conversationIds));
    return new Map(
      rows.map((row) => [
        row.id,
        row.kind === "channel" ? `#${row.name ?? "channel"}` : row.kind === "meeting" ? (row.meetingTitle ?? "Meeting chat") : "Direct message",
      ]),
    );
  }

  function toNotification(row: NotificationRow, titles: Map<string, string>): AppNotification {
    return {
      id: row.id,
      kind: row.kind,
      conversationId: row.conversationId,
      messageId: row.messageId,
      threadId: row.threadId,
      actor: { id: row.actorId, name: row.actorName },
      context: row.conversationId ? (titles.get(row.conversationId) ?? "") : "",
      preview: row.preview,
      createdAt: row.createdAt.toISOString(),
      readAt: row.readAt?.toISOString() ?? null,
    };
  }

  async function create(input: {
    userIds: string[];
    kind: NotificationKind;
    conversationId: string;
    messageId: string | null;
    threadId: string | null;
    actor: { id: string; name: string };
    preview: string;
  }): Promise<void> {
    const recipients = [...new Set(input.userIds)].filter((id) => id !== input.actor.id);
    if (recipients.length === 0) {
      return;
    }
    const rows = await db
      .insert(notification)
      .values(
        recipients.map((userId) => ({
          id: randomUUID(),
          userId,
          kind: input.kind,
          conversationId: input.conversationId,
          messageId: input.messageId,
          threadId: input.threadId,
          actorId: input.actor.id,
          actorName: input.actor.name,
          preview: input.preview,
        })),
      )
      .returning();
    const titles = await contextTitles([input.conversationId]);
    await Promise.all(
      rows.map((row) =>
        hub.publish(topics.user(row.userId), { type: "notification.created", notification: toNotification(row, titles) }),
      ),
    );
    const thread = input.threadId ? `?thread=${input.threadId}` : input.messageId && input.kind !== "missed_call" ? `?m=${input.messageId}` : "";
    // Not awaited: a slow push service must not slow down the message that caused this.
    void push.send(
      recipients,
      {
        title: headlines[input.kind](input.actor.name, titles.get(input.conversationId) ?? ""),
        body: input.preview,
        url: `/chat/${input.conversationId}${thread}`,
        tag: `${input.kind}-${input.conversationId}`,
      },
      PUSH_TTL_SECONDS,
    );
  }

  async function list(userId: string): Promise<NotificationList> {
    const rows = await db
      .select()
      .from(notification)
      .where(eq(notification.userId, userId))
      .orderBy(desc(notification.createdAt))
      .limit(50);
    const unreadRows = await db
      .select({ count: sql<number>`count(*)::int` })
      .from(notification)
      .where(and(eq(notification.userId, userId), isNull(notification.readAt)));
    const titles = await contextTitles([...new Set(rows.flatMap((row) => (row.conversationId ? [row.conversationId] : [])))]);
    return { notifications: rows.map((row) => toNotification(row, titles)), unread: unreadRows[0]?.count ?? 0 };
  }

  async function markRead(userId: string, ids: string[] | undefined): Promise<void> {
    const conditions = [eq(notification.userId, userId), isNull(notification.readAt)];
    if (ids) {
      conditions.push(inArray(notification.id, ids));
    }
    await db.update(notification).set({ readAt: new Date() }).where(and(...conditions));
    await hub.publish(topics.user(userId), { type: "notification.read" });
  }

  return { create, list, markRead };
}

export type Notifications = ReturnType<typeof createNotifications>;
