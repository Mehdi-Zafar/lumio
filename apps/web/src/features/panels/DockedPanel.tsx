import { PANEL_MAX_WIDTH, PANEL_MIN_WIDTH } from "@lumio/shared";
import { cn } from "@lumio/ui";
import { useCallback, useRef, useState, type ReactNode } from "react";
import { usePreferences } from "@/features/preferences/store";
import { useMediaQuery } from "@/lib/use-media-query";
import { resizedWidth } from "./geometry";
import { useDrag } from "./use-drag";

export const WIDE_SCREEN = "(min-width: 1024px)";

/**
 * The panel beside the stage on wide screens, on the side the person chose and resizable from its inner edge.
 * On phones and tablets it is a sheet over the stage.
 */
export function DockedPanel({ children }: { children: ReactNode }) {
  const wide = useMediaQuery(WIDE_SCREEN);
  const panel = usePreferences((state) => state.preferences.panel);
  const [draft, setDraft] = useState<number | null>(null);
  const start = useRef(panel.width);
  const latest = useRef(panel.width);

  const begin = useCallback(() => {
    start.current = usePreferences.getState().preferences.panel.width;
    latest.current = start.current;
  }, []);
  const move = useCallback((delta: { x: number }) => {
    const { side } = usePreferences.getState().preferences.panel;
    latest.current = resizedWidth(start.current, delta.x, side, window.innerWidth);
    setDraft(latest.current);
  }, []);
  const end = useCallback(() => {
    const { preferences, update } = usePreferences.getState();
    setDraft(null);
    update({ panel: { ...preferences.panel, width: latest.current } });
  }, []);
  const drag = useDrag(begin, move, end);

  if (!wide) {
    return <div className="fixed inset-x-2 bottom-24 top-16 z-40 flex sm:left-auto sm:w-[380px]">{children}</div>;
  }
  const width = draft ?? panel.width;
  return (
    <div className={cn("relative flex max-w-[50vw] shrink-0", panel.side === "left" && "order-first")} style={{ width }}>
      <div
        role="separator"
        tabIndex={0}
        aria-orientation="vertical"
        aria-label="Resize panel"
        aria-valuemin={PANEL_MIN_WIDTH}
        aria-valuemax={PANEL_MAX_WIDTH}
        aria-valuenow={width}
        {...drag}
        className={cn(
          "absolute inset-y-8 z-10 w-4 cursor-col-resize touch-none rounded-full",
          "after:mx-auto after:block after:h-full after:w-1 after:rounded-full hover:after:bg-line focus-visible:after:bg-accent",
          panel.side === "left" ? "-right-4" : "-left-4",
        )}
      />
      {children}
    </div>
  );
}
