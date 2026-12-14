import { agendaElapsedSeconds, type AgendaItem } from "@lumio/shared";
import { Button, cn, Spinner, TextField } from "@lumio/ui";
import { Play, Square, Trash2 } from "lucide-react";
import { useState, type FormEvent } from "react";
import { formatPosition } from "@/lib/format";
import { useActivities, useActivityAction, useNow, type ActivitiesData } from "./use-activities";

/** Timed agenda items. Hosts run it; everyone sees the same clock. */
export function AgendaPanel({ isHost }: { isHost: boolean }) {
  const activities = useActivities();
  if (!activities.data) {
    return <Loading failed={activities.isError} />;
  }
  return <Agenda data={activities.data} isHost={isHost} />;
}

export function Loading({ failed }: { failed: boolean }) {
  return (
    <p role="status" className="flex items-center gap-3 p-4 text-14 text-muted">
      {failed ? "Could not load this. It will keep trying." : (
        <>
          <Spinner /> Loading…
        </>
      )}
    </p>
  );
}

function Agenda({ data, isHost }: { data: ActivitiesData; isHost: boolean }) {
  const now = useNow(data.agenda.some((item) => item.runningSince)) + data.clockOffset;
  return (
    <div className="flex min-h-0 flex-1 flex-col gap-4 overflow-y-auto p-3">
      {data.agenda.length === 0 ? (
        <p className="px-1 text-14 text-muted">
          {isHost ? "No agenda yet. Add what you want to cover and how long each part gets." : "The host has not added an agenda."}
        </p>
      ) : (
        <ol aria-label="Agenda" className="flex flex-col gap-2">
          {data.agenda.map((item, index) => (
            <Item key={item.id} item={item} number={index + 1} now={now} isHost={isHost} />
          ))}
        </ol>
      )}
      {isHost ? <AddItem /> : null}
    </div>
  );
}

function Item({ item, number, now, isHost }: { item: AgendaItem; number: number; now: number; isHost: boolean }) {
  const act = useActivityAction();
  const current = item.runningSince !== null;
  const elapsed = agendaElapsedSeconds(item, now);
  const over = elapsed > item.minutes * 60;

  return (
    <li
      data-testid="agenda-item"
      aria-current={current || undefined}
      className={cn("flex items-center gap-3 rounded-card border p-3", current ? "border-accent bg-raised" : "border-line")}
    >
      <span className="grid size-6 shrink-0 place-items-center rounded-full bg-raised text-12 font-semibold">{number}</span>
      <span className="min-w-0 flex-1">
        <span className="block break-words text-14 font-medium">{item.title}</span>
        <span className={cn("text-12", over ? "text-accent-text" : "text-muted")}>
          {elapsed >= 1 ? `${formatPosition(elapsed)} of ${item.minutes} min` : `${item.minutes} min`}
          {over ? " · over time" : ""}
        </span>
      </span>
      {isHost ? (
        <>
          <Button
            size="sm"
            variant={current ? "accent" : "default"}
            aria-label={current ? `Stop ${item.title}` : `Start ${item.title}`}
            icon={current ? <Square aria-hidden className="size-4" /> : <Play aria-hidden className="size-4" />}
            onClick={() => void act("/agenda/control", "POST", current ? { action: "stop" } : { action: "start", itemId: item.id })}
          />
          <Button
            size="sm"
            variant="ghost"
            aria-label={`Remove ${item.title}`}
            icon={<Trash2 aria-hidden className="size-4" />}
            onClick={() => void act(`/agenda/${item.id}`, "DELETE")}
          />
        </>
      ) : null}
    </li>
  );
}

function AddItem() {
  const act = useActivityAction();
  const [title, setTitle] = useState("");
  const [minutes, setMinutes] = useState("5");
  const [busy, setBusy] = useState(false);

  async function add(event: FormEvent) {
    event.preventDefault();
    setBusy(true);
    if (await act("/agenda", "POST", { title, minutes: Number(minutes) })) {
      setTitle("");
    }
    setBusy(false);
  }

  return (
    <form onSubmit={(event) => void add(event)} className="flex flex-col gap-3 rounded-card border border-line p-3">
      <TextField label="Agenda item" value={title} onChange={(event) => setTitle(event.target.value)} maxLength={120} required />
      <div className="flex items-end gap-2">
        <div className="w-28">
          <TextField label="Minutes" type="number" min={1} max={240} value={minutes} onChange={(event) => setMinutes(event.target.value)} required />
        </div>
        <Button type="submit" variant="accent" loading={busy} className="flex-1">
          Add item
        </Button>
      </div>
    </form>
  );
}
