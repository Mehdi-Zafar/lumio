import type { MeetingSummaryDoc, Moment, Outcome, Recap } from "@lumio/shared";
import { Button, Chip, Spinner } from "@lumio/ui";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { Play, Sparkles } from "lucide-react";
import { api, ApiError } from "@/lib/api";
import { formatPosition } from "@/lib/format";
import { toast } from "@/lib/toast";
import { Marked } from "./TranscriptPanel";
import { findInRecordings, linesBetween, matches, type Line, type PlayPoint } from "./transcript-logic";

/** What the meeting left behind: the summary, decisions and tasks, and bookmarked moments. */

type Times = {
  /** Where a time falls in the recordings, to play it; null if it was not recorded. */
  playPoint: (at: string, until?: string) => PlayPoint | null;
  /** Time into the meeting. */
  into: (at: string) => string;
};

export function meetingTimes(recap: Recap): Times {
  const start = new Date(recap.session.startedAt).getTime();
  return {
    playPoint: (at, until = at) => findInRecordings({ startedAt: at, endedAt: until }, recap.recordings),
    into: (at) => formatPosition(Math.max(0, (new Date(at).getTime() - start) / 1000)),
  };
}

/** A time in the meeting; pressing it plays the recording from there, when there is one. */
function TimeButton({ label, point, onPlay }: { label: string; point: PlayPoint | null; onPlay: (point: PlayPoint) => void }) {
  if (!point) {
    return <span className="w-14 shrink-0 pt-0.5 font-mono text-12 text-muted">{label}</span>;
  }
  return (
    <button
      type="button"
      aria-label={`Play from ${label}`}
      onClick={() => onPlay(point)}
      className="flex min-h-11 w-14 shrink-0 items-start gap-1 rounded-control pt-0.5 font-mono text-12 text-accent-text hover:bg-raised"
    >
      <Play aria-hidden className="mt-0.5 size-3" />
      {label}
    </button>
  );
}

export function RecapSummary({
  recap,
  query,
  times,
  onPlay,
}: {
  recap: Recap;
  query: string;
  times: Times;
  onPlay: (point: PlayPoint) => void;
}) {
  const queryClient = useQueryClient();
  const sessionId = recap.session.id;
  const write = useMutation({
    mutationFn: () => api(`/sessions/${sessionId}/summary`, { method: "POST" }),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: ["recap", sessionId] }),
    onError: (error) => toast(error instanceof ApiError ? error.message : "The summary could not be started.", "warning"),
  });
  const summary: MeetingSummaryDoc | null = recap.summary;
  if (!summary && !recap.assistant) {
    return null;
  }
  const points = summary?.points.filter((point) => matches(query, point.text)) ?? [];
  const canWrite = recap.isHost && recap.canSummarize && summary?.status !== "writing";

  return (
    <section aria-labelledby="summary-heading" className="flex flex-col gap-3 rounded-panel border border-line bg-surface p-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 id="summary-heading" className="flex items-center gap-2 text-18">
          <Sparkles aria-hidden className="size-4 text-accent-text" />
          Summary
        </h2>
        {canWrite ? (
          <Button size="sm" variant={summary ? "ghost" : "accent"} loading={write.isPending} onClick={() => write.mutate()}>
            {summary?.status === "failed" ? "Try again" : summary ? "Write it again" : "Write summary"}
          </Button>
        ) : null}
      </div>
      {!summary ? (
        <p className="text-14 text-muted">
          {recap.session.endedAt === null
            ? "A summary is written after the meeting ends."
            : recap.canSummarize
              ? "No summary yet. It is written a couple of minutes after a meeting ends."
              : "No summary was written."}
        </p>
      ) : summary.status === "writing" ? (
        <p role="status" className="flex items-center gap-3 text-14 text-muted">
          <Spinner /> Writing the summary…
        </p>
      ) : summary.status === "failed" ? (
        <p className="text-14 text-muted">The summary could not be written.</p>
      ) : (
        <>
          {matches(query, summary.overview) && summary.overview ? (
            <p data-testid="summary-overview" className="break-words text-14">
              <Marked text={summary.overview} query={query} />
            </p>
          ) : null}
          {points.length > 0 ? (
            <ol aria-label="Summary points" className="flex flex-col gap-1">
              {points.map((point, index) => (
                <li key={index} data-testid="summary-point" className="flex gap-2 text-14">
                  <TimeButton label={times.into(point.at)} point={times.playPoint(point.at)} onPlay={onPlay} />
                  <span className="min-w-0 break-words">
                    <Marked text={point.text} query={query} />
                  </span>
                </li>
              ))}
            </ol>
          ) : null}
          <p className="text-12 text-muted">Written by AI from the transcript and chat. It can be wrong: check what matters.</p>
        </>
      )}
    </section>
  );
}

