import { randomUUID } from "node:crypto";
import { call, callInvitee, conversation, meeting, user, type Database } from "@lumio/db";
import { AppError, topics, type CallState, type IncomingCall, type StartCallResponse } from "@lumio/shared";
import { and, eq, gt, inArray, lt, sql } from "drizzle-orm";
import type { SessionUser } from "../http";
import type { RealtimeHub } from "../realtime/hub";
import type { Chat } from "./chat";
import { createMeeting } from "./meetings";
import type { Notifications } from "./notifications";
import type { PresenceService } from "./presence";
import type { Push } from "./push";

/** Most people rung at once from a channel. */
const MAX_INVITEES = 50;

type CallRow = typeof call.$inferSelect;

function firstName(name: string): string {
  return name.split(/\s+/)[0] ?? name;
}

/**
 * Ringing calls started from a DM or channel. A call is a normal meeting plus ring state per invitee:
 * ringing until they accept, decline or the ring times out (missed). The caller hosts the meeting.
 */
export function createCalls(deps: {
  db: Database;
  hub: RealtimeHub;
  chat: Chat;
  notifications: Notifications;
  presence: PresenceService;
  ringSeconds: number;
  push: Push;
}) {
  const { db, hub, chat, notifications, presence, ringSeconds, push } = deps;

  async function callRow(callId: string): Promise<CallRow | null> {
    const rows = await db.select().from(call).where(eq(call.id, callId)).limit(1);
    return rows[0] ?? null;
  }

  async function stateOf(row: CallRow): Promise<CallState> {
    const [meetingRows, invitees] = await Promise.all([
      db.select({ code: meeting.code }).from(meeting).where(eq(meeting.id, row.meetingId)).limit(1),
      db
        .select({ id: user.id, name: user.name, state: callInvitee.state })
        .from(callInvitee)
        .innerJoin(user, eq(user.id, callInvitee.userId))
        .where(eq(callInvitee.callId, row.id)),
    ]);
    return {
      id: row.id,
      meetingCode: meetingRows[0]?.code ?? "",
      conversationId: row.conversationId,
      status: row.status,
      callerId: row.callerId,
      invitees,
    };
  }

  /** Tells the caller and every invitee (all their tabs) about the new state, and refreshes the call message. */
  async function publish(row: CallRow): Promise<CallState> {
    const state = await stateOf(row);
    const recipients = [row.callerId, ...state.invitees.map((invitee) => invitee.id)];
    await Promise.all(recipients.map((userId) => hub.publish(topics.user(userId), { type: "call.updated", call: state })));
    if (row.messageId) {
      await chat.broadcastUpdate(row.messageId);
    }
    return state;
  }

  async function notifyMissed(row: CallRow, userIds: string[]): Promise<void> {
    if (userIds.length === 0) {
      return;
    }
    const callers = await db.select({ name: user.name }).from(user).where(eq(user.id, row.callerId)).limit(1);
    await notifications.create({
      userIds,
      kind: "missed_call",
      conversationId: row.conversationId,
      messageId: row.messageId,
      threadId: null,
      actor: { id: row.callerId, name: callers[0]?.name ?? "Someone" },
      preview: "",
    });
  }

  /** When nobody is ringing any more and nobody answered, the call counts as missed. */
  async function settleIfUnanswered(callId: string): Promise<CallRow | null> {
    const updated = await db
      .update(call)
      .set({ status: "missed", endedAt: new Date() })
      .where(
        and(
          eq(call.id, callId),
          eq(call.status, "ringing"),
          sql`not exists (select 1 from call_invitee ci where ci.call_id = ${callId} and ci.state in ('ringing', 'accepted'))`,
        ),
      )
      .returning();
    return updated[0] ?? (await callRow(callId));
  }

  async function incomingFor(row: CallRow, silent: boolean, ringsUntil: Date): Promise<IncomingCall> {
    const [info] = await db
      .select({ kind: conversation.kind, name: conversation.name, code: meeting.code, callerName: user.name })
      .from(call)
      .innerJoin(conversation, eq(conversation.id, call.conversationId))
      .innerJoin(meeting, eq(meeting.id, call.meetingId))
      .innerJoin(user, eq(user.id, call.callerId))
      .where(eq(call.id, row.id))
      .limit(1);
    const callerName = info?.callerName ?? "Someone";
    return {
      id: row.id,
      meetingCode: info?.code ?? "",
      conversationId: row.conversationId,
      conversationKind: info?.kind === "channel" ? "channel" : "dm",
      title: info?.kind === "channel" ? `#${info.name ?? "channel"}` : callerName,
      caller: { id: row.callerId, name: callerName },
      startedAt: row.createdAt.toISOString(),
      ringsUntil: ringsUntil.toISOString(),
      silent,
    };
  }

  async function start(viewer: SessionUser, conversationId: string): Promise<StartCallResponse> {
    const conv = await chat.requireMember(conversationId, viewer);
    if (conv.kind === "meeting") {
      throw new AppError("bad_request", "Calls start from a direct message or a channel.");
    }
    if (conv.archivedAt) {
      throw new AppError("forbidden", "This channel is archived.");
    }
    const existing = await db
      .select()
      .from(call)
      .where(and(eq(call.conversationId, conversationId), inArray(call.status, ["ringing", "active"])))
      .limit(1);
    if (existing[0]) {
      return { call: await stateOf(existing[0]), joinExisting: true };
    }

    const members = (await chat.membersOf(conversationId)).filter((member) => member.id !== viewer.id && !member.isGuest);
    if (members.length === 0) {
      throw new AppError("bad_request", "There is no one else here to call.");
    }
    const invitees = members.slice(0, MAX_INVITEES);
    const title =
      conv.kind === "channel"
        ? `#${conv.name ?? "channel"} call`
        : `${firstName(viewer.name)} and ${firstName(invitees[0]?.name ?? "")}`;
    const meetingRow = await createMeeting(db, viewer, { title });

    const statuses = await presence.lookup(invitees.map((invitee) => invitee.id));
    const statusOf = new Map(statuses.map((entry) => [entry.userId, entry.status]));
    const ringsUntil = new Date(Date.now() + ringSeconds * 1000);
    const id = randomUUID();

    const inserted = await db
      .insert(call)
      .values({ id, conversationId, meetingId: meetingRow.id, callerId: viewer.id })
      .returning();
    await db.insert(callInvitee).values(
      invitees.map((invitee) => {
        // Do not disturb: no ring at all, just a missed-call notice.
        const dnd = statusOf.get(invitee.id) === "dnd";
        return { callId: id, userId: invitee.id, state: dnd ? ("missed" as const) : ("ringing" as const), ringsUntil, respondedAt: dnd ? new Date() : null };
      }),
    );
    const messageId = await chat.postCallMessage(conversationId, viewer, id);
    await db.update(call).set({ messageId }).where(eq(call.id, id));
    let row: CallRow = { ...(inserted[0] as CallRow), messageId };

    const ringing = invitees.filter((invitee) => statusOf.get(invitee.id) !== "dnd");
    for (const invitee of ringing) {
      const incoming = await incomingFor(row, statusOf.get(invitee.id) === "busy", ringsUntil);
      await hub.publish(topics.user(invitee.id), { type: "call.ringing", call: incoming });
    }
    void push.send(
      ringing.map((invitee) => invitee.id),
      {
        title: `${viewer.name} is calling`,
        body: conv.kind === "channel" ? `#${conv.name ?? "channel"}` : "Tap to answer in Lumio.",
        url: "/",
        tag: `call-${id}`,
        requireInteraction: true,
      },
      // A ring that arrives after it has stopped is noise.
      ringSeconds,
    );
    const silenced = invitees.filter((invitee) => statusOf.get(invitee.id) === "dnd").map((invitee) => invitee.id);
    await notifyMissed(row, silenced);
    if (ringing.length === 0) {
      row = (await settleIfUnanswered(id)) ?? row;
    }
    return { call: await publish(row), joinExisting: false };
  }

  async function incoming(viewer: SessionUser): Promise<IncomingCall[]> {
    const rows = await db
      .select({ call, ringsUntil: callInvitee.ringsUntil })
      .from(callInvitee)
      .innerJoin(call, eq(call.id, callInvitee.callId))
      .where(and(eq(callInvitee.userId, viewer.id), eq(callInvitee.state, "ringing"), gt(callInvitee.ringsUntil, new Date())));
    const statuses = await presence.lookup([viewer.id]);
    const silent = statuses[0]?.status === "busy";
    return Promise.all(rows.map((row) => incomingFor(row.call, silent, row.ringsUntil)));
  }

  async function requireInvite(callId: string, viewer: SessionUser) {
    const rows = await db
      .select({ call, state: callInvitee.state })
      .from(callInvitee)
      .innerJoin(call, eq(call.id, callInvitee.callId))
      .where(and(eq(callInvitee.callId, callId), eq(callInvitee.userId, viewer.id)))
      .limit(1);
    const row = rows[0];
    if (!row) {
      throw new AppError("not_found", "That call is not for you, or it no longer exists.");
    }
    return row;
  }

  async function accept(callId: string, viewer: SessionUser): Promise<CallState> {
    const invite = await requireInvite(callId, viewer);
    if (invite.call.status === "ended" || invite.call.status === "cancelled") {
      throw new AppError("conflict", "This call has already ended.");
    }
    const now = new Date();
    await db
      .update(callInvitee)
      .set({ state: "accepted", respondedAt: now })
      .where(and(eq(callInvitee.callId, callId), eq(callInvitee.userId, viewer.id)));
    // Accepting a call that already timed out still works while the caller is there: it becomes active again.
    await db
      .update(call)
      .set({ status: "active", answeredAt: sql`coalesce(${call.answeredAt}, now())`, endedAt: null })
      .where(and(eq(call.id, callId), inArray(call.status, ["ringing", "missed"])));
    return publish((await callRow(callId)) as CallRow);
  }

  async function decline(callId: string, viewer: SessionUser): Promise<CallState> {
    const invite = await requireInvite(callId, viewer);
    if (invite.state === "ringing") {
      await db
        .update(callInvitee)
        .set({ state: "declined", respondedAt: new Date() })
        .where(and(eq(callInvitee.callId, callId), eq(callInvitee.userId, viewer.id)));
    }
    const row = (await settleIfUnanswered(callId)) ?? invite.call;
    return publish(row);
  }

  /** The caller hung up before anyone answered: everyone still ringing has missed the call. */
  async function cancelRinging(row: CallRow, status: "cancelled" | "ended"): Promise<CallRow> {
    const missed = await db
      .update(callInvitee)
      .set({ state: "missed", respondedAt: new Date() })
      .where(and(eq(callInvitee.callId, row.id), eq(callInvitee.state, "ringing")))
      .returning({ userId: callInvitee.userId });
    const updated = await db
      .update(call)
      .set({ status, endedAt: new Date() })
      .where(and(eq(call.id, row.id), inArray(call.status, ["ringing", "active"])))
      .returning();
    const next = updated[0] ?? row;
    await notifyMissed(next, missed.map((entry) => entry.userId));
    return next;
  }

  async function cancel(callId: string, viewer: SessionUser): Promise<CallState> {
    const row = await callRow(callId);
    if (!row || row.callerId !== viewer.id) {
      throw new AppError("not_found", "That call no longer exists.");
    }
    if (row.status !== "ringing") {
      return stateOf(row);
    }
    return publish(await cancelRinging(row, "cancelled"));
  }

  /** Marks rings that ran out as missed. Safe to run on several instances: each row is claimed once. */
  async function sweep(): Promise<number> {
    const expired = await db
      .update(callInvitee)
      .set({ state: "missed", respondedAt: new Date() })
      .where(and(eq(callInvitee.state, "ringing"), lt(callInvitee.ringsUntil, new Date())))
      .returning({ callId: callInvitee.callId, userId: callInvitee.userId });
    const byCall = new Map<string, string[]>();
    for (const entry of expired) {
      byCall.set(entry.callId, [...(byCall.get(entry.callId) ?? []), entry.userId]);
    }
    for (const [callId, userIds] of byCall) {
      const row = await settleIfUnanswered(callId);
      if (row) {
        await notifyMissed(row, userIds);
        await publish(row);
      }
    }
    return expired.length;
  }

  async function forMeeting(meetingId: string): Promise<CallRow | null> {
    const rows = await db.select().from(call).where(eq(call.meetingId, meetingId)).limit(1);
    return rows[0] ?? null;
  }

  /** Someone other than the caller joined the call's room: it is answered (covers "Join" from chat too). */
  async function participantJoined(meetingId: string, userId: string): Promise<void> {
    const row = await forMeeting(meetingId);
    if (!row || userId === row.callerId || (row.status !== "ringing" && row.status !== "active" && row.status !== "missed")) {
      return;
    }
    const now = new Date();
    await db
      .update(callInvitee)
      .set({ state: "accepted", respondedAt: now })
      .where(and(eq(callInvitee.callId, row.id), eq(callInvitee.userId, userId), inArray(callInvitee.state, ["ringing", "missed", "declined"])));
    const updated = await db
      .update(call)
      .set({ status: "active", answeredAt: sql`coalesce(${call.answeredAt}, now())`, endedAt: null })
      .where(and(eq(call.id, row.id), inArray(call.status, ["ringing", "missed"])))
      .returning();
    await publish(updated[0] ?? row);
  }

  /** The call's room closed (everyone left). */
  async function roomFinished(meetingId: string): Promise<void> {
    const row = await forMeeting(meetingId);
    if (!row) {
      return;
    }
    if (row.status === "ringing") {
      await publish(await cancelRinging(row, "cancelled"));
      return;
    }
    if (row.status === "active") {
      const updated = await db.update(call).set({ status: "ended", endedAt: new Date() }).where(eq(call.id, row.id)).returning();
      await publish(updated[0] ?? row);
    }
  }

  return { start, incoming, accept, decline, cancel, sweep, participantJoined, roomFinished, stateOf, callRow };
}

export type Calls = ReturnType<typeof createCalls>;
