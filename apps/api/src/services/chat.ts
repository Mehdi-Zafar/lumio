import { randomUUID } from "node:crypto";
import { Transform, type Readable } from "node:stream";
import { pipeline } from "node:stream/promises";
import {
  call,
  chatFile,
  conversation,
  conversationMember,
  meeting,
  message,
  messageMention,
  messageReaction,
  user,
  type Database,
} from "@lumio/db";
import {
  AppError,
  FILE_MAX_BYTES,
  isHostRole,
  mentionedIds,
  MeetingSettings,
  searchTerms,
  topics,
  type Attachment,
  type CallSummary,
  type ConversationDetail,
  type ConversationMember,
  type ConversationSummary,
  type CreateChannelInput,
  type Message,
  type MessagePage,
  type SearchResult,
  type SendMessageInput,
  type UpdateChannelInput,
} from "@lumio/shared";
import { and, asc, desc, eq, gt, gte, inArray, isNull, lt, ne, or, sql } from "drizzle-orm";
import type { z } from "zod";
import type { SessionUser } from "../http";
import type { RealtimeHub } from "../realtime/hub";
import { findMeetingById, roleFor } from "./meetings";
import { previewOf, type Notifications } from "./notifications";
import type { Storage } from "./storage";

export type ConversationRow = typeof conversation.$inferSelect;
type MessageRow = typeof message.$inferSelect;

/** Image types shown inline. SVG is excluded on purpose (it can carry script). */
const INLINE_IMAGE_TYPES = new Set(["image/png", "image/jpeg", "image/gif", "image/webp"]);
const ORPHAN_FILE_HOURS = 24;

const notMember = () => new AppError("not_found", "That conversation does not exist, or you are not in it.");

function iso(value: Date | string | null | undefined): string | null {
  if (!value) {
    return null;
  }
  return value instanceof Date ? value.toISOString() : new Date(value).toISOString();
}

function attachmentOf(row: typeof chatFile.$inferSelect): Attachment {
  return { id: row.id, name: row.name, size: row.size, contentType: row.contentType, isImage: INLINE_IMAGE_TYPES.has(row.contentType) };
}

/** Counts bytes passing through and errors once more than `limit` have passed. */
function byteCounter(limit: number): Transform & { bytes: () => number } {
  let seen = 0;
  const stream = new Transform({
    transform(chunk: Buffer, _encoding, done) {
      seen += chunk.length;
      if (seen > limit) {
        done(new AppError("bad_request", "That file is larger than 25 MB."));
        return;
      }
      done(null, chunk);
    },
  });
  return Object.assign(stream, { bytes: () => seen });
}

type SummaryRow = {
  id: string;
  kind: ConversationSummary["kind"];
  name: string | null;
  topic: string | null;
  is_private: boolean;
  created_at: Date;
  last_message_at: Date | null;
  meeting_id: string | null;
  meeting_title: string | null;
  meeting_code: string | null;
  meeting_started_at: Date | null;
  meeting_ended_at: Date | null;
  meeting_status: string | null;
  meeting_settings: unknown;
  meeting_host_id: string | null;
  is_cohost: boolean;
  archived_at: Date | string | null;
  can_manage: boolean;
  member_count: number;
  unread: number;
  mentions: number;
  peer_id: string | null;
  peer_name: string | null;
};

const ARCHIVED = "This channel is archived.";

