import { randomUUID } from "node:crypto";
import { agendaItem, poll, pollVote, question, questionVote, type Database } from "@lumio/db";
import {
  agendaElapsedSeconds,
  AppError,
  MAX_AGENDA_ITEMS,
  type AgendaItem,
  type AgendaItemInput,
  type Poll,
  type Question,
} from "@lumio/shared";
import { and, asc, eq, inArray, isNotNull, sql } from "drizzle-orm";
import type { SessionUser } from "../http";

/** Generous limits that stop one person from flooding a session. */
const MAX_POLLS = 50;
const MAX_QUESTIONS = 500;

const newOptionId = () => randomUUID().slice(0, 8);

/** Polls, questions and the agenda of one session. Callers have already checked who may do what. */
export function createActivities(db: Database) {
  async function polls(sessionId: string, viewerId: string, isHost: boolean): Promise<Poll[]> {
    const rows = await db.select().from(poll).where(eq(poll.sessionId, sessionId)).orderBy(asc(poll.createdAt));
    const votes = rows.length
      ? await db.select().from(pollVote).where(inArray(pollVote.pollId, rows.map((row) => row.id)))
      : [];
    return rows.map((row) => {
      const cast = votes.filter((vote) => vote.pollId === row.id);
      const mine = cast.filter((vote) => vote.userId === viewerId).map((vote) => vote.optionId);
      const closed = row.closedAt !== null;
      // Seeing the tally before voting would steer the answer.
      const visible = isHost || closed || mine.length > 0;
      return {
        id: row.id,
        question: row.question,
        multiple: row.multiple,
        closed,
        createdByName: row.createdByName,
        options: row.options.map((option) => ({
          id: option.id,
          text: option.text,
          votes: visible ? cast.filter((vote) => vote.optionId === option.id).length : null,
        })),
        voters: new Set(cast.map((vote) => vote.userId)).size,
        myVotes: mine,
      };
    });
  }

  async function createPoll(
    sessionId: string,
    author: { id: string; name: string },
    input: { question: string; options: string[]; multiple: boolean },
  ): Promise<void> {
    const count = await db.$count(poll, eq(poll.sessionId, sessionId));
    if (count >= MAX_POLLS) {
      throw new AppError("bad_request", "This meeting has reached its limit of polls.");
    }
    await db.insert(poll).values({
      id: randomUUID(),
      sessionId,
      question: input.question,
      options: input.options.map((text) => ({ id: newOptionId(), text })),
      multiple: input.multiple,
      createdById: author.id,
      createdByName: author.name,
    });
  }

  async function findPoll(sessionId: string, pollId: string) {
    const rows = await db.select().from(poll).where(and(eq(poll.id, pollId), eq(poll.sessionId, sessionId))).limit(1);
    const row = rows[0];
    if (!row) {
      throw new AppError("not_found", "That poll does not exist.");
    }
    return row;
  }

  /** Replaces this person's vote. */
  async function vote(sessionId: string, pollId: string, userId: string, optionIds: string[]): Promise<void> {
    const row = await findPoll(sessionId, pollId);
    if (row.closedAt) {
      throw new AppError("conflict", "This poll is closed.");
    }
    const chosen = [...new Set(optionIds)];
    if (!row.multiple && chosen.length > 1) {
      throw new AppError("bad_request", "Pick only one option.");
    }
    if (!chosen.every((id) => row.options.some((option) => option.id === id))) {
      throw new AppError("bad_request", "That option is not part of this poll.");
    }
    await db.transaction(async (tx) => {
      // Two quick votes from the same person must not both survive.
      await tx.execute(sql`select pg_advisory_xact_lock(hashtext(${`${pollId}:${userId}`}))`);
      await tx.delete(pollVote).where(and(eq(pollVote.pollId, pollId), eq(pollVote.userId, userId)));
      await tx.insert(pollVote).values(chosen.map((optionId) => ({ pollId, userId, optionId })));
    });
  }

  async function closePoll(sessionId: string, pollId: string): Promise<void> {
    await findPoll(sessionId, pollId);
    await db.update(poll).set({ closedAt: new Date() }).where(eq(poll.id, pollId));
  }

  async function questions(sessionId: string, viewerId: string): Promise<Question[]> {
    const rows = await db.select().from(question).where(eq(question.sessionId, sessionId)).orderBy(asc(question.createdAt));
    const votes = rows.length
      ? await db.select().from(questionVote).where(inArray(questionVote.questionId, rows.map((row) => row.id)))
      : [];
    const list = rows.map((row) => {
      const cast = votes.filter((vote) => vote.questionId === row.id);
      return {
        id: row.id,
        text: row.text,
        authorName: row.authorName,
        mine: row.authorId === viewerId,
        votes: cast.length,
        voted: cast.some((vote) => vote.userId === viewerId),
        answered: row.answeredAt !== null,
        createdAt: row.createdAt.toISOString(),
      };
    });
    // Open questions first, the most wanted on top; ties stay in the order they were asked.
    return list.sort((a, b) => Number(a.answered) - Number(b.answered) || b.votes - a.votes);
  }

  async function ask(sessionId: string, author: { id: string; name: string }, text: string): Promise<void> {
    const count = await db.$count(question, eq(question.sessionId, sessionId));
    if (count >= MAX_QUESTIONS) {
      throw new AppError("bad_request", "This meeting has reached its limit of questions.");
    }
    await db.insert(question).values({ id: randomUUID(), sessionId, authorId: author.id, authorName: author.name, text });
  }

  async function findQuestion(sessionId: string, questionId: string) {
    const rows = await db
      .select()
      .from(question)
      .where(and(eq(question.id, questionId), eq(question.sessionId, sessionId)))
      .limit(1);
    const row = rows[0];
    if (!row) {
      throw new AppError("not_found", "That question does not exist.");
    }
    return row;
  }

  /** Adds this person's upvote, or takes it back. */
  async function toggleVote(sessionId: string, questionId: string, userId: string): Promise<void> {
    await findQuestion(sessionId, questionId);
    const removed = await db
      .delete(questionVote)
      .where(and(eq(questionVote.questionId, questionId), eq(questionVote.userId, userId)))
      .returning({ userId: questionVote.userId });
    if (removed.length === 0) {
      await db.insert(questionVote).values({ questionId, userId }).onConflictDoNothing();
    }
  }

  async function setAnswered(sessionId: string, questionId: string, answered: boolean): Promise<void> {
    await findQuestion(sessionId, questionId);
    await db
      .update(question)
      .set({ answeredAt: answered ? new Date() : null })
      .where(eq(question.id, questionId));
  }

  async function removeQuestion(sessionId: string, questionId: string, viewer: SessionUser, isHost: boolean): Promise<void> {
    const row = await findQuestion(sessionId, questionId);
    if (!isHost && row.authorId !== viewer.id) {
      throw new AppError("forbidden", "You can only remove your own questions.");
    }
    await db.delete(question).where(eq(question.id, questionId));
  }

  async function agendaRows(sessionId: string) {
    return db.select().from(agendaItem).where(eq(agendaItem.sessionId, sessionId)).orderBy(asc(agendaItem.position));
  }

  async function agenda(sessionId: string): Promise<AgendaItem[]> {
    return (await agendaRows(sessionId)).map((row) => ({
      id: row.id,
      title: row.title,
      minutes: row.minutes,
      spentSeconds: row.spentSeconds,
      runningSince: row.runningSince?.toISOString() ?? null,
    }));
  }

  async function addItem(sessionId: string, input: AgendaItemInput): Promise<void> {
    const rows = await agendaRows(sessionId);
    if (rows.length >= MAX_AGENDA_ITEMS) {
      throw new AppError("bad_request", `An agenda holds at most ${MAX_AGENDA_ITEMS} items.`);
    }
    const position = (rows.at(-1)?.position ?? 0) + 1;
    await db.insert(agendaItem).values({ id: randomUUID(), sessionId, position, title: input.title, minutes: input.minutes });
  }

  async function removeItem(sessionId: string, itemId: string): Promise<void> {
    await db.delete(agendaItem).where(and(eq(agendaItem.id, itemId), eq(agendaItem.sessionId, sessionId)));
  }

  /** Adds the running turn to its item's total. */
  async function stopAgenda(sessionId: string, now = new Date()): Promise<boolean> {
    const running = await db
      .select()
      .from(agendaItem)
      .where(and(eq(agendaItem.sessionId, sessionId), isNotNull(agendaItem.runningSince)));
    for (const row of running) {
      const elapsed = agendaElapsedSeconds(
        { spentSeconds: row.spentSeconds, runningSince: row.runningSince?.toISOString() ?? null },
        now.getTime(),
      );
      await db
        .update(agendaItem)
        .set({ spentSeconds: Math.round(elapsed), runningSince: null })
        .where(and(eq(agendaItem.id, row.id), isNotNull(agendaItem.runningSince)));
    }
    return running.length > 0;
  }

  async function startItem(sessionId: string, itemId: string): Promise<void> {
    const rows = await agendaRows(sessionId);
    const target = rows.find((row) => row.id === itemId);
    if (!target) {
      throw new AppError("not_found", "That agenda item does not exist.");
    }
    if (target.runningSince) {
      return;
    }
    const now = new Date();
    await stopAgenda(sessionId, now);
    await db.update(agendaItem).set({ runningSince: now }).where(eq(agendaItem.id, itemId));
  }

  return {
    polls,
    createPoll,
    vote,
    closePoll,
    questions,
    ask,
    toggleVote,
    setAnswered,
    removeQuestion,
    agenda,
    addItem,
    removeItem,
    startItem,
    stopAgenda,
  };
}

export type ActivitiesService = ReturnType<typeof createActivities>;
