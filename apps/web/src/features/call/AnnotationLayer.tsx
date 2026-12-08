import type { TrackReference } from "@livekit/components-react";
import { cn } from "@lumio/ui";
import { Eraser, PenLine } from "lucide-react";
import { useEffect, useRef, useState, type PointerEvent } from "react";
import { STROKE_LIFETIME_MS, useAnnotations } from "./annotations";

type Rect = { x: number; y: number; width: number; height: number };

/** Where the shared content sits inside a letterboxed (object-contain) tile. */
export function contentRect(boxWidth: number, boxHeight: number, videoWidth: number, videoHeight: number): Rect {
  if (!videoWidth || !videoHeight) {
    return { x: 0, y: 0, width: boxWidth, height: boxHeight };
  }
  const scale = Math.min(boxWidth / videoWidth, boxHeight / videoHeight);
  const width = videoWidth * scale;
  const height = videoHeight * scale;
  return { x: (boxWidth - width) / 2, y: (boxHeight - height) / 2, width, height };
}

/** Drawing layer over a screen share. Everyone in the call sees the strokes; they fade after a few seconds. */
export function AnnotationLayer({ trackRef }: { trackRef: TrackReference }) {
  const trackSid = trackRef.publication.trackSid;
  const canvas = useRef<HTMLCanvasElement>(null);
  const [drawing, setDrawing] = useState(false);
  const current = useRef<{ id: string; points: Array<[number, number]>; lastSent: number } | null>(null);
  const strokes = useAnnotations((state) => state.strokes);
  const send = useAnnotations((state) => state.send);
  const mine = strokes.filter((stroke) => stroke.trackSid === trackSid);

  const dimensions = trackRef.publication.dimensions;

  function rectOf(element: HTMLCanvasElement): Rect {
    return contentRect(element.clientWidth, element.clientHeight, dimensions?.width ?? 0, dimensions?.height ?? 0);
  }

  // Repaint on every change and while strokes are fading.
  useEffect(() => {
    const element = canvas.current;
    if (!element) {
      return;
    }
    let frame = 0;
    const paint = () => {
      const context = element.getContext("2d");
      if (!context) {
        return;
      }
      const ratio = window.devicePixelRatio || 1;
      const width = element.clientWidth;
      const height = element.clientHeight;
      if (element.width !== Math.round(width * ratio) || element.height !== Math.round(height * ratio)) {
        element.width = Math.round(width * ratio);
        element.height = Math.round(height * ratio);
      }
      context.setTransform(ratio, 0, 0, ratio, 0, 0);
      context.clearRect(0, 0, width, height);
      const rect = rectOf(element);
      const accent = getComputedStyle(element).getPropertyValue("--accent").trim() || "currentColor";
      const now = Date.now();
      for (const stroke of mine) {
        const age = stroke.doneAt ? now - stroke.doneAt : 0;
        context.globalAlpha = stroke.doneAt ? Math.max(0, 1 - Math.max(0, age - STROKE_LIFETIME_MS * 0.6) / (STROKE_LIFETIME_MS * 0.4)) : 1;
        context.strokeStyle = accent;
        context.lineWidth = 4;
        context.lineCap = "round";
        context.lineJoin = "round";
        context.beginPath();
        stroke.points.forEach(([x, y], index) => {
          const px = rect.x + x * rect.width;
          const py = rect.y + y * rect.height;
          if (index === 0) {
            context.moveTo(px, py);
          } else {
            context.lineTo(px, py);
          }
        });
        context.stroke();
      }
      if (mine.some((stroke) => stroke.doneAt)) {
        frame = requestAnimationFrame(paint);
      }
    };
    paint();
    return () => cancelAnimationFrame(frame);
  });

  function point(event: PointerEvent<HTMLCanvasElement>): [number, number] {
    const element = event.currentTarget;
    const bounds = element.getBoundingClientRect();
    const rect = rectOf(element);
    const x = (event.clientX - bounds.left - rect.x) / rect.width;
    const y = (event.clientY - bounds.top - rect.y) / rect.height;
    return [Math.min(1, Math.max(0, x)), Math.min(1, Math.max(0, y))];
  }

  function flush(done: boolean) {
    const stroke = current.current;
    if (!stroke || !send) {
      return;
    }
    stroke.lastSent = Date.now();
    send({ kind: "stroke", id: stroke.id, trackSid, points: stroke.points.slice(0, 400), done });
  }

  return (
    <>
      <canvas
        ref={canvas}
        data-testid="annotation-canvas"
        aria-hidden={!drawing}
        aria-label={drawing ? "Drawing area. Drag to draw on the shared screen." : undefined}
        className={cn("absolute inset-0 size-full touch-none", drawing ? "cursor-crosshair" : "pointer-events-none")}
        onPointerDown={(event) => {
          if (!drawing) {
            return;
          }
          event.currentTarget.setPointerCapture(event.pointerId);
          current.current = { id: crypto.randomUUID().slice(0, 12), points: [point(event)], lastSent: 0 };
          flush(false);
        }}
        onPointerMove={(event) => {
          const stroke = current.current;
          if (!drawing || !stroke) {
            return;
          }
          stroke.points.push(point(event));
          if (Date.now() - stroke.lastSent > 50) {
            flush(false);
          }
        }}
        onPointerUp={() => {
          flush(true);
          current.current = null;
        }}
      />
      <div className="absolute left-3 top-3 flex gap-2 opacity-0 transition-opacity transition-lumio focus-within:opacity-100 group-hover:opacity-100 data-[on]:opacity-100" data-on={drawing || undefined}>
        <button
          type="button"
          aria-pressed={drawing}
          onClick={() => setDrawing((on) => !on)}
          className={cn(
            "inline-flex min-h-9 items-center gap-1.5 rounded-[10px] px-3 text-13 font-medium",
            drawing ? "bg-accent text-on-accent" : "bg-chip text-text",
          )}
        >
          <PenLine aria-hidden className="size-4" />
          Annotate
        </button>
        {mine.length > 0 ? (
          <button
            type="button"
            onClick={() => send?.({ kind: "clear", trackSid })}
            className="inline-flex min-h-9 items-center gap-1.5 rounded-[10px] bg-chip px-3 text-13 font-medium text-text"
          >
            <Eraser aria-hidden className="size-4" />
            Clear
          </button>
        ) : null}
      </div>
    </>
  );
}
