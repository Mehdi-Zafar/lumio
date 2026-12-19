import { useLocalParticipant } from "@livekit/components-react";
import { isHostRole, type Moment, type Outcome, type OutcomeKind, type Suggestion } from "@lumio/shared";
import { Button, Chip, cn } from "@lumio/ui";
import { Bookmark, Check, Pencil, Sparkles, Trash2, X } from "lucide-react";
import { useState, type ReactNode } from "react";
import { Loading } from "@/features/activities/AgendaPanel";
import { useActivities, useActivityAction, type ActivitiesData } from "@/features/activities/use-activities";
import { useRole } from "@/features/call/use-participant-state";
import { useRoomState } from "@/features/recording/room-state";
import { formatPosition } from "@/lib/format";
import { OutcomeForm } from "./OutcomeForm";
import { useSaveMoment } from "./use-moments";

const kindLabel: Record<OutcomeKind, string> = { decision: "Decision", task: "Task" };

/** What the meeting is leaving behind: proposals to check, decisions and tasks people kept, and moments. */
export function OutcomesPanel() {
  const activities = useActivities();
  if (!activities.data) {
    return <Loading failed={activities.isError} />;
  }
  return <Outcomes data={activities.data} />;
}

/** Time into the meeting. */
const into = (data: ActivitiesData, at: string) => formatPosition(Math.max(0, (new Date(at).getTime() - new Date(data.startedAt).getTime()) / 1000));

function Outcomes({ data }: { data: ActivitiesData }) {
  const { assistant } = useRoomState();
  const saveMoment = useSaveMoment();
  const [adding, setAdding] = useState(false);
  const act = useActivityAction();

  return (
    <div className="flex min-h-0 flex-1 flex-col gap-5 overflow-y-auto p-3">
      {assistant ? (
        <p className="flex gap-2 rounded-card border border-line px-3 py-2 text-12 text-muted">
          <Sparkles aria-hidden className="size-4 shrink-0 text-accent-text" />
          The assistant suggests decisions and tasks as people talk. Nothing is kept until someone confirms it.
        </p>
      ) : null}

      {data.suggestions.length > 0 ? (
        <Section title="Suggestions" count={data.suggestions.length}>
          {data.suggestions.map((suggestion) => (
            <SuggestionCard key={suggestion.id} data={data} suggestion={suggestion} />
          ))}
        </Section>
      ) : null}

      <Section title="Decisions and tasks">
        {data.outcomes.length === 0 ? <p className="px-1 text-14 text-muted">Nothing kept yet.</p> : null}
        {data.outcomes.map((outcome) => (
          <OutcomeRow key={outcome.id} data={data} outcome={outcome} />
        ))}
        {adding ? (
          <OutcomeForm
            label="Add a decision or task"
            submitLabel="Add"
            onCancel={() => setAdding(false)}
            onSubmit={async (draft) => {
              const done = await act("/outcomes", "POST", draft);
              if (done) {
                setAdding(false);
              }
              return done;
            }}
          />
        ) : (
          <Button size="sm" className="self-start" onClick={() => setAdding(true)}>
            Add decision or task
          </Button>
        )}
      </Section>

      <Section title="Moments">
        {data.moments.length === 0 ? (
          <p className="px-1 text-14 text-muted">Press M to bookmark the last 30 seconds. Everyone in the meeting can see saved moments.</p>
        ) : null}
        {data.moments.map((moment) => (
          <MomentRow key={moment.id} data={data} moment={moment} />
        ))}
        <Button size="sm" className="self-start" icon={<Bookmark aria-hidden className="size-4" />} onClick={() => void saveMoment()}>
          Save moment
        </Button>
      </Section>
    </div>
  );
}

function Section({ title, count, children }: { title: string; count?: number; children: ReactNode }) {
  return (
    <section aria-label={title} className="flex flex-col gap-2">
      <h3 className="flex items-center gap-2 px-1 text-12 font-semibold uppercase tracking-wide text-muted">
        {title}
        {count ? <span className="rounded-full bg-accent px-1.5 text-on-accent">{count}</span> : null}
      </h3>
      {children}
    </section>
  );
}

