import { z } from "zod";
import { Moment, Outcome, Suggestion } from "./assistant";

/** Things people do together during a meeting: polls, questions, the agenda, and shared notes. */

/** The Yjs document holding one session's shared notes and whiteboard. */
export const COLLAB_DOCUMENT_PREFIX = "session:";
export const collabDocumentName = (sessionId: string) => `${COLLAB_DOCUMENT_PREFIX}${sessionId}`;

/** Shared names inside that document. */
export const NOTES_FIELD = "notes";
export const agendaNotesField = (itemId: string) => `notes:${itemId}`;
export const WHITEBOARD_FIELD = "whiteboard";

export const PollQuestion = z.string().trim().min(1, "Write the question.").max(200);
export const PollOptionText = z.string().trim().min(1, "Options cannot be empty.").max(100);

export const CreatePollInput = z.object({
  question: PollQuestion,
  options: z.array(PollOptionText).min(2, "A poll needs at least two options.").max(8),
  /** Voters may pick more than one option. */
  multiple: z.boolean().default(false),
});
export type CreatePollInput = z.input<typeof CreatePollInput>;

export const VoteInput = z.object({ optionIds: z.array(z.string().max(40)).min(1, "Pick an option.").max(8) });
export type VoteInput = z.infer<typeof VoteInput>;

export const Poll = z.object({
  id: z.string(),
  question: z.string(),
  multiple: z.boolean(),
  closed: z.boolean(),
  createdByName: z.string(),
  options: z.array(
    z.object({
      id: z.string(),
      text: z.string(),
      /** Null until the viewer may see results: after voting, once closed, or always for hosts. */
      votes: z.number().nullable(),
    }),
  ),
  /** How many people have voted. Votes are anonymous; names are never sent. */
  voters: z.number(),
  myVotes: z.array(z.string()),
});
export type Poll = z.infer<typeof Poll>;

export const AskQuestionInput = z.object({ text: z.string().trim().min(1, "Write your question.").max(500) });
export type AskQuestionInput = z.infer<typeof AskQuestionInput>;

export const Question = z.object({
  id: z.string(),
  text: z.string(),
  authorName: z.string(),
  /** The viewer wrote it. */
  mine: z.boolean(),
  votes: z.number(),
  voted: z.boolean(),
  answered: z.boolean(),
  createdAt: z.string(),
});
export type Question = z.infer<typeof Question>;

export const AgendaItemInput = z.object({
  title: z.string().trim().min(1, "Give the item a title.").max(120),
  minutes: z.number().int().min(1, "At least one minute.").max(240),
});
export type AgendaItemInput = z.infer<typeof AgendaItemInput>;

export const AgendaControl = z.discriminatedUnion("action", [
  /** Start (or resume) one item; whichever was running stops. */
  z.object({ action: z.literal("start"), itemId: z.string().max(40) }),
  z.object({ action: z.literal("stop") }),
]);
export type AgendaControl = z.infer<typeof AgendaControl>;

export const AgendaItem = z.object({
  id: z.string(),
  title: z.string(),
  minutes: z.number(),
  /** Time already spent on it in earlier turns. */
  spentSeconds: z.number(),
  /** Set while this is the current item. */
  runningSince: z.string().nullable(),
});
export type AgendaItem = z.infer<typeof AgendaItem>;

export const MAX_AGENDA_ITEMS = 30;

export const Activities = z.object({
  sessionId: z.string(),
  /** The server's clock, so timers agree on every device. */
  serverTime: z.string(),
  /** When this run of the meeting began, and when the viewer first joined it. */
  startedAt: z.string(),
  joinedAt: z.string(),
  polls: z.array(Poll),
  questions: z.array(Question),
  agenda: z.array(AgendaItem),
  outcomes: z.array(Outcome),
  /** Waiting for someone to confirm or dismiss them. */
  suggestions: z.array(Suggestion),
  moments: z.array(Moment),
});
export type Activities = z.infer<typeof Activities>;

/** Sent by the server on a LiveKit data channel (never by browsers) to say something changed. */
export const ActivityNotice = z.discriminatedUnion("kind", [
  z.object({ kind: z.literal("changed"), what: z.enum(["polls", "questions", "agenda", "outcomes", "moments"]) }),
  z.object({ kind: z.literal("suggested"), count: z.number() }),
  z.object({ kind: z.literal("poll-opened"), question: z.string() }),
  z.object({ kind: z.literal("huddle-invite"), huddleId: z.string(), fromName: z.string() }),
  z.object({ kind: z.literal("huddle-declined"), name: z.string() }),
]);
export type ActivityNotice = z.infer<typeof ActivityNotice>;

/** Time an agenda item has taken, including the turn that is running now. */
export function agendaElapsedSeconds(item: Pick<AgendaItem, "spentSeconds" | "runningSince">, now: number): number {
  const running = item.runningSince ? Math.max(0, (now - new Date(item.runningSince).getTime()) / 1000) : 0;
  return item.spentSeconds + running;
}
