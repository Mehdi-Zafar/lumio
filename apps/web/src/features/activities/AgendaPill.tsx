import { agendaElapsedSeconds } from "@lumio/shared";
import { cn } from "@lumio/ui";
import { useEffect, useRef } from "react";
import { useCallUi } from "@/features/call/call-store";
import { announce } from "@/lib/announce";
import { formatPosition } from "@/lib/format";
import { useActivities, useNow } from "./use-activities";

/** The current agenda item and its progress, in the top bar. Running over is shown, never sounded. */
export function AgendaPill() {
  const data = useActivities().data;
  const index = data?.agenda.findIndex((item) => item.runningSince) ?? -1;
  const item = data && index >= 0 ? data.agenda[index] : undefined;
  const now = useNow(Boolean(item)) + (data?.clockOffset ?? 0);
  const setPanel = useCallUi((state) => state.setPanel);
  const announced = useRef<string | null>(null);

  const total = item ? item.minutes * 60 : 0;
  const elapsed = item ? agendaElapsedSeconds(item, now) : 0;
  const over = item !== undefined && elapsed > total;

  useEffect(() => {
    if (over && item && announced.current !== item.id) {
      announced.current = item.id;
      announce(`Time is up for ${item.title}`);
    }
  }, [over, item]);

  if (!item || !data) {
    return null;
  }
  const time = over ? `${formatPosition(elapsed - total)} over` : `${formatPosition(Math.ceil(total - elapsed))} left`;

  return (
    <button
      type="button"
      data-testid="agenda-pill"
      onClick={() => setPanel("agenda")}
      className={cn(
        "relative flex min-h-11 min-w-0 items-center gap-2 overflow-hidden rounded-full border bg-surface px-4 text-13",
        over ? "border-accent" : "border-line",
      )}
    >
      <span className="hidden text-muted md:inline">
        {index + 1}/{data.agenda.length}
      </span>
      <span className="hidden max-w-48 truncate font-medium sm:inline">{item.title}</span>
      <span className={cn("font-semibold tabular-nums", over ? "text-accent-text" : "text-teal")}>{time}</span>
      <span
        aria-hidden
        className={cn("absolute bottom-0 left-0 h-1", over ? "bg-accent" : "bg-teal")}
        style={{ width: `${Math.min(100, (elapsed / total) * 100)}%` }}
      />
    </button>
  );
}
