import type { FloatRect } from "@lumio/shared";
import { Button } from "@lumio/ui";
import { GripHorizontal, PanelRightClose, X } from "lucide-react";
import { useCallback, useEffect, useRef, useState, type ReactNode } from "react";
import { usePreferences } from "@/features/preferences/store";
import { clampRect } from "./geometry";
import { useDrag } from "./use-drag";

const viewport = () => ({ width: window.innerWidth, height: window.innerHeight });

/** A panel in its own window over the call: drag its title to move it and its corner to resize it. */
export function FloatingPanel({
  title,
  onDock,
  onClose,
  children,
}: {
  title: string;
  onDock: () => void;
  onClose: () => void;
  children: ReactNode;
}) {
  const stored = usePreferences((state) => state.preferences.panel.float);
  const [draft, setDraft] = useState<FloatRect | null>(null);
  const [screen, setScreen] = useState(viewport);
  const start = useRef(stored);
  const latest = useRef(stored);

  useEffect(() => {
    const onResize = () => setScreen(viewport());
    window.addEventListener("resize", onResize);
    return () => window.removeEventListener("resize", onResize);
  }, []);

  const begin = useCallback(() => {
    start.current = clampRect(usePreferences.getState().preferences.panel.float, viewport());
    latest.current = start.current;
  }, []);
  const end = useCallback(() => {
    const { preferences, update } = usePreferences.getState();
    setDraft(null);
    update({ panel: { ...preferences.panel, float: latest.current } });
  }, []);
  const change = useCallback((next: FloatRect) => {
    latest.current = clampRect(next, viewport());
    setDraft(latest.current);
  }, []);
  const movePosition = useCallback(
    (delta: { x: number; y: number }) =>
      change({ ...start.current, x: Math.max(0, start.current.x + delta.x), y: Math.max(0, start.current.y + delta.y) }),
    [change],
  );
  const moveCorner = useCallback(
    (delta: { x: number; y: number }) =>
      change({
        ...start.current,
        width: Math.max(0, start.current.width + delta.x),
        height: Math.max(0, start.current.height + delta.y),
      }),
    [change],
  );
  const position = useDrag(begin, movePosition, end);
  const corner = useDrag(begin, moveCorner, end);

  const rect = clampRect(draft ?? stored, screen);
  return (
    <section
      aria-label={`${title} window`}
      data-testid="floating-panel"
      className="lumio-pop fixed z-30 flex flex-col overflow-hidden rounded-panel border border-line bg-surface shadow-float"
      style={{ left: rect.x, top: rect.y, width: rect.width, height: rect.height }}
    >
      <header className="flex items-center gap-1 border-b border-line px-2 py-1">
        <button
          type="button"
          aria-label={`Move ${title} window. Use the arrow keys.`}
          {...position}
          className="flex min-h-11 flex-1 cursor-move touch-none items-center gap-2 rounded-control px-2 text-14 font-semibold hover:bg-raised"
        >
          <GripHorizontal aria-hidden className="size-4 text-muted" />
          {title}
        </button>
        <Button variant="ghost" size="sm" aria-label="Dock panel" icon={<PanelRightClose aria-hidden className="size-4" />} onClick={onDock} />
        <Button variant="ghost" size="sm" aria-label={`Close ${title} window`} icon={<X aria-hidden className="size-4" />} onClick={onClose} />
      </header>
      <div className="flex min-h-0 flex-1 flex-col">{children}</div>
      <button
        type="button"
        aria-label={`Resize ${title} window. Use the arrow keys.`}
        {...corner}
        className="absolute bottom-0 right-0 size-5 cursor-nwse-resize touch-none rounded-tl-control border-l border-t border-line bg-raised hover:bg-raised-hover"
      />
    </section>
  );
}
