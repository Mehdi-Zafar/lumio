import type { TrackReferenceOrPlaceholder } from "@livekit/components-react";
import { cn } from "@lumio/ui";
import { ChevronLeft, ChevronRight } from "lucide-react";
import { useRef, type ReactNode } from "react";
import { usePreferences } from "@/features/preferences/store";
import { useCallUi } from "./call-store";
import { fitGrid } from "./grid-fit";
import { ParticipantTile } from "./ParticipantTile";
import { paginate, tilesPerPage } from "./stage-logic";
import { useElementSize } from "./use-element-size";
import { trackKey, useStage } from "./use-stage";

const GAP = 16;
const ASPECT = { wide: 16 / 9, classic: 4 / 3, square: 1 } as const;

/** The tile shape this person chose, as width over height. */
function useTileAspect(): number {
  return ASPECT[usePreferences((state) => state.preferences.appearance.tile)];
}

export function Stage() {
  const stage = useStage();
  return (
    <div data-testid="stage" data-layout={stage.layout} className="size-full">
      <StageLayout stage={stage} />
    </div>
  );
}

/** A single row of small tiles, shown under the whiteboard. */
export function TileStrip() {
  const stage = useStage();
  const { ref, width } = useElementSize<HTMLDivElement>();
  const perPage = Math.max(2, Math.min(8, Math.floor((width + GAP) / (170 + GAP))));
  return (
    <div ref={ref} data-testid="stage" data-layout="strip" className="size-full">
      <Strip tiles={stage.all} perPage={perPage} direction="row" className="h-full" />
    </div>
  );
}

function StageLayout({ stage }: { stage: ReturnType<typeof useStage> }) {
  switch (stage.layout) {
    case "grid":
      return <GridLayout tiles={stage.all} />;
    case "speaker":
      return <SpeakerLayout main={stage.main} others={stage.others} />;
    case "sidebar":
      return <SidebarLayout main={stage.main} others={stage.others} />;
    case "spotlight":
      return stage.main ? <ParticipantTile trackRef={stage.main} avatarSize="xl" className="size-full" /> : null;
  }
}

function avatarFor(height: number): "md" | "lg" | "xl" {
  return height > 320 ? "xl" : height > 140 ? "lg" : "md";
}

/** Paginated grid: as many tiles as fit at a readable size, the rest on further pages. */
function GridLayout({ tiles }: { tiles: TrackReferenceOrPlaceholder[] }) {
  const { ref, width, height } = useElementSize<HTMLDivElement>();
  const pageIndex = useCallUi((state) => state.page);
  const setPage = useCallUi((state) => state.setPage);
  const aspect = useTileAspect();
  const narrow = width < 640;
  const pageSize = tilesPerPage(width, height - 48, narrow ? 150 : 220, GAP);
  const page = paginate(tiles, pageSize, pageIndex);
  const fit = fitGrid(page.items.length, width, page.pages > 1 ? height - 48 : height, GAP, aspect);

  return (
    <div ref={ref} className="flex size-full min-h-0 flex-col gap-3">
      <Swipe pages={page.pages} page={page.page} onPage={setPage}>
        <div className="flex size-full flex-wrap content-center justify-center" style={{ gap: GAP }}>
          {width > 0
            ? page.items.map((trackRef) => (
                <ParticipantTile
                  key={trackKey(trackRef)}
                  trackRef={trackRef}
                  avatarSize={avatarFor(fit.tileHeight)}
                  style={{ width: fit.tileWidth, height: fit.tileHeight }}
                />
              ))
            : null}
        </div>
      </Swipe>
      <Pager pages={page.pages} page={page.page} onPage={setPage} />
    </div>
  );
}

/** Large main tile with a paginated strip underneath (DESIGN.md: active speaker + 4-tile strip). */
function SpeakerLayout({ main, others }: { main: TrackReferenceOrPlaceholder | null; others: TrackReferenceOrPlaceholder[] }) {
  const { ref, width } = useElementSize<HTMLDivElement>();
  const narrow = width > 0 && width < 640;
  const perPage = narrow ? 3 : Math.max(1, Math.min(6, Math.floor((width + GAP) / (220 + GAP))));
  return (
    <div ref={ref} className="flex size-full min-h-0 flex-col" style={{ gap: GAP }}>
      <div className="min-h-0 flex-1">
        {main ? <ParticipantTile trackRef={main} avatarSize="xl" className="size-full" /> : null}
      </div>
      {others.length > 0 ? (
        <Strip tiles={others} perPage={perPage} direction="row" className={narrow ? "h-24" : "h-[150px]"} />
      ) : null}
    </div>
  );
}