export function createChat(db: Database, hub: RealtimeHub, storage: Storage, notifications: Notifications) {
  // ----- Access ---------------------------------------------------------------------------------------

  async function requireMember(conversationId: string, viewer: SessionUser): Promise<ConversationRow> {
    const rows = await db
      .select({ conversation })
      .from(conversationMember)
      .innerJoin(conversation, eq(conversation.id, conversationMember.conversationId))
      .where(and(eq(conversationMember.conversationId, conversationId), eq(conversationMember.userId, viewer.id)))
      .limit(1);
    const row = rows[0]?.conversation;
    if (!row) {
      throw notMember();
    }
    return row;
  }

  async function postPermission(row: ConversationRow, viewer: SessionUser): Promise<{ canPost: boolean; reason: string | null }> {
    if (row.archivedAt) {
      return { canPost: false, reason: ARCHIVED };
    }
    if (row.kind !== "meeting" || !row.meetingId) {
      return { canPost: true, reason: null };
    }
    const meetingRow = await findMeetingById(db, row.meetingId);
    if (!meetingRow) {
      return { canPost: false, reason: "This meeting no longer exists." };
    }
    if (MeetingSettings.parse(meetingRow.settings ?? {}).allowChat) {
      return { canPost: true, reason: null };
    }
    const role = await roleFor(db, meetingRow, viewer);
    return isHostRole(role)
      ? { canPost: true, reason: null }
      : { canPost: false, reason: "The host has limited chat to hosts and co-hosts." };
  }

  async function requirePoster(conversationId: string, viewer: SessionUser): Promise<ConversationRow> {
    const row = await requireMember(conversationId, viewer);
    const permission = await postPermission(row, viewer);
    if (!permission.canPost) {
      throw new AppError("forbidden", permission.reason ?? "You cannot post here.");
    }
    return row;
  }

  async function addMembers(conversationId: string, userIds: string[]): Promise<string[]> {
    if (userIds.length === 0) {
      return [];
    }
    // Messages are stamped with this process's clock, so the read marker must be too: the database's own `now()`
    // can run ahead (170 ms here), and a first message sent soon after joining would then count as already read.
    const joinedAt = new Date();
    const inserted = await db
      .insert(conversationMember)
      .values(userIds.map((userId) => ({ conversationId, userId, lastReadAt: joinedAt })))
      .onConflictDoNothing()
      .returning({ userId: conversationMember.userId });
    return inserted.map((row) => row.userId);
  }

  async function announceAdded(conversationId: string, userIds: string[]): Promise<void> {
    await Promise.all(userIds.map((userId) => hub.publish(topics.user(userId), { type: "conversation.added", conversationId })));
  }

  // ----- Conversations --------------------------------------------------------------------------------

  async function summaryRows(viewer: SessionUser, conversationId?: string): Promise<SummaryRow[]> {
    const filter = conversationId ? sql`and c.id = ${conversationId}` : sql``;
    const rows = await db.execute(sql`
      select c.id, c.kind, c.name, c.topic, c.is_private, c.created_at, c.last_message_at, c.meeting_id,
        c.archived_at,
        -- A channel is run by whoever made it, or by its longest-standing member once they have left.
        (c.kind = 'channel' and ${viewer.id} = coalesce(
          (select cm.user_id from conversation_member cm where cm.conversation_id = c.id and cm.user_id = c.created_by),
          (select cm.user_id from conversation_member cm where cm.conversation_id = c.id order by cm.joined_at, cm.user_id limit 1)
        )) as can_manage,
        mt.title as meeting_title, mt.code as meeting_code, mt.started_at as meeting_started_at,
        mt.ended_at as meeting_ended_at, mt.status as meeting_status, mt.settings as meeting_settings,
        mt.host_id as meeting_host_id,
        exists(select 1 from meeting_cohost co where co.meeting_id = c.meeting_id and co.user_id = ${viewer.id}) as is_cohost,
        (select count(*)::int from conversation_member cm where cm.conversation_id = c.id) as member_count,
        (select count(*)::int from (
          select 1 from message x
          where x.conversation_id = c.id and x.parent_id is null and x.deleted_at is null
            and x.created_at > m.last_read_at and x.author_id is distinct from ${viewer.id}
          limit 100) unread_rows) as unread,
        (select count(*)::int from message_mention mm join message x on x.id = mm.message_id
          where mm.user_id = ${viewer.id} and x.conversation_id = c.id and x.deleted_at is null
            and x.created_at > m.last_read_at) as mentions,
        peer.id as peer_id, peer.name as peer_name
      from conversation_member m
      join conversation c on c.id = m.conversation_id
      left join meeting mt on mt.id = c.meeting_id
      left join lateral (
        select u.id, u.name from conversation_member pm join "user" u on u.id = pm.user_id
        where c.kind = 'dm' and pm.conversation_id = c.id and pm.user_id <> ${viewer.id} limit 1
      ) peer on true
      where m.user_id = ${viewer.id} ${filter}
      order by coalesce(c.last_message_at, c.created_at) desc
      limit 300
    `);
    return rows as unknown as SummaryRow[];
  }

  function toSummary(row: SummaryRow, viewer: SessionUser): ConversationSummary {
    let canPost = true;
    let reason: string | null = null;
    if (row.archived_at) {
      canPost = false;
      reason = ARCHIVED;
    }
    if (row.kind === "meeting") {
      const allowChat = MeetingSettings.parse(row.meeting_settings ?? {}).allowChat;
      const host = row.meeting_host_id === viewer.id || row.is_cohost;
      if (!allowChat && !host) {
        canPost = false;
        reason = "The host has limited chat to hosts and co-hosts.";
      }
    }
    const title =
      row.kind === "channel"
        ? (row.name ?? "channel")
        : row.kind === "dm"
          ? (row.peer_name ?? "Former member")
          : (row.meeting_title ?? "Meeting chat");
    return {
      id: row.id,
      kind: row.kind,
      title,
      topic: row.topic,
      isPrivate: row.is_private,
      peer: row.peer_id ? { id: row.peer_id, name: row.peer_name ?? "" } : null,
      meeting: row.meeting_code
        ? {
            code: row.meeting_code,
            startedAt: iso(row.meeting_started_at),
            endedAt: iso(row.meeting_ended_at),
            status: row.meeting_status ?? "open",
          }
        : null,
      memberCount: row.member_count,
      unread: row.unread,
      mentions: row.mentions,
      lastMessageAt: iso(row.last_message_at),
      createdAt: iso(row.created_at) ?? new Date().toISOString(),
      canPost,
      postBlockedReason: reason,
      archived: row.archived_at !== null,
      canManage: row.can_manage,
    };
  }

  async function listConversations(viewer: SessionUser): Promise<ConversationSummary[]> {
    const rows = await summaryRows(viewer);
    return rows.map((row) => toSummary(row, viewer));
  }

  async function summaryOf(conversationId: string, viewer: SessionUser): Promise<ConversationSummary> {
    const row = (await summaryRows(viewer, conversationId))[0];
    if (!row) {
      throw notMember();
    }
    return toSummary(row, viewer);
  }

  async function membersOf(conversationId: string): Promise<ConversationMember[]> {
    const rows = await db
      .select({ id: user.id, name: user.name, isAnonymous: user.isAnonymous })
      .from(conversationMember)
      .innerJoin(user, eq(user.id, conversationMember.userId))
      .where(eq(conversationMember.conversationId, conversationId))
      .orderBy(asc(user.name))
      .limit(500);
    return rows.map((row) => ({ id: row.id, name: row.name, isGuest: Boolean(row.isAnonymous) }));
  }

  async function activeCallOf(conversationId: string): Promise<CallSummary | null> {
    const rows = await db
      .select({ call, code: meeting.code })
      .from(call)
      .innerJoin(meeting, eq(meeting.id, call.meetingId))
      .where(and(eq(call.conversationId, conversationId), inArray(call.status, ["ringing", "active"])))
      .orderBy(desc(call.createdAt))
      .limit(1);
    const row = rows[0];
    return row ? callSummaryOf(row.call, row.code) : null;
  }

  async function detail(conversationId: string, viewer: SessionUser): Promise<ConversationDetail> {
    const [summary, members, activeCall] = await Promise.all([
      summaryOf(conversationId, viewer),
      membersOf(conversationId),
      activeCallOf(conversationId),
    ]);
    return { conversation: summary, members, activeCall };
  }

  async function markRead(conversationId: string, viewer: SessionUser): Promise<void> {
    await requireMember(conversationId, viewer);
    await db
      .update(conversationMember)
      .set({ lastReadAt: new Date() })
      .where(and(eq(conversationMember.conversationId, conversationId), eq(conversationMember.userId, viewer.id)));
    await hub.publish(topics.user(viewer.id), { type: "conversation.read", conversationId });
  }

  // ----- Meeting chat ---------------------------------------------------------------------------------

  /** The meeting's conversation, created on first use; the joining user becomes a member. */
  async function joinMeetingChat(meetingId: string, userId: string): Promise<string> {
    await db.insert(conversation).values({ id: randomUUID(), kind: "meeting", meetingId }).onConflictDoNothing();
    const rows = await db.select({ id: conversation.id }).from(conversation).where(eq(conversation.meetingId, meetingId)).limit(1);
    const id = rows[0]?.id;
    if (!id) {
      throw new AppError("internal", "Could not open the meeting chat.");
    }
    await addMembers(id, [userId]);
    return id;
  }

  async function meetingConversationId(meetingId: string): Promise<string | null> {
    const rows = await db.select({ id: conversation.id }).from(conversation).where(eq(conversation.meetingId, meetingId)).limit(1);
    return rows[0]?.id ?? null;
  }

  /** Someone removed from a meeting loses its chat too, including any live subscription. */
  async function removeFromMeetingChat(meetingId: string, userId: string): Promise<void> {
    const id = await meetingConversationId(meetingId);
    if (!id) {
      return;
    }
    await db.delete(conversationMember).where(and(eq(conversationMember.conversationId, id), eq(conversationMember.userId, userId)));
    await hub.revoke(userId, topics.conversation(id));
    await hub.publish(topics.user(userId), { type: "conversation.removed", conversationId: id });
  }

  async function meetingSettingsChanged(meetingId: string): Promise<void> {
    const id = await meetingConversationId(meetingId);
    if (id) {
      await hub.publish(topics.conversation(id), { type: "conversation.updated", conversationId: id });
    }
  }

  // ----- DMs and channels -----------------------------------------------------------------------------

  async function findAccount(where: { id: string } | { email: string }) {
    const condition = "id" in where ? eq(user.id, where.id) : eq(user.email, where.email);
    const rows = await db.select({ id: user.id, name: user.name, isAnonymous: user.isAnonymous }).from(user).where(condition).limit(1);
    const row = rows[0];
    return row && !row.isAnonymous ? row : null;
  }

  async function openDm(viewer: SessionUser, target: { id: string } | { email: string }): Promise<string> {
    const other = await findAccount(target);
    if (!other) {
      throw new AppError("not_found", "No Lumio account uses that address.");
    }
    if (other.id === viewer.id) {
      throw new AppError("bad_request", "Pick someone other than yourself.");
    }
    const dmKey = [viewer.id, other.id].sort().join(":");
    const created = await db
      .insert(conversation)
      .values({ id: randomUUID(), kind: "dm", dmKey, createdBy: viewer.id })
      .onConflictDoNothing()
      .returning({ id: conversation.id });
    const rows = await db.select({ id: conversation.id }).from(conversation).where(eq(conversation.dmKey, dmKey)).limit(1);
    const id = rows[0]?.id;
    if (!id) {
      throw new AppError("internal", "Could not open that conversation.");
    }
    const added = await addMembers(id, [viewer.id, other.id]);
    if (created.length > 0 || added.length > 0) {
      await announceAdded(id, added);
    }
    return id;
  }

  async function resolveAccounts(userIds: string[], emails: string[]): Promise<string[]> {
    const conditions = [];
    if (userIds.length > 0) {
      conditions.push(inArray(user.id, userIds));
    }
    if (emails.length > 0) {
      conditions.push(inArray(user.email, emails));
    }
    if (conditions.length === 0) {
      return [];
    }
    const rows = await db
      .select({ id: user.id, email: user.email, isAnonymous: user.isAnonymous })
      .from(user)
      .where(or(...conditions));
    const accounts = rows.filter((row) => !row.isAnonymous);
    const missing = emails.filter((email) => !accounts.some((row) => row.email === email));
    if (missing.length > 0) {
      throw new AppError("not_found", `No Lumio account uses ${missing.join(", ")}.`);
    }
    return accounts.map((row) => row.id);
  }

  async function createChannel(viewer: SessionUser, input: z.output<typeof CreateChannelInput>): Promise<string> {
    const id = randomUUID();
    const inserted = await db
      .insert(conversation)
      .values({ id, kind: "channel", name: input.name, topic: input.topic || null, isPrivate: input.isPrivate, createdBy: viewer.id })
      .onConflictDoNothing()
      .returning({ id: conversation.id });
    if (inserted.length === 0) {
      throw new AppError("conflict", `A channel called #${input.name} already exists.`);
    }
    const memberIds = await resolveAccounts(input.memberIds.filter((memberId) => memberId !== viewer.id), []);
    const added = await addMembers(id, [viewer.id, ...memberIds]);
    await announceAdded(id, added);
    return id;
  }

  async function browseChannels(viewer: SessionUser) {
    const rows = await db.execute(sql`
      select c.id, c.name, c.topic,
        (select count(*)::int from conversation_member cm where cm.conversation_id = c.id) as member_count,
        exists(select 1 from conversation_member me where me.conversation_id = c.id and me.user_id = ${viewer.id}) as joined
      from conversation c
      where c.kind = 'channel' and c.archived_at is null and (c.is_private = false or exists(
        select 1 from conversation_member me where me.conversation_id = c.id and me.user_id = ${viewer.id}))
      order by c.name
      limit 500
    `);
    return (rows as unknown as Array<{ id: string; name: string; topic: string | null; member_count: number; joined: boolean }>).map(
      (row) => ({ id: row.id, name: row.name, topic: row.topic, memberCount: row.member_count, joined: row.joined }),
    );
  }

  async function requireChannel(conversationId: string): Promise<ConversationRow> {
    const rows = await db
      .select()
      .from(conversation)
      .where(and(eq(conversation.id, conversationId), eq(conversation.kind, "channel")))
      .limit(1);
    const row = rows[0];
    if (!row) {
      throw new AppError("not_found", "That channel does not exist.");
    }
    return row;
  }

  async function joinChannel(viewer: SessionUser, conversationId: string): Promise<void> {
    const row = await requireChannel(conversationId);
    if (row.isPrivate) {
      // Private channels are invite-only; do not reveal that this one exists.
      await requireMember(conversationId, viewer);
      return;
    }
    if (row.archivedAt) {
      throw new AppError("forbidden", ARCHIVED);
    }
    const added = await addMembers(conversationId, [viewer.id]);
    await announceAdded(conversationId, added);
  }

  async function leaveChannel(viewer: SessionUser, conversationId: string): Promise<void> {
    await requireChannel(conversationId);
    await requireMember(conversationId, viewer);
    await db
      .delete(conversationMember)
      .where(and(eq(conversationMember.conversationId, conversationId), eq(conversationMember.userId, viewer.id)));
    await hub.revoke(viewer.id, topics.conversation(conversationId));
    await hub.publish(topics.user(viewer.id), { type: "conversation.removed", conversationId });
  }

  /** The channel, for the person who runs it. Others are told so; outsiders learn nothing. */
  async function requireManager(conversationId: string, viewer: SessionUser): Promise<ConversationRow> {
    const row = await requireChannel(conversationId);
    await requireMember(conversationId, viewer);
    const summary = await summaryOf(conversationId, viewer);
    if (!summary.canManage) {
      throw new AppError("forbidden", "Only the person who runs this channel can do that.");
    }
    return row;
  }

  async function updateChannel(viewer: SessionUser, conversationId: string, input: z.output<typeof UpdateChannelInput>): Promise<void> {
    const row = await requireManager(conversationId, viewer);
    const change: Partial<ConversationRow> = {};
    if (input.name !== undefined) {
      change.name = input.name;
    }
    if (input.topic !== undefined) {
      change.topic = input.topic || null;
    }
    if (input.archived !== undefined) {
      change.archivedAt = input.archived ? (row.archivedAt ?? new Date()) : null;
    }
    if (Object.keys(change).length === 0) {
      return;
    }
    try {
      await db.update(conversation).set(change).where(eq(conversation.id, conversationId));
    } catch (error) {
      if (isUniqueViolation(error)) {
        throw new AppError("conflict", `A channel called #${input.name} already exists.`);
      }
      throw error;
    }
    await hub.publish(topics.conversation(conversationId), { type: "conversation.updated", conversationId });
  }

  async function removeChannelMember(viewer: SessionUser, conversationId: string, userId: string): Promise<void> {
    await requireManager(conversationId, viewer);
    if (userId === viewer.id) {
      throw new AppError("bad_request", "Use Leave to remove yourself.");
    }
    await db
      .delete(conversationMember)
      .where(and(eq(conversationMember.conversationId, conversationId), eq(conversationMember.userId, userId)));
    await hub.revoke(userId, topics.conversation(conversationId));
    await hub.publish(topics.user(userId), { type: "conversation.removed", conversationId });
    await hub.publish(topics.conversation(conversationId), { type: "conversation.updated", conversationId });
  }

  async function addChannelMembers(viewer: SessionUser, conversationId: string, userIds: string[], emails: string[]): Promise<number> {
    const channel = await requireChannel(conversationId);
    await requireMember(conversationId, viewer);
    if (channel.archivedAt) {
      throw new AppError("forbidden", ARCHIVED);
    }
    const ids = await resolveAccounts(userIds, emails);
    const added = await addMembers(conversationId, ids);
    await announceAdded(conversationId, added);
    await hub.publish(topics.conversation(conversationId), { type: "conversation.updated", conversationId });
    return added.length;
  }

  // ----- Messages -------------------------------------------------------------------------------------

  function callSummaryOf(row: typeof call.$inferSelect, code: string): CallSummary {
    const duration =
      row.answeredAt && row.endedAt ? Math.max(0, Math.round((row.endedAt.getTime() - row.answeredAt.getTime()) / 1000)) : null;
    return {
      id: row.id,
      meetingCode: code,
      status: row.status,
      callerId: row.callerId,
      startedAt: row.createdAt.toISOString(),
      endedAt: iso(row.endedAt),
      durationSeconds: duration,
    };
  }

  async function hydrate(rows: MessageRow[]): Promise<Message[]> {
    if (rows.length === 0) {
      return [];
    }
    const ids = rows.map((row) => row.id);
    const callIds = rows.flatMap((row) => (row.callId ? [row.callId] : []));
    const [reactions, mentions, files, calls] = await Promise.all([
      db
        .select({ messageId: messageReaction.messageId, userId: messageReaction.userId, emoji: messageReaction.emoji })
        .from(messageReaction)
        .where(inArray(messageReaction.messageId, ids))
        .orderBy(asc(messageReaction.createdAt)),
      db
        .select({ messageId: messageMention.messageId, id: user.id, name: user.name })
        .from(messageMention)
        .innerJoin(user, eq(user.id, messageMention.userId))
        .where(inArray(messageMention.messageId, ids)),
      db.select().from(chatFile).where(inArray(chatFile.messageId, ids)).orderBy(asc(chatFile.createdAt)),
      callIds.length > 0
        ? db.select({ call, code: meeting.code }).from(call).innerJoin(meeting, eq(meeting.id, call.meetingId)).where(inArray(call.id, callIds))
        : Promise.resolve([]),
    ]);

    const reactionsBy = new Map<string, Map<string, string[]>>();
    for (const reaction of reactions) {
      const byEmoji = reactionsBy.get(reaction.messageId) ?? new Map<string, string[]>();
      byEmoji.set(reaction.emoji, [...(byEmoji.get(reaction.emoji) ?? []), reaction.userId]);
      reactionsBy.set(reaction.messageId, byEmoji);
    }
    const callsBy = new Map(calls.map((row) => [row.call.id, callSummaryOf(row.call, row.code)]));

    return rows.map((row) => ({
      id: row.id,
      conversationId: row.conversationId,
      parentId: row.parentId,
      author: { id: row.authorId, name: row.authorName, isGuest: row.authorIsGuest },
      kind: row.kind,
      body: row.deletedAt ? "" : row.body,
      mentions: mentions.filter((mention) => mention.messageId === row.id).map((mention) => ({ id: mention.id, name: mention.name })),
      reactions: [...(reactionsBy.get(row.id) ?? new Map<string, string[]>())].map(([emoji, userIds]) => ({ emoji, userIds })),
      attachments: row.deletedAt ? [] : files.filter((file) => file.messageId === row.id).map(attachmentOf),
      replyCount: row.replyCount,
      lastReplyAt: iso(row.lastReplyAt),
      call: row.callId ? (callsBy.get(row.callId) ?? null) : null,
      createdAt: row.createdAt.toISOString(),
      editedAt: iso(row.editedAt),
      deletedAt: iso(row.deletedAt),
      clientId: row.clientId,
    }));
  }

  async function messageRow(messageId: string): Promise<MessageRow | null> {
    const rows = await db.select().from(message).where(eq(message.id, messageId)).limit(1);
    return rows[0] ?? null;
  }

  async function messageById(messageId: string): Promise<Message | null> {
    const row = await messageRow(messageId);
    return row ? ((await hydrate([row]))[0] ?? null) : null;
  }

  /** Re-sends a message to everyone in its conversation after a change (reaction, edit, reply count). */
  async function broadcastUpdate(messageId: string): Promise<Message | null> {
    const updated = await messageById(messageId);
    if (updated) {
      await hub.publish(topics.conversation(updated.conversationId), { type: "message.updated", message: updated });
    }
    return updated;
  }

  async function listMessages(
    conversationId: string,
    viewer: SessionUser,
    query: { before?: string | undefined; after?: string | undefined; around?: string | undefined; thread?: string | undefined; limit: number },
  ): Promise<MessagePage> {
    await requireMember(conversationId, viewer);
    const scope = and(
      eq(message.conversationId, conversationId),
      query.thread ? eq(message.parentId, query.thread) : isNull(message.parentId),
    );

    const anchorOf = async (id: string) => {
      const anchor = await messageRow(id);
      if (!anchor || anchor.conversationId !== conversationId) {
        throw new AppError("not_found", "That message is no longer here.");
      }
      return anchor;
    };
    const olderThan = (anchor: MessageRow) =>
      or(lt(message.createdAt, anchor.createdAt), and(eq(message.createdAt, anchor.createdAt), lt(message.id, anchor.id)));
    const newerThan = (anchor: MessageRow) =>
      or(gt(message.createdAt, anchor.createdAt), and(eq(message.createdAt, anchor.createdAt), gt(message.id, anchor.id)));

    const older = async (anchor: MessageRow | null, limit: number) => {
      const rows = await db
        .select()
        .from(message)
        .where(anchor ? and(scope, olderThan(anchor)) : scope)
        .orderBy(desc(message.createdAt), desc(message.id))
        .limit(limit + 1);
      return { rows: rows.slice(0, limit).reverse(), more: rows.length > limit };
    };
    const newer = async (anchor: MessageRow, limit: number) => {
      const rows = await db
        .select()
        .from(message)
        .where(and(scope, newerThan(anchor)))
        .orderBy(asc(message.createdAt), asc(message.id))
        .limit(limit + 1);
      return { rows: rows.slice(0, limit), more: rows.length > limit };
    };

    if (query.around) {
      const anchor = await anchorOf(query.around);
      const half = Math.max(1, Math.floor(query.limit / 2));
      const [before, after] = await Promise.all([older(anchor, half), newer(anchor, half)]);
      return {
        messages: await hydrate([...before.rows, anchor, ...after.rows]),
        hasMoreBefore: before.more,
        hasMoreAfter: after.more,
      };
    }
    if (query.after) {
      const after = await newer(await anchorOf(query.after), query.limit);
      return { messages: await hydrate(after.rows), hasMoreBefore: true, hasMoreAfter: after.more };
    }
    const before = await older(query.before ? await anchorOf(query.before) : null, query.limit);
    return { messages: await hydrate(before.rows), hasMoreBefore: before.more, hasMoreAfter: false };
  }

  /** Meeting chat sent between two moments, for a meeting page. Empty if the viewer is not in the chat. */
  async function meetingMessages(meetingId: string, viewer: SessionUser, from: Date, to: Date | null): Promise<Message[]> {
    const id = await meetingConversationId(meetingId);
    if (!id || !(await isMember(id, viewer.id))) {
      return [];
    }
    const conditions = [eq(message.conversationId, id), gte(message.createdAt, from)];
    if (to) {
      conditions.push(lt(message.createdAt, to));
    }
    const rows = await db
      .select()
      .from(message)
      .where(and(...conditions))
      .orderBy(asc(message.createdAt))
      .limit(1000);
    return hydrate(rows);
  }

  async function getMessage(conversationId: string, messageId: string, viewer: SessionUser): Promise<Message> {
    await requireMember(conversationId, viewer);
    const found = await messageById(messageId);
    if (!found || found.conversationId !== conversationId) {
      throw new AppError("not_found", "That message is no longer here.");
    }
    return found;
  }

  async function authorProfile(viewer: SessionUser): Promise<{ name: string; isGuest: boolean }> {
    // Read from the database: a guest's display name is set when they join a meeting.
    const rows = await db.select({ name: user.name, isAnonymous: user.isAnonymous }).from(user).where(eq(user.id, viewer.id)).limit(1);
    return { name: rows[0]?.name ?? viewer.name, isGuest: Boolean(rows[0]?.isAnonymous ?? viewer.isAnonymous) };
  }

  /** Mentioned people who are in the conversation, with names and whether they have an account. */
  async function mentionTargets(conversationId: string, body: string) {
    const ids = mentionedIds(body);
    if (ids.length === 0) {
      return [];
    }
    return db
      .select({ id: user.id, name: user.name, isAnonymous: user.isAnonymous })
      .from(conversationMember)
      .innerJoin(user, eq(user.id, conversationMember.userId))
      .where(and(eq(conversationMember.conversationId, conversationId), inArray(conversationMember.userId, ids)));
  }

  /** Postgres unique violation (23505), possibly wrapped by Drizzle. */
  function isUniqueViolation(error: unknown): boolean {
    let current: unknown = error;
    for (let depth = 0; depth < 3 && current; depth += 1) {
      if (typeof current === "object" && "code" in current && current.code === "23505") {
        return true;
      }
      current = typeof current === "object" && "cause" in current ? current.cause : null;
    }
    return false;
  }

  async function sentBefore(conversationId: string, viewer: SessionUser, clientId: string | undefined): Promise<Message | null> {
    if (!clientId) {
      return null;
    }
    const [existing] = await db
      .select({ id: message.id })
      .from(message)
      .where(and(eq(message.authorId, viewer.id), eq(message.clientId, clientId), eq(message.conversationId, conversationId)));
    return existing ? messageById(existing.id) : null;
  }

  async function send(conversationId: string, viewer: SessionUser, input: z.output<typeof SendMessageInput>): Promise<Message> {
    const row = await requirePoster(conversationId, viewer);
    const retried = await sentBefore(conversationId, viewer, input.clientId);
    if (retried) {
      return retried;
    }
    const body = input.body.trim();
    if (body.length === 0 && input.attachmentIds.length === 0) {
      throw new AppError("bad_request", "Write a message or attach a file.");
    }

    let parent: MessageRow | null = null;
    if (input.parentId) {
      parent = await messageRow(input.parentId);
      if (!parent || parent.conversationId !== conversationId || parent.parentId !== null || parent.deletedAt) {
        throw new AppError("not_found", "That thread is no longer here.");
      }
    }

    const files =
      input.attachmentIds.length > 0
        ? await db
            .select()
            .from(chatFile)
            .where(
              and(
                inArray(chatFile.id, input.attachmentIds),
                eq(chatFile.conversationId, conversationId),
                eq(chatFile.uploaderId, viewer.id),
                isNull(chatFile.messageId),
              ),
            )
        : [];
    if (files.length !== new Set(input.attachmentIds).size) {
      throw new AppError("bad_request", "One of the files could not be attached. Upload it again.");
    }

    const author = await authorProfile(viewer);
    const targets = await mentionTargets(conversationId, body);
    const id = randomUUID();
    const now = new Date();

    try {
      await db.transaction(async (tx) => {
        await tx.insert(message).values({
          id,
          conversationId,
          authorId: viewer.id,
          authorName: author.name,
          authorIsGuest: author.isGuest,
          body,
          parentId: parent?.id ?? null,
          clientId: input.clientId ?? null,
          createdAt: now,
        });
        if (files.length > 0) {
          await tx.update(chatFile).set({ messageId: id }).where(inArray(chatFile.id, files.map((file) => file.id)));
        }
        if (targets.length > 0) {
          await tx.insert(messageMention).values(targets.map((target) => ({ messageId: id, userId: target.id })));
        }
        if (parent) {
          await tx
            .update(message)
            .set({ replyCount: sql`${message.replyCount} + 1`, lastReplyAt: now })
            .where(eq(message.id, parent.id));
        }
        await tx.update(conversation).set({ lastMessageAt: now }).where(eq(conversation.id, row.id));
        // The sender has read everything up to their own message.
        await tx
          .update(conversationMember)
          .set({ lastReadAt: now })
          .where(and(eq(conversationMember.conversationId, conversationId), eq(conversationMember.userId, viewer.id)));
      });
    } catch (error) {
      // Two copies of the same send raced: the unique index let one through, so return that one.
      const original = isUniqueViolation(error) ? await sentBefore(conversationId, viewer, input.clientId) : null;
      if (original) {
        return original;
      }
      throw error;
    }

    const created = (await messageById(id)) as Message;
    await hub.publish(topics.conversation(conversationId), { type: "message.created", message: created });
    if (parent) {
      await broadcastUpdate(parent.id);
    }

    const names = new Map(targets.map((target) => [target.id, target.name]));
    const preview = previewOf(body, names);
    const mentionedAccounts = targets.filter((target) => !target.isAnonymous).map((target) => target.id);
    const actor = { id: viewer.id, name: author.name };
    await notifications.create({
      userIds: mentionedAccounts,
      kind: "mention",
      conversationId,
      messageId: id,
      threadId: parent?.id ?? null,
      actor,
      preview,
    });
    if (parent?.authorId && !mentionedAccounts.includes(parent.authorId)) {
      const parentAuthor = await findAccount({ id: parent.authorId });
      if (parentAuthor) {
        await notifications.create({
          userIds: [parentAuthor.id],
          kind: "reply",
          conversationId,
          messageId: id,
          threadId: parent.id,
          actor,
          preview,
        });
      }
    }
    return created;
  }

  async function requireOwnMessage(messageId: string, viewer: SessionUser): Promise<MessageRow> {
    const row = await messageRow(messageId);
    if (!row) {
      throw new AppError("not_found", "That message is no longer here.");
    }
    await requireMember(row.conversationId, viewer);
    if (row.authorId !== viewer.id || row.kind !== "text" || row.deletedAt) {
      throw new AppError("forbidden", "You can only change your own messages.");
    }
    return row;
  }

  async function edit(messageId: string, viewer: SessionUser, body: string): Promise<Message | null> {
    const row = await requireOwnMessage(messageId, viewer);
    await requirePoster(row.conversationId, viewer);
    const targets = await mentionTargets(row.conversationId, body);
    await db.transaction(async (tx) => {
      await tx.update(message).set({ body, editedAt: new Date() }).where(eq(message.id, row.id));
      await tx.delete(messageMention).where(eq(messageMention.messageId, row.id));
      if (targets.length > 0) {
        await tx.insert(messageMention).values(targets.map((target) => ({ messageId: row.id, userId: target.id })));
      }
    });
    return broadcastUpdate(row.id);
  }

  async function remove(messageId: string, viewer: SessionUser): Promise<void> {
    const row = await requireOwnMessage(messageId, viewer);
    const files = await db.select().from(chatFile).where(eq(chatFile.messageId, row.id));
    await db.transaction(async (tx) => {
      await tx.update(message).set({ body: "", deletedAt: new Date() }).where(eq(message.id, row.id));
      await tx.delete(messageMention).where(eq(messageMention.messageId, row.id));
      await tx.delete(messageReaction).where(eq(messageReaction.messageId, row.id));
      await tx.delete(chatFile).where(eq(chatFile.messageId, row.id));
    });
    await storage.remove(files.map((file) => file.storageKey)).catch(() => undefined);
    await broadcastUpdate(row.id);
  }

  async function react(messageId: string, viewer: SessionUser, emoji: string, on: boolean): Promise<void> {
    const row = await messageRow(messageId);
    if (!row || row.deletedAt) {
      throw new AppError("not_found", "That message is no longer here.");
    }
    await requirePoster(row.conversationId, viewer);
    if (on) {
      await db.insert(messageReaction).values({ messageId, userId: viewer.id, emoji }).onConflictDoNothing();
    } else {
      await db
        .delete(messageReaction)
        .where(and(eq(messageReaction.messageId, messageId), eq(messageReaction.userId, viewer.id), eq(messageReaction.emoji, emoji)));
    }
    await broadcastUpdate(messageId);
  }

  /** Posts the call message that shows "Call in progress", then "Missed call" or "Call · 4 min". */
  async function postCallMessage(conversationId: string, caller: SessionUser, callId: string): Promise<string> {
    const id = randomUUID();
    const now = new Date();
    await db.insert(message).values({
      id,
      conversationId,
      authorId: caller.id,
      authorName: caller.name,
      kind: "call",
      callId,
      createdAt: now,
    });
    await db.update(conversation).set({ lastMessageAt: now }).where(eq(conversation.id, conversationId));
    const created = await messageById(id);
    if (created) {
      await hub.publish(topics.conversation(conversationId), { type: "message.created", message: created });
    }
    return id;
  }

  // ----- Search ---------------------------------------------------------------------------------------

  async function search(viewer: SessionUser, q: string, conversationId: string | undefined): Promise<SearchResult[]> {
    const terms = searchTerms(q);
    if (terms.length === 0) {
      return [];
    }
    const tsquery = terms.map((term) => `${term}:*`).join(" & ");
    const scope = conversationId ? sql`and x.conversation_id = ${conversationId}` : sql``;
    const rows = (await db.execute(sql`
      select x.id from message x
      join conversation_member m on m.conversation_id = x.conversation_id and m.user_id = ${viewer.id}
      where x.deleted_at is null and x.kind = 'text'
        and to_tsvector('simple', x.body) @@ to_tsquery('simple', ${tsquery}) ${scope}
      order by x.created_at desc
      limit 40
    `)) as unknown as Array<{ id: string }>;
    if (rows.length === 0) {
      return [];
    }
    const messageRows = await db.select().from(message).where(inArray(message.id, rows.map((row) => row.id)));
    const order = new Map(rows.map((row, index) => [row.id, index]));
    messageRows.sort((a, b) => (order.get(a.id) ?? 0) - (order.get(b.id) ?? 0));
    const hydrated = await hydrate(messageRows);
    const summaries = new Map((await listConversations(viewer)).map((summary) => [summary.id, summary]));
    return hydrated.flatMap((found) => {
      const summary = summaries.get(found.conversationId);
      return summary ? [{ message: found, conversation: { id: summary.id, kind: summary.kind, title: summary.title }, terms }] : [];
    });
  }

  // ----- Files ----------------------------------------------------------------------------------------

  async function upload(
    conversationId: string,
    viewer: SessionUser,
    file: { name: string; contentType: string; declaredSize: number },
    body: Readable,
  ): Promise<Attachment> {
    await requirePoster(conversationId, viewer);
    if (file.declaredSize > FILE_MAX_BYTES) {
      throw new AppError("bad_request", "That file is larger than 25 MB.");
    }
    const id = randomUUID();
    const storageKey = `chat/${conversationId}/${id}`;
    const counter = byteCounter(FILE_MAX_BYTES);
    const results = await Promise.allSettled([pipeline(body, counter), storage.upload(storageKey, counter, file.contentType)]);
    const errors = results.flatMap((result) => (result.status === "rejected" ? [result.reason as unknown] : []));
    if (errors.length > 0) {
      await storage.remove([storageKey]).catch(() => undefined);
      throw errors.find((error) => error instanceof AppError) ?? errors[0];
    }
    const size = counter.bytes();
    if (size === 0) {
      await storage.remove([storageKey]).catch(() => undefined);
      throw new AppError("bad_request", "That file is empty.");
    }
    const inserted = await db
      .insert(chatFile)
      .values({ id, conversationId, uploaderId: viewer.id, name: file.name, contentType: file.contentType, size, storageKey })
      .returning();
    return attachmentOf(inserted[0] as typeof chatFile.$inferSelect);
  }

  /** A short-lived download link, after checking the viewer can see the file's conversation. */
  async function fileLink(fileId: string, viewer: SessionUser, forceDownload: boolean): Promise<string> {
    const rows = await db.select().from(chatFile).where(eq(chatFile.id, fileId)).limit(1);
    const row = rows[0];
    const missing = new AppError("not_found", "That file is not available.");
    if (!row) {
      throw missing;
    }
    await requireMember(row.conversationId, viewer).catch(() => {
      throw missing;
    });
    if (!row.messageId && row.uploaderId !== viewer.id) {
      throw missing;
    }
    const inline = !forceDownload && INLINE_IMAGE_TYPES.has(row.contentType);
    return storage.downloadUrl(row.storageKey, {
      fileName: row.name,
      contentType: inline ? row.contentType : "application/octet-stream",
      inline,
    });
  }

  /** Deletes uploads that were never sent with a message. */
  async function cleanupOrphanFiles(): Promise<number> {
    const cutoff = new Date(Date.now() - ORPHAN_FILE_HOURS * 60 * 60 * 1000);
    const rows = await db
      .delete(chatFile)
      .where(and(isNull(chatFile.messageId), lt(chatFile.createdAt, cutoff)))
      .returning({ storageKey: chatFile.storageKey });
    await storage.remove(rows.map((row) => row.storageKey)).catch(() => undefined);
    return rows.length;
  }

  // ----- Topic authorization --------------------------------------------------------------------------

  async function isMember(conversationId: string, userId: string): Promise<boolean> {
    const rows = await db
      .select({ userId: conversationMember.userId })
      .from(conversationMember)
      .where(and(eq(conversationMember.conversationId, conversationId), eq(conversationMember.userId, userId)))
      .limit(1);
    return rows.length > 0;
  }

  /** People who share a DM or channel with `userId` (they may see each other's presence). */
  async function sharesConversation(viewerId: string, otherId: string): Promise<boolean> {
    const mine = db
      .select({ id: conversationMember.conversationId })
      .from(conversationMember)
      .innerJoin(conversation, eq(conversation.id, conversationMember.conversationId))
      .where(and(eq(conversationMember.userId, viewerId), ne(conversation.kind, "meeting")));
    const rows = await db
      .select({ userId: conversationMember.userId })
      .from(conversationMember)
      .where(and(eq(conversationMember.userId, otherId), inArray(conversationMember.conversationId, mine)))
      .limit(1);
    return rows.length > 0;
  }

  return {
    requireMember,
    postPermission,
    listConversations,
    summaryOf,
    detail,
    membersOf,
    markRead,
    joinMeetingChat,
    meetingConversationId,
    removeFromMeetingChat,
    meetingSettingsChanged,
    meetingMessages,
    openDm,
    createChannel,
    browseChannels,
    joinChannel,
    leaveChannel,
    addChannelMembers,
    updateChannel,
    removeChannelMember,
    listMessages,
    getMessage,
    send,
    edit,
    remove,
    react,
    postCallMessage,
    broadcastUpdate,
    callSummaryOf,
    search,
    upload,
    fileLink,
    cleanupOrphanFiles,
    isMember,
    sharesConversation,
  };
}

export type Chat = ReturnType<typeof createChat>;
