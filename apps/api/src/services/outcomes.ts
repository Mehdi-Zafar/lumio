import { randomUUID } from "node:crypto";
import { moment, outcome, type Database } from "@lumio/db";
import { AppError, MOMENT_SECONDS, Suggestion, type Moment, type Outcome, type OutcomeKind } from "@lumio/shared";
import { and, asc, eq, gte } from "drizzle-orm";
import type { Redis } from "ioredis";
import type { SessionUser } from "../http";
import { sameOutcome } from "./assistant-text";
import type { SessionRow } from "./sessions";

const MAX_OUTCOMES = 200;
const MAX_SUGGESTIONS = 20;
const MAX_MOMENTS = 300;
/** A second press within this time is the same moment. */
const MOMENT_DEBOUNCE_MS = 5000;
/** Suggestions are only useful while the meeting runs. */
const SUGGESTION_TTL_SECONDS = 12 * 60 * 60;

const keys = {
  suggestions: (sessionId: string) => `session:${sessionId}:suggestions`,
  dismissed: (sessionId: string) => `session:${sessionId}:dismissed`,
};

type Entry = { kind: OutcomeKind; text: string; owner: string | null };

/**
 * Decisions, tasks and moments of one session. Proposals from the assistant wait in Redis and reach the
 * database only when a person confirms them. Callers have already checked who may do what.
 */
