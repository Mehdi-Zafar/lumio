import { RoomAudioRenderer, RoomContext, useAudioPlayback } from "@livekit/components-react";
import type { JoinResponse } from "@lumio/shared";
import { Button, Spinner } from "@lumio/ui";
import { Volume2 } from "lucide-react";
import { useEffect, useRef } from "react";
import type { JoinChoices } from "@/features/prejoin/PreJoin";
import { announce } from "@/lib/announce";
import { Dock } from "./Dock";
import { Stage } from "./Stage";
import { TopBar } from "./TopBar";
import { useCallRoom, type CallEnd } from "./use-call-room";
import { useIdle } from "./use-idle";

type Props = { join: JoinResponse; choices: JoinChoices; onEnd: (end: CallEnd) => void };

export function CallScreen({ join, choices, onEnd }: Props) {
  const { room, status } = useCallRoom(join, choices);
  const idle = useIdle(3500);
  const reported = useRef(false);

  useEffect(() => {
    if (status.phase === "ended" && !reported.current) {
      reported.current = true;
      onEnd(status.end);
    }
    if (status.phase === "connected") {
      announce(`Joined ${join.meeting.title}`);
    }
  }, [status, onEnd, join.meeting.title]);

  return (
    <RoomContext.Provider value={room}>
      <div className="flex h-dvh flex-col gap-4 overflow-hidden pad-screen pb-28">
        <TopBar title={join.meeting.title} code={join.meeting.code} />
        <main className="relative min-h-0 flex-1" aria-label="Meeting stage">
          {status.phase === "connecting" ? (
            <div role="status" className="grid size-full place-items-center rounded-tile bg-surface">
              <span className="flex items-center gap-3 text-16 text-muted">
                <Spinner /> Joining {join.meeting.title}…
              </span>
            </div>
          ) : (
            <Stage />
          )}
        </main>
        <AudioUnlock />
        <RoomAudioRenderer />
        <Dock hidden={idle} />
      </div>
    </RoomContext.Provider>
  );
}

/** Browsers may block audio until the user interacts; offer a one-click unlock when that happens. */
function AudioUnlock() {
  const { canPlayAudio, startAudio } = useAudioPlayback();
  if (canPlayAudio) {
    return null;
  }
  return (
    <div className="fixed inset-x-0 top-20 z-40 flex justify-center px-4">
      <Button variant="accent" icon={<Volume2 aria-hidden className="size-5" />} onClick={() => void startAudio()}>
        Click to hear the meeting
      </Button>
    </div>
  );
}
