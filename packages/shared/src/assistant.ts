import { z } from "zod";

/**
 * What a meeting leaves behind (decisions, tasks, moments) and what the AI assistant offers: suggestions,
 * catch-up notes and summaries.
 */

export const OutcomeKind = z.enum(["decision", "task"]);
export type OutcomeKind = z.infer<typeof OutcomeKind>;

export const OutcomeInput = z.object({
  kind: OutcomeKind,
  text: z.string().trim().min(1, "Write what was agreed.").max(300),
  /** Who will do it (tasks only). */
  owner: z.string().trim().max(60).nullable().default(null),
});
export type OutcomeInput = z.input<typeof OutcomeInput>;

/** A decision or task somebody in the meeting wrote or confirmed. Only these are saved. */
export const Outcome = z.object({
  id: z.string(),
  kind: OutcomeKind,
  text: z.string(),
  owner: z.string().nullable(),
  /** The assistant proposed it and a person confirmed it. */
  suggested: z.boolean(),
  confirmedByName: z.string(),
  /** When in the meeting it came up. */
  at: z.string(),
});
export type Outcome = z.infer<typeof Outcome>;

/** A proposal from the assistant. It is discarded unless someone confirms it. */
export const Suggestion = z.object({
  id: z.string(),
  kind: OutcomeKind,
  text: z.string(),
  owner: z.string().nullable(),
  at: z.string(),
});
export type Suggestion = z.infer<typeof Suggestion>;

/** How far back a saved moment reaches. */
export const MOMENT_SECONDS = 30;

/** A bookmark of the last half minute, visible to everyone who was in the meeting. */
export const Moment = z.object({
  id: z.string(),
  startedAt: z.string(),
  endedAt: z.string(),
  savedByName: z.string(),
  mine: z.boolean(),
});
export type Moment = z.infer<typeof Moment>;

export const CatchUpRange = z.enum(["missed", "recent", "all"]);
export type CatchUpRange = z.infer<typeof CatchUpRange>;

/** How much "recent" covers. */
export const CATCH_UP_RECENT_MINUTES = 10;

export const CatchUpInput = z.object({ range: CatchUpRange });
export type CatchUpInput = z.infer<typeof CatchUpInput>;

export const SummaryPoint = z.object({ at: z.string(), text: z.string() });
export type SummaryPoint = z.infer<typeof SummaryPoint>;

/** A private summary of part of the meeting. It is sent to the person who asked and not stored. */
export const CatchUp = z.object({
  from: z.string(),
  to: z.string(),
  points: z.array(SummaryPoint),
  /** The period was too long to cover in full; the earliest part is missing. */
  truncated: z.boolean(),
});
export type CatchUp = z.infer<typeof CatchUp>;

export const MeetingSummaryDoc = z.object({
  status: z.enum(["writing", "ready", "failed"]),
  overview: z.string(),
  points: z.array(SummaryPoint),
});
export type MeetingSummaryDoc = z.infer<typeof MeetingSummaryDoc>;
