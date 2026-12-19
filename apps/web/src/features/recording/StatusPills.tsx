import { cn } from "@lumio/ui";
import { Captions, CaptionsOff, Lock, Sparkles } from "lucide-react";
import { Popover } from "radix-ui";
import { useCallInfo } from "@/features/call/call-context";
import { useCaptions } from "@/features/captions/caption-store";
import { useRoomState } from "./room-state";

/**
 * Always visible while the call is recorded, transcribed or read by the assistant, or is encrypted; the captions
 * button is each person's own.
 */
export function StatusPills() {
  const { recording, transcription, assistant } = useRoomState();
  const { encryptionKey } = useCallInfo();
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
      {assistant ? (
        <span role="status" className="flex min-h-7 items-center gap-1.5 rounded-full border border-accent px-3 text-13 font-semibold">
          <Sparkles aria-hidden className="size-4 text-accent-text" />
          <span className="hidden sm:inline">AI assistant on</span>
          <span className="sm:hidden">AI</span>
        </span>
      ) : null}
      {encryptionKey !== null ? <EncryptedPill /> : null}
    </>
  );
}

function EncryptedPill() {
  return (
    <Popover.Root>
      <Popover.Trigger asChild>
        <button
          type="button"
          aria-label="Encrypted. What this covers"
          className="flex min-h-11 items-center gap-2 rounded-control px-3 text-13 font-semibold text-teal hover:bg-raised"
        >
          <Lock aria-hidden className="size-4" />
          <span className="hidden sm:inline">Encrypted</span>
        </button>
      </Popover.Trigger>
      <Popover.Portal>
        <Popover.Content
          sideOffset={8}
          collisionPadding={12}
          aria-label="About encryption"
          className="lumio-fade z-40 flex w-80 max-w-[calc(100vw-24px)] flex-col gap-2 rounded-card border border-line bg-surface p-4 text-13 text-text shadow-float"
        >
          <p className="font-semibold">End-to-end encrypted</p>
          <p>Voices, video, shared screens, reactions and screen drawings can only be read by people who have the meeting's key.</p>
          <p className="text-muted">
            Not covered: chat, files, notes, the whiteboard, polls, questions, the agenda and names. The server stores those as
            usual. Recording, transcription and the AI assistant are unavailable.
          </p>
        </Popover.Content>
      </Popover.Portal>
    </Popover.Root>
  );
}
