import { useDataChannel } from "@livekit/components-react";
import { AnnotationMessage, DATA_TOPICS } from "@lumio/shared";
import { useEffect } from "react";
import { create } from "zustand";

export type Stroke = { id: string; trackSid: string; owner: string; points: Array<[number, number]>; done: boolean; doneAt: number | null };

type Sender = (message: AnnotationMessage) => void;

type AnnotationState = {
  strokes: Stroke[];
  send: Sender | null;
  apply: (owner: string, message: AnnotationMessage) => void;
  setSender: (send: Sender | null) => void;
  prune: () => void;
};

/** Finished strokes stay visible this long, then fade away. */
export const STROKE_LIFETIME_MS = 6000;

export const useAnnotations = create<AnnotationState>((set) => ({
  strokes: [],
  send: null,
  apply: (owner, message) =>
    set((state) => {
      if (message.kind === "clear") {
        return { strokes: state.strokes.filter((stroke) => stroke.trackSid !== message.trackSid) };
      }
      const others = state.strokes.filter((stroke) => !(stroke.id === message.id && stroke.owner === owner));
      const stroke: Stroke = {
        id: message.id,
        trackSid: message.trackSid,
        owner,
        points: message.points,
        done: message.done,
        doneAt: message.done ? Date.now() : null,
      };
      return { strokes: [...others, stroke] };
    }),
  setSender: (send) => set({ send }),
  prune: () =>
    set((state) => {
      const now = Date.now();
      const kept = state.strokes.filter((stroke) => stroke.doneAt === null || now - stroke.doneAt < STROKE_LIFETIME_MS);
      return kept.length === state.strokes.length ? state : { strokes: kept };
    }),
}));

const encoder = new TextEncoder();
const decoder = new TextDecoder();

/** Mount once per call: receives annotation packets and registers the sender used by AnnotationLayer. */
export function useAnnotationChannel(localIdentity: string): void {
  const apply = useAnnotations((state) => state.apply);
  const setSender = useAnnotations((state) => state.setSender);
  const prune = useAnnotations((state) => state.prune);

  const { send } = useDataChannel(DATA_TOPICS.annotation, (message) => {
    const owner = message.from?.identity;
    if (!owner) {
      return;
    }
    try {
      const parsed = AnnotationMessage.safeParse(JSON.parse(decoder.decode(message.payload)));
      if (parsed.success) {
        apply(owner, parsed.data);
      }
    } catch {
      // Ignore malformed packets.
    }
  });

  useEffect(() => {
    setSender((message) => {
      apply(localIdentity, message);
      void send(encoder.encode(JSON.stringify(message)), { reliable: message.kind === "clear" || message.done });
    });
    const timer = window.setInterval(prune, 500);
    return () => {
      setSender(null);
      window.clearInterval(timer);
    };
  }, [send, apply, setSender, prune, localIdentity]);
}
