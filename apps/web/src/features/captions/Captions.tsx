import { useDataChannel, useRemoteParticipants } from "@livekit/components-react";
import { CaptionMessage, DATA_TOPICS } from "@lumio/shared";
import { cn } from "@lumio/ui";
import { useEffect, useState } from "react";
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

/** Live captions over the bottom of the stage or in their own strip below it, as this person chose. */
export function Captions() {
  const { transcription } = useRoomState();
  const visible = useCaptions((state) => state.visible);
  const placement = usePreferences((state) => state.preferences.panel.captions);
  if (!transcription || !visible) {
    return null;
  }
  return <CaptionBox below={placement === "below"} />;
}

function CaptionBox({ below }: { below: boolean }) {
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
      className={cn("flex justify-center px-3", below ? "min-h-16 shrink-0 items-end" : "pointer-events-none absolute inset-x-0 bottom-3 z-10")}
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
