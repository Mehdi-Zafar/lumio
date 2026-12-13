import { cn } from "@lumio/ui";
import { Captions, CaptionsOff } from "lucide-react";
import { useCaptions } from "@/features/captions/caption-store";
import { useRoomState } from "./room-state";

/** Always visible while the call is recorded or transcribed; the captions button is each person's own. */
export function StatusPills() {
  const { recording, transcription } = useRoomState();
  const visible = useCaptions((state) => state.visible);
  const setVisible = useCaptions((state) => state.setVisible);
  return (
    <>
      {recording ? (
        <span role="status" className="flex min-h-7 items-center gap-2 rounded-full bg-danger px-3 text-13 font-semibold text-on-danger">
          <span aria-hidden className="size-2 rounded-full bg-on-danger" />
          <span className="hidden sm:inline">Recording</span>
          <span className="sm:hidden">Rec</span>
        </span>
      ) : null}
      {transcription ? (
        <button
          type="button"
          aria-pressed={visible}
          aria-label={visible ? "Transcribing. Hide captions" : "Transcribing. Show captions"}
          onClick={() => setVisible(!visible)}
          className={cn(
            "flex min-h-11 items-center gap-2 rounded-control px-3 text-13 font-semibold transition-colors transition-lumio",
            visible ? "bg-raised text-teal" : "text-muted hover:bg-raised",
          )}
        >
          {visible ? <Captions aria-hidden className="size-4" /> : <CaptionsOff aria-hidden className="size-4" />}
          <span className="hidden sm:inline">Transcribing</span>
        </button>
      ) : null}
    </>
  );
}