function SidebarLayout({ main, others }: { main: TrackReferenceOrPlaceholder | null; others: TrackReferenceOrPlaceholder[] }) {
  const { ref, height, width } = useElementSize<HTMLDivElement>();
  const narrow = width > 0 && width < 640;
  if (narrow) {
    return <SpeakerLayout main={main} others={others} />;
  }
  const perPage = Math.max(1, Math.floor((height - 48 + GAP) / (140 + GAP)));
  return (
    <div ref={ref} className="flex size-full min-h-0" style={{ gap: GAP }}>
      <div className="min-w-0 flex-1">{main ? <ParticipantTile trackRef={main} avatarSize="xl" className="size-full" /> : null}</div>
      {others.length > 0 ? <Strip tiles={others} perPage={perPage} direction="column" className="w-64" /> : null}
    </div>
  );
}

function Strip({
  tiles,
  perPage,
  direction,
  className,
}: {
  tiles: TrackReferenceOrPlaceholder[];
  perPage: number;
  direction: "row" | "column";
  className?: string;
}) {
  const pageIndex = useCallUi((state) => state.page);
  const setPage = useCallUi((state) => state.setPage);
  const aspect = useTileAspect();
  const page = paginate(tiles, perPage, pageIndex);
  return (
    <div className={cn("flex shrink-0 gap-2", direction === "row" ? "flex-col" : "flex-col", className)}>
      <Swipe pages={page.pages} page={page.page} onPage={setPage}>
        <div
          className={cn("flex size-full min-h-0 justify-center", direction === "row" ? "flex-row" : "flex-col")}
          style={{ gap: GAP }}
        >
          {page.items.map((trackRef) => (
            <ParticipantTile
              key={trackKey(trackRef)}
              trackRef={trackRef}
              compact
              avatarSize="md"
              // Tiles keep their shape, so one or two people do not stretch across the screen.
              className={direction === "row" ? "h-full max-w-[calc((100%-48px)/4)]" : "w-full"}
              style={{ aspectRatio: aspect }}
            />
          ))}
        </div>
      </Swipe>
      <Pager pages={page.pages} page={page.page} onPage={setPage} />
    </div>
  );
}

function Pager({ pages, page, onPage }: { pages: number; page: number; onPage: (page: number) => void }) {
  if (pages <= 1) {
    return null;
  }
  return (
    <nav aria-label="Participant pages" className="flex items-center justify-center gap-2 text-13 text-muted">
      <button
        type="button"
        aria-label="Previous page"
        disabled={page === 0}
        onClick={() => onPage(page - 1)}
        className="grid size-9 place-items-center rounded-[10px] bg-raised text-text disabled:opacity-40"
      >
        <ChevronLeft aria-hidden className="size-4" />
      </button>
      <span aria-live="polite">
        Page {page + 1} of {pages}
      </span>
      <button
        type="button"
        aria-label="Next page"
        disabled={page >= pages - 1}
        onClick={() => onPage(page + 1)}
        className="grid size-9 place-items-center rounded-[10px] bg-raised text-text disabled:opacity-40"
      >
        <ChevronRight aria-hidden className="size-4" />
      </button>
    </nav>
  );
}

/** Horizontal swipe between pages on touch screens. */
function Swipe({ pages, page, onPage, children }: { pages: number; page: number; onPage: (page: number) => void; children: ReactNode }) {
  const start = useRef<{ x: number; y: number } | null>(null);
  return (
    <div
      className="min-h-0 flex-1"
      onTouchStart={(event) => {
        const touch = event.touches[0];
        start.current = touch ? { x: touch.clientX, y: touch.clientY } : null;
      }}
      onTouchEnd={(event) => {
        const touch = event.changedTouches[0];
        const origin = start.current;
        start.current = null;
        if (!touch || !origin || pages <= 1) {
          return;
        }
        const dx = touch.clientX - origin.x;
        const dy = touch.clientY - origin.y;
        if (Math.abs(dx) > 50 && Math.abs(dx) > Math.abs(dy) * 1.5) {
          onPage(Math.min(pages - 1, Math.max(0, page + (dx < 0 ? 1 : -1))));
        }
      }}
    >
      {children}
    </div>
  );
}
