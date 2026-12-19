import { Button, Dialog, DialogClose, Spinner } from "@lumio/ui";
import { CircleCheck, TriangleAlert } from "lucide-react";
import { useCallUi } from "@/features/call/call-store";
import { FIX_LABELS, type FixId } from "./diagnose";
import { useDoctor } from "./use-doctor";

/** Plain-language diagnosis of this person's connection, with one-click fixes that can be undone. */
export function ConnectionDoctor() {
  const open = useCallUi((state) => state.dialog === "doctor");
  const setDialog = useCallUi((state) => state.setDialog);
  return (
    <Dialog open={open} onOpenChange={(next) => setDialog(next ? "doctor" : null)} title="Connection doctor">
      {open ? <Diagnosis /> : null}
      <DialogClose asChild>
        <Button variant="accent" className="self-end">
          Done
        </Button>
      </DialogClose>
    </Dialog>
  );
}

function Diagnosis() {
  const problems = useDoctor((state) => state.problems);
  const applied = useDoctor((state) => state.applied);
  const apply = useDoctor((state) => state.apply);
  const undo = useDoctor((state) => state.undo);
  return (
    <div className="flex flex-col gap-4" aria-live="polite">
      {problems === null ? (
        <p role="status" className="flex items-center gap-3 text-14 text-muted">
          <Spinner /> Checking your connection…
        </p>
      ) : problems.length === 0 ? (
        <p className="flex items-center gap-3 rounded-card border border-teal p-3 text-14">
          <CircleCheck aria-hidden className="size-5 shrink-0 text-teal" />
          Your connection looks healthy.
        </p>
      ) : (
        <ul aria-label="Problems" className="flex flex-col gap-3">
          {problems.map((problem) => (
            <li key={problem.id} className="flex flex-col gap-2 rounded-card border border-accent p-3">
              <p className="flex items-center gap-2 text-14 font-semibold">
                <TriangleAlert aria-hidden className="size-5 shrink-0 text-accent-text" />
                {problem.title}
              </p>
              <p className="text-14 text-muted">{problem.detail}</p>
              {problem.fixes.length > 0 ? (
                <div className="flex flex-wrap gap-2">
                  {problem.fixes.map((fix) => (
                    <Button key={fix} size="sm" variant="accent" onClick={() => void apply(fix)}>
                      {FIX_LABELS[fix].apply}
                    </Button>
                  ))}
                </div>
              ) : null}
            </li>
          ))}
        </ul>
      )}
      {applied.size > 0 ? (
        <section aria-label="Changes in force" className="flex flex-col gap-2">
          <h3 className="text-12 font-semibold uppercase tracking-wide text-muted">Changes in force</h3>
          <div className="flex flex-wrap gap-2">
            {[...applied].map((fix: FixId) => (
              <Button key={fix} size="sm" variant="outline" onClick={() => void undo(fix)}>
                {FIX_LABELS[fix].undo}
              </Button>
            ))}
          </div>
        </section>
      ) : null}
    </div>
  );
}
