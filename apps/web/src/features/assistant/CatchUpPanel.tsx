import { CATCH_UP_RECENT_MINUTES, type CatchUp, type CatchUpRange } from "@lumio/shared";
import { Button, cn, Spinner } from "@lumio/ui";
import { Lock, Sparkles } from "lucide-react";
import { useState } from "react";
import { useActivities, type ActivitiesData } from "@/features/activities/use-activities";
import { useCallInfo } from "@/features/call/call-context";
import { useRoomState } from "@/features/recording/room-state";
import { formatPosition } from "@/lib/format";
import { useCatchUp } from "./catch-up";

/** Someone who joined later than this has missed something worth offering. */
export const LATE_AFTER_MS = 90_000;

export const joinedLate = (data: Pick<ActivitiesData, "startedAt" | "joinedAt">) =>
  new Date(data.joinedAt).getTime() - new Date(data.startedAt).getTime() > LATE_AFTER_MS;

/** A summary of what you missed, for you alone, with the time each thing came up. */
export function CatchUpPanel() {
  const { code } = useCallInfo();
  const data = useActivities().data;
  const { assistant } = useRoomState();
  const { pending, result, error, run } = useCatchUp();
  const [chosen, setChosen] = useState<CatchUpRange | null>(null);

  const late = data ? joinedLate(data) : false;
  const range = chosen ?? (late ? "missed" : "all");
  const ranges: Array<{ value: CatchUpRange; label: string }> = [
    ...(late ? [{ value: "missed" as const, label: "Before you joined" }] : []),
    { value: "recent", label: `Last ${CATCH_UP_RECENT_MINUTES} minutes` },
    { value: "all", label: "Whole meeting" },
  ];

  return (
    <div className="flex min-h-0 flex-1 flex-col gap-4 overflow-y-auto p-3">
      <p className="flex gap-2 px-1 text-12 text-muted">
        <Lock aria-hidden className="size-4 shrink-0" />
        Only you can see this. It covers what was said and written while the assistant was on.
      </p>
      {assistant ? (
        <>
          <div role="radiogroup" aria-label="Catch up on" className="flex flex-wrap gap-1.5">
            {ranges.map((option) => (
              <button
                key={option.value}
                type="button"
                role="radio"
                aria-checked={range === option.value}
                onClick={() => setChosen(option.value)}
                className={cn(
                  "min-h-11 rounded-control px-3 text-13 font-medium",
                  range === option.value ? "bg-accent text-on-accent" : "bg-raised hover:bg-raised-hover",
                )}
              >
                {option.label}
              </button>
            ))}
          </div>
          <Button variant="accent" icon={<Sparkles aria-hidden className="size-4" />} disabled={pending} onClick={() => void run(code, range)}>
            Catch me up
          </Button>
        </>
      ) : (
        <p className="px-1 text-14 text-muted">The assistant is off in this meeting. A host can turn it on from the More menu.</p>
      )}
      {pending ? (
        <p role="status" className="flex items-center gap-3 px-1 text-14 text-muted">
          <Spinner /> Reading the meeting… this can take a minute.
        </p>
      ) : null}
      {error ? (
        <p role="alert" className="px-1 text-14 text-danger">
          {error}
        </p>
      ) : null}
      {result && data ? <Result result={result} startedAt={data.startedAt} /> : null}
    </div>
  );
}

function Result({ result, startedAt }: { result: CatchUp; startedAt: string }) {
  const into = (at: string) => formatPosition(Math.max(0, (new Date(at).getTime() - new Date(startedAt).getTime()) / 1000));
  if (result.points.length === 0) {
    return <p className="px-1 text-14 text-muted">Nothing was said or written in that time.</p>;
  }
  return (
    <div className="flex flex-col gap-2">
      {result.truncated ? <p className="px-1 text-12 text-muted">This was a long stretch, so its earliest part is left out.</p> : null}
      <ol aria-label="Catch-up" className="flex flex-col gap-2">
        {result.points.map((point, index) => (
          <li key={index} className="flex gap-3 rounded-card border border-line p-3">
            <span className="w-12 shrink-0 pt-0.5 font-mono text-12 text-accent-text">{into(point.at)}</span>
            <span className="min-w-0 break-words text-14">{point.text}</span>
          </li>
        ))}
      </ol>
    </div>
  );
}
