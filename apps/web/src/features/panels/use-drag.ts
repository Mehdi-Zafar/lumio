import { useCallback, type KeyboardEvent, type PointerEvent as ReactPointerEvent } from "react";

/** How far one arrow key press moves something. */
export const STEP = 16;

type Delta = { x: number; y: number };

/**
 * Dragging with a pointer or with the arrow keys. `move` gets the distance from where the drag began;
 * `end` is called once when it finishes, which is the time to save.
 */
export function useDrag(begin: () => void, move: (delta: Delta) => void, end: () => void) {
  const onPointerDown = useCallback(
    (event: ReactPointerEvent) => {
      if (event.button !== 0) {
        return;
      }
      event.preventDefault();
      const start = { x: event.clientX, y: event.clientY };
      begin();
      const onMove = (next: PointerEvent) => move({ x: next.clientX - start.x, y: next.clientY - start.y });
      const onUp = () => {
        window.removeEventListener("pointermove", onMove);
        window.removeEventListener("pointerup", onUp);
        window.removeEventListener("pointercancel", onUp);
        end();
      };
      window.addEventListener("pointermove", onMove);
      window.addEventListener("pointerup", onUp);
      window.addEventListener("pointercancel", onUp);
    },
    [begin, move, end],
  );

  const onKeyDown = useCallback(
    (event: KeyboardEvent) => {
      const step: Record<string, Delta> = {
        ArrowLeft: { x: -STEP, y: 0 },
        ArrowRight: { x: STEP, y: 0 },
        ArrowUp: { x: 0, y: -STEP },
        ArrowDown: { x: 0, y: STEP },
      };
      const delta = step[event.key];
      if (!delta) {
        return;
      }
      event.preventDefault();
      begin();
      move(delta);
      end();
    },
    [begin, move, end],
  );

  return { onPointerDown, onKeyDown };
}
