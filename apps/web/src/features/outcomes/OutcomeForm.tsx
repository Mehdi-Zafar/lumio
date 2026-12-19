import type { OutcomeKind } from "@lumio/shared";
import { Button, cn, TextField } from "@lumio/ui";
import { useState, type FormEvent } from "react";

export type OutcomeDraft = { kind: OutcomeKind; text: string; owner: string | null };

const kinds: Array<{ value: OutcomeKind; label: string }> = [
  { value: "decision", label: "Decision" },
  { value: "task", label: "Task" },
];

/** Writing a decision or task, or correcting one before keeping it. */
export function OutcomeForm({
  label,
  initial,
  submitLabel,
  onSubmit,
  onCancel,
}: {
  label: string;
  initial?: OutcomeDraft;
  submitLabel: string;
  onSubmit: (draft: OutcomeDraft) => Promise<boolean>;
  onCancel?: () => void;
}) {
  const [kind, setKind] = useState<OutcomeKind>(initial?.kind ?? "decision");
  const [text, setText] = useState(initial?.text ?? "");
  const [owner, setOwner] = useState(initial?.owner ?? "");
  const [busy, setBusy] = useState(false);

  async function submit(event: FormEvent) {
    event.preventDefault();
    if (!text.trim()) {
      return;
    }
    setBusy(true);
    const done = await onSubmit({ kind, text: text.trim(), owner: kind === "task" ? owner.trim() || null : null });
    setBusy(false);
    if (done && !initial) {
      setText("");
      setOwner("");
    }
  }

  return (
    <form aria-label={label} onSubmit={(event) => void submit(event)} className="flex flex-col gap-3 rounded-card border border-line p-3">
      <div role="radiogroup" aria-label="Kind" className="flex gap-1">
        {kinds.map((option) => (
          <button
            key={option.value}
            type="button"
            role="radio"
            aria-checked={kind === option.value}
            onClick={() => setKind(option.value)}
            className={cn(
              "min-h-11 flex-1 rounded-control text-13 font-medium",
              kind === option.value ? "bg-accent text-on-accent" : "bg-raised hover:bg-raised-hover",
            )}
          >
            {option.label}
          </button>
        ))}
      </div>
      <TextField
        label={kind === "task" ? "What needs doing" : "What was decided"}
        value={text}
        onChange={(event) => setText(event.target.value)}
        maxLength={300}
        required
      />
      {kind === "task" ? (
        <TextField label="Who will do it (optional)" value={owner} onChange={(event) => setOwner(event.target.value)} maxLength={60} />
      ) : null}
      <div className="flex justify-end gap-2">
        {onCancel ? (
          <Button size="sm" variant="ghost" onClick={onCancel}>
            Cancel
          </Button>
        ) : null}
        <Button type="submit" size="sm" variant="accent" loading={busy}>
          {submitLabel}
        </Button>
      </div>
    </form>
  );
}
