import { Button, Spinner } from "@lumio/ui";
import { X } from "lucide-react";
import { lazy, Suspense } from "react";
import { useCallUi } from "@/features/call/call-store";
import { useSharedDocument } from "@/features/collab/use-shared-document";

// The drawing library is large, so it loads only when someone opens the board.
export const LazyBoard = lazy(() => import("./Board"));

export function BoardLoading() {
  return (
    <p role="status" className="grid size-full place-items-center rounded-tile bg-surface text-14 text-muted">
      <span className="flex items-center gap-3">
        <Spinner /> Opening the whiteboard…
      </span>
    </p>
  );
}

/** The whiteboard on the call's stage. Its heading sits outside the board, so it covers none of its tools. */
export function Whiteboard() {
  const shared = useSharedDocument();
  const setBoard = useCallUi((state) => state.setBoard);
  return (
    <section aria-label="Whiteboard" className="flex size-full min-h-0 flex-col gap-2">
      <header className="flex items-center justify-between gap-3">
        <h2 className="text-14 font-semibold">Whiteboard</h2>
        <Button size="sm" icon={<X aria-hidden className="size-4" />} onClick={() => setBoard(false)}>
          Close whiteboard
        </Button>
      </header>
      <div className="min-h-0 flex-1">
        {shared?.synced ? (
          <Suspense fallback={<BoardLoading />}>
            <LazyBoard doc={shared.doc} />
          </Suspense>
        ) : (
          <BoardLoading />
        )}
      </div>
    </section>
  );
}
