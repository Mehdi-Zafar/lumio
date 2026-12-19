import { useConnectionQualityIndicator, useConnectionState, useLocalParticipant } from "@livekit/components-react";
import { Button, cn } from "@lumio/ui";
import { ConnectionQuality, ConnectionState } from "livekit-client";
import { Check, Link2 } from "lucide-react";
import { useState } from "react";
import { AgendaPill } from "@/features/activities/AgendaPill";
import { StatusPills } from "@/features/recording/StatusPills";
import { announce } from "@/lib/announce";
import { platform } from "@/platform";
import { useCallInfo } from "./call-context";
import { useCallUi } from "./call-store";
import { inviteLink } from "./meeting-actions";

/** `connecting` hides what needs the call's data, which is not loaded until the room is joined. */
export function TopBar({ title, connecting = false }: { title: string; connecting?: boolean }) {
  return (
    <header className="flex min-h-11 items-center justify-between gap-4">
      <div className="flex min-w-0 items-center gap-4">
        <span className="font-display text-22 text-accent-text">Lumio</span>
        <h1 className="truncate font-display text-18 font-semibold">{title}</h1>
      </div>
      <div className="flex shrink-0 items-center gap-2 sm:gap-4">
        {connecting ? null : <AgendaPill />}
        <StatusPills />
        <ConnectionStatus />
        <CopyInvite />
      </div>
    </header>
  );
}

function ConnectionStatus() {
  const state = useConnectionState();
  const { localParticipant } = useLocalParticipant();
  const { quality } = useConnectionQualityIndicator({ participant: localParticipant });

  if (state === ConnectionState.Reconnecting || state === ConnectionState.SignalReconnecting) {
    return (
      <span role="status" className="text-14 font-semibold text-accent-text">
        Reconnecting…
      </span>
    );
  }
  if (state !== ConnectionState.Connected) {
    return (
      <span role="status" className="text-14 text-muted">
        Connecting…
      </span>
    );
  }
  const display = describeQuality(quality);
  return (
    <button
      type="button"
      title="Open the connection doctor"
      onClick={() => useCallUi.getState().setDialog("doctor")}
      className={cn("min-h-11 rounded-control px-2 text-14 font-semibold hover:bg-raised", display.tone)}
    >
      {display.text}
    </button>
  );
}

export function describeQuality(quality: ConnectionQuality): { text: string; tone: string } {
  switch (quality) {
    case ConnectionQuality.Excellent:
    case ConnectionQuality.Good:
      return { text: "Connection good", tone: "text-teal" };
    case ConnectionQuality.Poor:
      return { text: "Connection poor", tone: "text-accent-text" };
    case ConnectionQuality.Lost:
      return { text: "Connection lost", tone: "text-danger" };
    default:
      return { text: "Connected", tone: "text-muted" };
  }
}

function CopyInvite() {
  const { code, encryptionKey } = useCallInfo();
  const [copied, setCopied] = useState(false);
  return (
    <Button
      size="sm"
      variant="ghost"
      aria-label={copied ? "Copied" : "Copy invite link"}
      icon={copied ? <Check aria-hidden className="size-4" /> : <Link2 aria-hidden className="size-4" />}
      onClick={() => {
        void platform()
          .copyText(inviteLink(code, encryptionKey))
          .then(() => {
            setCopied(true);
            announce("Invite link copied");
            window.setTimeout(() => setCopied(false), 2000);
          });
      }}
    >
      <span className="hidden sm:inline">{copied ? "Copied" : "Copy invite link"}</span>
    </Button>
  );
}