function SuggestionCard({ data, suggestion }: { data: ActivitiesData; suggestion: Suggestion }) {
  const act = useActivityAction();
  const [editing, setEditing] = useState(false);
  const confirm = (draft: { kind: OutcomeKind; text: string; owner: string | null }) =>
    act(`/suggestions/${suggestion.id}/confirm`, "POST", draft);

  if (editing) {
    return (
      <OutcomeForm
        label="Edit suggestion"
        initial={suggestion}
        submitLabel="Save and confirm"
        onCancel={() => setEditing(false)}
        onSubmit={confirm}
      />
    );
  }
  return (
    <article data-testid="suggestion" className="lumio-pop flex flex-col gap-2 rounded-card border border-accent bg-raised p-3">
      <p className="flex items-center gap-2 text-12 text-muted">
        <Chip>{kindLabel[suggestion.kind]}?</Chip>
        <span className="font-mono">{into(data, suggestion.at)}</span>
      </p>
      <p className="break-words text-14">{suggestion.text}</p>
      {suggestion.owner ? <p className="text-12 text-muted">For {suggestion.owner}</p> : null}
      <div className="flex flex-wrap gap-1.5">
        <Button size="sm" variant="accent" icon={<Check aria-hidden className="size-4" />} onClick={() => void confirm(suggestion)}>
          Confirm
        </Button>
        <Button size="sm" variant="outline" icon={<Pencil aria-hidden className="size-4" />} onClick={() => setEditing(true)}>
          Edit
        </Button>
        <Button
          size="sm"
          variant="ghost"
          icon={<X aria-hidden className="size-4" />}
          onClick={() => void act(`/suggestions/${suggestion.id}`, "DELETE")}
        >
          Dismiss
        </Button>
      </div>
    </article>
  );
}

function useIsHost(): boolean {
  const { localParticipant } = useLocalParticipant();
  return isHostRole(useRole(localParticipant));
}

function OutcomeRow({ data, outcome }: { data: ActivitiesData; outcome: Outcome }) {
  const act = useActivityAction();
  const host = useIsHost();
  const { localParticipant } = useLocalParticipant();
  const [editing, setEditing] = useState(false);
  const mine = outcome.confirmedByName === localParticipant.name;

  if (editing) {
    return (
      <OutcomeForm
        label="Edit item"
        initial={outcome}
        submitLabel="Save"
        onCancel={() => setEditing(false)}
        onSubmit={async (draft) => {
          const done = await act(`/outcomes/${outcome.id}`, "PATCH", draft);
          if (done) {
            setEditing(false);
          }
          return done;
        }}
      />
    );
  }
  return (
    <article data-testid="outcome" className="flex items-start gap-2 rounded-card border border-line p-3">
      <Check aria-hidden className="mt-0.5 size-4 shrink-0 text-teal" />
      <div className="min-w-0 flex-1">
        <p className="break-words text-14">{outcome.text}</p>
        <p className={cn("text-12 text-muted")}>
          {kindLabel[outcome.kind]}
          {outcome.owner ? ` · ${outcome.owner}` : ""} · {into(data, outcome.at)}
        </p>
      </div>
      {host || mine ? (
        <span className="flex shrink-0">
          <Button size="sm" variant="ghost" aria-label={`Edit ${outcome.text}`} icon={<Pencil aria-hidden className="size-4" />} onClick={() => setEditing(true)} />
          <Button
            size="sm"
            variant="ghost"
            aria-label={`Remove ${outcome.text}`}
            icon={<Trash2 aria-hidden className="size-4" />}
            onClick={() => void act(`/outcomes/${outcome.id}`, "DELETE")}
          />
        </span>
      ) : null}
    </article>
  );
}

function MomentRow({ data, moment }: { data: ActivitiesData; moment: Moment }) {
  const act = useActivityAction();
  const host = useIsHost();
  return (
    <article data-testid="moment" className="flex items-center gap-2 rounded-card border border-line px-3 py-1.5">
      <Bookmark aria-hidden className="size-4 shrink-0 text-accent-text" />
      <p className="min-w-0 flex-1 text-14">
        <span className="font-mono text-13">
          {into(data, moment.startedAt)} to {into(data, moment.endedAt)}
        </span>
        <span className="block text-12 text-muted">Saved by {moment.mine ? "you" : moment.savedByName}</span>
      </p>
      {host || moment.mine ? (
        <Button
          size="sm"
          variant="ghost"
          aria-label={`Remove moment at ${into(data, moment.startedAt)}`}
          icon={<Trash2 aria-hidden className="size-4" />}
          onClick={() => void act(`/moments/${moment.id}`, "DELETE")}
        />
      ) : null}
    </article>
  );
}