export function createOutcomes(db: Database, redis: Redis) {
  async function list(sessionId: string): Promise<Outcome[]> {
    const rows = await db.select().from(outcome).where(eq(outcome.sessionId, sessionId)).orderBy(asc(outcome.occurredAt), asc(outcome.createdAt));
    return rows.map((row) => ({
      id: row.id,
      kind: row.kind,
      text: row.text,
      owner: row.owner,
      suggested: row.suggested,
      confirmedByName: row.confirmedByName,
      at: row.occurredAt.toISOString(),
    }));
  }

  async function add(
    sessionId: string,
    entry: Entry,
    by: { id: string; name: string },
    source: { at: Date; suggested: boolean },
  ): Promise<void> {
    if ((await db.$count(outcome, eq(outcome.sessionId, sessionId))) >= MAX_OUTCOMES) {
      throw new AppError("bad_request", "This meeting has reached its limit of decisions and tasks.");
    }
    await db.insert(outcome).values({
      id: randomUUID(),
      sessionId,
      kind: entry.kind,
      text: entry.text,
      owner: entry.kind === "task" ? entry.owner || null : null,
      suggested: source.suggested,
      confirmedById: by.id,
      confirmedByName: by.name,
      occurredAt: source.at,
    });
  }

  /** The person who confirmed it, or a host. */
  async function requireOwn(sessionId: string, id: string, viewer: SessionUser, isHost: boolean) {
    const rows = await db.select().from(outcome).where(and(eq(outcome.id, id), eq(outcome.sessionId, sessionId))).limit(1);
    const row = rows[0];
    if (!row) {
      throw new AppError("not_found", "That item does not exist.");
    }
    if (!isHost && row.confirmedById !== viewer.id) {
      throw new AppError("forbidden", "Only the host or the person who added it can change this.");
    }
    return row;
  }

  async function update(sessionId: string, id: string, entry: Entry, viewer: SessionUser, isHost: boolean): Promise<void> {
    await requireOwn(sessionId, id, viewer, isHost);
    await db
      .update(outcome)
      .set({ kind: entry.kind, text: entry.text, owner: entry.kind === "task" ? entry.owner || null : null })
      .where(eq(outcome.id, id));
  }

  async function remove(sessionId: string, id: string, viewer: SessionUser, isHost: boolean): Promise<void> {
    await requireOwn(sessionId, id, viewer, isHost);
    await db.delete(outcome).where(eq(outcome.id, id));
  }

  async function suggestions(sessionId: string): Promise<Suggestion[]> {
    const stored = await redis.hvals(keys.suggestions(sessionId));
    return stored.flatMap((raw) => Suggestion.safeParse(JSON.parse(raw)).data ?? []).sort((a, b) => a.at.localeCompare(b.at));
  }

  /** Everything already recorded, waiting or turned down, so none of it is proposed again. */
  async function known(sessionId: string): Promise<string[]> {
    const [saved, waiting, dismissed] = await Promise.all([
      list(sessionId),
      suggestions(sessionId),
      redis.smembers(keys.dismissed(sessionId)),
    ]);
    return [...saved.map((entry) => entry.text), ...waiting.map((entry) => entry.text), ...dismissed];
  }

  /** Keeps the new proposals and returns how many there were. */
  async function propose(sessionId: string, proposals: ReadonlyArray<Entry & { at: string }>): Promise<number> {
    const seen = await known(sessionId);
    let room = MAX_SUGGESTIONS - (await redis.hlen(keys.suggestions(sessionId)));
    let added = 0;
    for (const proposal of proposals) {
      if (room <= 0) {
        break;
      }
      if (seen.some((text) => sameOutcome(text, proposal.text))) {
        continue;
      }
      const suggestion: Suggestion = { id: randomUUID(), ...proposal };
      await redis.hset(keys.suggestions(sessionId), suggestion.id, JSON.stringify(suggestion));
      seen.push(suggestion.text);
      room -= 1;
      added += 1;
    }
    await redis.expire(keys.suggestions(sessionId), SUGGESTION_TTL_SECONDS);
    return added;
  }

  /** Takes a proposal off the list; only one of two people acting at once gets it. */
  async function take(sessionId: string, id: string): Promise<Suggestion> {
    const raw = await redis.hget(keys.suggestions(sessionId), id);
    if (!raw || (await redis.hdel(keys.suggestions(sessionId), id)) === 0) {
      throw new AppError("conflict", "Someone already dealt with that suggestion.");
    }
    return Suggestion.parse(JSON.parse(raw));
  }

  /** Saves a proposal as the person confirmed it, edits included. */
  async function confirm(sessionId: string, id: string, entry: Entry, by: { id: string; name: string }): Promise<void> {
    const suggestion = await take(sessionId, id);
    // The original wording is remembered too, in case the confirmed text was rewritten.
    await remember(sessionId, suggestion.text);
    await add(sessionId, entry, by, { at: new Date(suggestion.at), suggested: true });
  }

  async function remember(sessionId: string, text: string): Promise<void> {
    await redis.sadd(keys.dismissed(sessionId), text);
    await redis.expire(keys.dismissed(sessionId), SUGGESTION_TTL_SECONDS);
  }

  async function dismiss(sessionId: string, id: string): Promise<void> {
    await remember(sessionId, (await take(sessionId, id)).text);
  }

  async function moments(sessionId: string, viewerId: string | null): Promise<Moment[]> {
    const rows = await db.select().from(moment).where(eq(moment.sessionId, sessionId)).orderBy(asc(moment.startedAt));
    return rows.map((row) => ({
      id: row.id,
      startedAt: row.startedAt.toISOString(),
      endedAt: row.endedAt.toISOString(),
      savedByName: row.authorName,
      mine: row.userId === viewerId,
    }));
  }

  /** Bookmarks the half minute up to now. */
  async function saveMoment(session: SessionRow, by: { id: string; name: string }, now = new Date()): Promise<void> {
    const recent = await db
      .select({ id: moment.id })
      .from(moment)
      .where(and(eq(moment.sessionId, session.id), eq(moment.userId, by.id), gte(moment.endedAt, new Date(now.getTime() - MOMENT_DEBOUNCE_MS))))
      .limit(1);
    if (recent.length > 0) {
      return;
    }
    if ((await db.$count(moment, eq(moment.sessionId, session.id))) >= MAX_MOMENTS) {
      throw new AppError("bad_request", "This meeting has reached its limit of saved moments.");
    }
    const startedAt = new Date(Math.max(session.startedAt.getTime(), now.getTime() - MOMENT_SECONDS * 1000));
    await db.insert(moment).values({ id: randomUUID(), sessionId: session.id, userId: by.id, authorName: by.name, startedAt, endedAt: now });
  }

  async function removeMoment(sessionId: string, id: string, viewer: SessionUser, isHost: boolean): Promise<void> {
    const rows = await db.select().from(moment).where(and(eq(moment.id, id), eq(moment.sessionId, sessionId))).limit(1);
    const row = rows[0];
    if (!row) {
      throw new AppError("not_found", "That moment does not exist.");
    }
    if (!isHost && row.userId !== viewer.id) {
      throw new AppError("forbidden", "Only the host or the person who saved it can remove this.");
    }
    await db.delete(moment).where(eq(moment.id, id));
  }

  return { list, add, update, remove, suggestions, known, propose, confirm, dismiss, moments, saveMoment, removeMoment };
}

export type Outcomes = ReturnType<typeof createOutcomes>;