export function RecapDecisions({
  outcomes,
  query,
  times,
  onPlay,
}: {
  outcomes: Outcome[];
  query: string;
  times: Times;
  onPlay: (point: PlayPoint) => void;
}) {
  const shown = outcomes.filter((outcome) => matches(query, outcome.text, outcome.owner ?? ""));
  if (shown.length === 0) {
    return null;
  }
  return (
    <section aria-labelledby="outcomes-heading" className="flex flex-col gap-3">
      <h2 id="outcomes-heading" className="text-18">
        Decisions and tasks
      </h2>
      <ul className="flex flex-col divide-y divide-line rounded-panel border border-line bg-surface">
        {shown.map((outcome) => (
          <li key={outcome.id} data-testid="recap-outcome" className="flex gap-3 px-4 py-3">
            <TimeButton label={times.into(outcome.at)} point={times.playPoint(outcome.at)} onPlay={onPlay} />
            <div className="min-w-0 flex-1">
              <p className="break-words text-14">
                <Marked text={outcome.text} query={query} />
              </p>
              <p className="flex flex-wrap items-center gap-2 text-12 text-muted">
                <Chip>{outcome.kind === "task" ? "Task" : "Decision"}</Chip>
                {outcome.owner ? <span>For {outcome.owner}</span> : null}
                <span>
                  {outcome.suggested ? "Suggested by AI, confirmed" : "Added"} by {outcome.confirmedByName}
                </span>
              </p>
            </div>
          </li>
        ))}
      </ul>
    </section>
  );
}

export function RecapMoments({
  moments,
  lines,
  query,
  times,
  onPlay,
}: {
  moments: Moment[];
  lines: Line[];
  query: string;
  times: Times;
  onPlay: (point: PlayPoint) => void;
}) {
  const shown = moments
    .map((moment) => ({ moment, said: linesBetween(lines, moment.startedAt, moment.endedAt) }))
    .filter(({ moment, said }) => matches(query, moment.savedByName, ...said.map((line) => `${line.speakerName} ${line.text}`)));
  if (shown.length === 0) {
    return null;
  }
  return (
    <section aria-labelledby="moments-heading" className="flex flex-col gap-3">
      <h2 id="moments-heading" className="text-18">
        Moments
      </h2>
      <ul className="flex flex-col gap-3">
        {shown.map(({ moment, said }) => (
          <li key={moment.id} data-testid="recap-moment" className="flex gap-3 rounded-panel border border-line bg-surface p-4">
            <TimeButton label={times.into(moment.startedAt)} point={times.playPoint(moment.startedAt, moment.endedAt)} onPlay={onPlay} />
            <div className="flex min-w-0 flex-1 flex-col gap-1">
              <p className="text-12 text-muted">
                Saved by {moment.mine ? "you" : moment.savedByName} · until {times.into(moment.endedAt)}
              </p>
              {said.length === 0 ? <p className="text-14 text-muted">No words were written down for this moment.</p> : null}
              {said.map((line) => (
                <p key={line.id} className="break-words text-14">
                  <span className="font-semibold text-muted">{line.speakerName}: </span>
                  <Marked text={line.text} query={query} />
                </p>
              ))}
            </div>
          </li>
        ))}
      </ul>
    </section>
  );
}
