import { useLocalParticipant, useRoomContext } from "@livekit/components-react";
import { Button, cn } from "@lumio/ui";
import { Mic, MicOff, PhoneOff, Video, VideoOff } from "lucide-react";
import { useState, type ReactNode } from "react";
import { announce } from "@/lib/announce";

type Props = { hidden: boolean };

/** Floating, centered control dock. It fades when idle and comes back on movement or keyboard focus. */
export function Dock({ hidden }: Props) {
  const room = useRoomContext();
  const { isMicrophoneEnabled, isCameraEnabled, localParticipant } = useLocalParticipant();
  const [busy, setBusy] = useState<"mic" | "camera" | null>(null);
  const [problem, setProblem] = useState<string | null>(null);

  async function toggle(kind: "mic" | "camera") {
    setBusy(kind);
    setProblem(null);
    try {
      if (kind === "mic") {
        await localParticipant.setMicrophoneEnabled(!isMicrophoneEnabled);
        announce(isMicrophoneEnabled ? "Microphone muted" : "Microphone on");
      } else {
        await localParticipant.setCameraEnabled(!isCameraEnabled);
        announce(isCameraEnabled ? "Camera off" : "Camera on");
      }
    } catch {
      setProblem(kind === "mic" ? "Your microphone could not start." : "Your camera could not start.");
    } finally {
      setBusy(null);
    }
  }

  return (
    <div
      className={cn(
        "pointer-events-none fixed inset-x-0 bottom-0 z-30 flex flex-col items-center gap-2 px-3 pb-[max(16px,env(safe-area-inset-bottom))]",
      )}
    >
      {problem ? (
        <p role="alert" className="pointer-events-auto rounded-control bg-surface px-4 py-2 text-14 shadow-float">
          {problem}
        </p>
      ) : null}
      <nav
        aria-label="Call controls"
        data-hidden={hidden || undefined}
        className={cn(
          "pointer-events-auto flex max-w-full items-center gap-2 overflow-x-auto rounded-dock border border-line bg-surface p-3 shadow-float",
          "transition-[opacity,transform] transition-lumio",
          "data-[hidden]:translate-y-4 data-[hidden]:opacity-0 focus-within:translate-y-0 focus-within:opacity-100",
        )}
      >
        <DockButton
          label={isMicrophoneEnabled ? "Mute" : "Unmute"}
          icon={isMicrophoneEnabled ? <Mic aria-hidden className="size-5" /> : <MicOff aria-hidden className="size-5" />}
          active={!isMicrophoneEnabled}
          busy={busy === "mic"}
          onClick={() => void toggle("mic")}
        />
        <DockButton
          label={isCameraEnabled ? "Stop video" : "Start video"}
          icon={isCameraEnabled ? <Video aria-hidden className="size-5" /> : <VideoOff aria-hidden className="size-5" />}
          active={!isCameraEnabled}
          busy={busy === "camera"}
          onClick={() => void toggle("camera")}
        />
        <Button
          variant="danger"
          size="lg"
          icon={<PhoneOff aria-hidden className="size-5" />}
          onClick={() => void room.disconnect()}
        >
          Leave
        </Button>
      </nav>
    </div>
  );
}

function DockButton({
  label,
  icon,
  active,
  busy,
  onClick,
}: {
  label: string;
  icon: ReactNode;
  active?: boolean;
  busy?: boolean;
  onClick: () => void;
}) {
  return (
    <Button
      size="lg"
      icon={icon}
      loading={busy}
      onClick={onClick}
      className={cn("shrink-0", active && "text-danger")}
    >
      <span className="hidden sm:inline">{label}</span>
      <span className="sr-only sm:hidden">{label}</span>
    </Button>
  );
}
