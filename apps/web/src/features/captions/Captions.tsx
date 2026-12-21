import { useDataChannel, useRemoteParticipants } from "@livekit/components-react";
import { CaptionMessage, DATA_TOPICS, type CaptionPlacement } from "@lumio/shared";
import { cn } from "@lumio/ui";
import { GripHorizontal } from "lucide-react";
import { useCallback, useEffect, useRef, useState, type ReactNode } from "react";
import { useDrag } from "@/features/panels/use-drag";
import { usePreferences } from "@/features/preferences/store";
import { useRoomState } from "@/features/recording/room-state";
import { useCaptions, type CaptionSize } from "./caption-store";

const decoder = new TextDecoder();

const sizes: Record<CaptionSize, string> = { small: "text-14", medium: "text-18", large: "text-22" };

/** The transcription agent is slow to start the first time; after this long something is wrong. */
const AGENT_PATIENCE_MS = 20_000;

/** Collects captions for the whole call. Only the transcription agent is believed. */
export function useCaptionChannel(): void {
  const add = useCaptions((state) => state.add);
  const clear = useCaptions((state) => state.clear);
  useEffect(() => clear, [clear]);
  useDataChannel(DATA_TOPICS.caption, (message) => {
    if (!message.from?.isAgent) {
      return;
    }
    try {
      const parsed = CaptionMessage.safeParse(JSON.parse(decoder.decode(message.payload)));
      if (parsed.success) {
        add(parsed.data);
      }
    } catch {
      // Ignore malformed packets.
    }
  });
}

/** Live captions over the stage, in their own strip below it, or floating where this person dragged them. */
export function Captions() {
  const { transcription } = useRoomState();
  const visible = useCaptions((state) => state.visible);
  const placement = usePreferences((state) => state.preferences.panel.captions);
  if (!transcription || !visible) {
    return null;
  }
  return placement === "float" ? (
    <FloatingCaptions>
      <CaptionBox placement="float" />
    </FloatingCaptions>
  ) : (
    <CaptionBox placement={placement} />
  );
}

const FLOAT_WIDTH = 520;

function FloatingCaptions({ children }: { children: ReactNode }) {
  const stored = usePreferences((state) => state.preferences.panel.captionsAt);
  const [draft, setDraft] = useState<{ x: number; y: number } | null>(null);
  const start = useRef(stored);
  const latest = useRef(stored);

  const clamp = (point: { x: number; y: number }) => ({
    x: Math.max(8, Math.min(point.x, window.innerWidth - Math.min(FLOAT_WIDTH, window.innerWidth - 16) - 8)),
    y: Math.max(8, Math.min(point.y, window.innerHeight - 96)),
  });
  const begin = useCallback(() => {
    start.current = clamp(usePreferences.getState().preferences.panel.captionsAt);
    latest.current = start.current;
  }, []);
  const move = useCallback((delta: { x: number; y: number }) => {
    latest.current = clamp({ x: start.current.x + delta.x, y: start.current.y + delta.y });
    setDraft(latest.current);
  }, []);
  const end = useCallback(() => {
    const { preferences, update } = usePreferences.getState();
    setDraft(null);
    update({ panel: { ...preferences.panel, captionsAt: latest.current } });
  }, []);
  const drag = useDrag(begin, move, end);
  const at = clamp(draft ?? stored);

  return (
    <div className="fixed z-20 flex flex-col" style={{ left: at.x, top: at.y, width: `min(${FLOAT_WIDTH}px, calc(100vw - 16px))` }}>
      <button
        type="button"
        aria-label="Move captions. Use the arrow keys."
        {...drag}
        className="flex min-h-9 cursor-move touch-none items-center justify-center self-center rounded-t-card bg-chip px-6 text-muted"
      >
        <GripHorizontal aria-hidden className="size-4" />
      </button>
      {children}
    </div>
  );
}

function CaptionBox({ placement }: { placement: CaptionPlacement }) {
  const lines = useCaptions((state) => state.lines);
  const size = useCaptions((state) => state.size);
  const listening = useRemoteParticipants().some((participant) => participant.isAgent);
  const [late, setLate] = useState(false);

  useEffect(() => {
    if (listening) {
      setLate(false);
      return;
    }
    const timer = window.setTimeout(() => setLate(true), AGENT_PATIENCE_MS);
    return () => window.clearTimeout(timer);
  }, [listening]);

  const status = listening ? null : late ? "Transcription is not responding. Ask the host to turn it off and on again." : "Starting captions…";

  return (
    // Not announced by screen readers: a running commentary would talk over the people speaking.
    <section
      aria-label="Captions"
      aria-live="off"
      className={cn(
        "flex justify-center",
        placement === "below" && "min-h-16 shrink-0 items-end px-3",
        placement === "over" && "pointer-events-none absolute inset-x-0 bottom-3 z-10 px-3",
      )}
    >
      {status || lines.length > 0 ? (
        <div className={cn("flex w-full max-w-3xl flex-col gap-1 rounded-card bg-chip px-4 py-2.5", sizes[size])}>
          {status ? <p className="text-muted">{status}</p> : null}
          {lines.map((line) => (
            <p key={line.id} className="lumio-fade break-words leading-snug">
              <span className="font-semibold text-accent-text">{line.speakerName}: </span>
              {line.text}
            </p>
          ))}
        </div>
      ) : null}
    </section>
  );
}
