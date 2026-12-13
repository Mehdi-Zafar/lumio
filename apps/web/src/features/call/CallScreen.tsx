import { RoomAudioRenderer, RoomContext, useAudioPlayback, useLocalParticipant } from "@livekit/components-react";
import { isHostRole, type JoinResponse } from "@lumio/shared";
import { Button, Spinner } from "@lumio/ui";
import { Volume2, WifiOff } from "lucide-react";
import { useEffect, useMemo, useRef, type ReactNode } from "react";
import { OutgoingCallBanner } from "@/features/calls/OutgoingCallBanner";
import { Captions, useCaptionChannel } from "@/features/captions/Captions";
import { ConsentNotice } from "@/features/recording/ConsentNotice";
import { useConsent } from "@/features/recording/consent-store";
import type { JoinChoices } from "@/features/prejoin/PreJoin";
import { announce } from "@/lib/announce";
import { Toaster } from "@/lib/toast";
import { useMediaQuery } from "@/lib/use-media-query";
import { useAnnotationChannel } from "./annotations";
import { CallContext, useCallInfo, type CallInfo } from "./call-context";
import { useCallUi } from "./call-store";
import { Dock } from "./Dock";
import { SidePanel, useMeetingChatNotices } from "./SidePanel";
import { Stage } from "./Stage";
import { TopBar } from "./TopBar";
import { useDeviceGuard, useHostMuteNotice, useReconnecting } from "./use-call-health";
import { useCallRoom, type CallEnd } from "./use-call-room";
import { useIdle } from "./use-idle";
import { useLobby } from "./use-lobby";
import { useLocalControls } from "./use-local-controls";
import { HandQueueContext, useHandQueueValue, useRole, useRoomParticipants } from "./use-participant-state";
import { useCallShortcuts } from "./use-shortcuts";

type Props = { join: JoinResponse; choices: JoinChoices; callId: string | null; onEnd: (end: CallEnd) => void };

export function CallScreen({ join, choices, callId, onEnd }: Props) {
  const { room, status } = useCallRoom(join, choices);
  const reported = useRef(false);
  const info = useMemo<CallInfo>(
    () => ({
      code: join.meeting.code,
      meetingId: join.meeting.id,
      title: join.meeting.title,
      conversationId: join.conversationId,
      callId,
    }),
    [join.meeting.code, join.meeting.id, join.meeting.title, join.conversationId, callId],
  );

  useEffect(() => {
    useCallUi.getState().reset();
    useConsent.getState().reset();
  }, []);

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
      <CallContext.Provider value={info}>
        {status.phase === "connecting" ? (
          <div className="flex h-dvh flex-col gap-4 overflow-hidden pad-screen">
            <TopBar title={info.title} code={info.code} />
            <div role="status" className="grid flex-1 place-items-center rounded-tile bg-surface">
              <span className="flex items-center gap-3 text-16 text-muted">
                <Spinner /> Joining {info.title}…
              </span>
            </div>
          </div>
        ) : (
          <InCall />
        )}
        <Toaster />
      </CallContext.Provider>
    </RoomContext.Provider>
  );
}

/** The connected call: every hook here can rely on a live room. */
function InCall() {
  const { title, code, callId } = useCallInfo();
  const participants = useRoomParticipants();
  const hands = useHandQueueValue(participants);
  const { localParticipant } = useLocalParticipant();
  const role = useRole(localParticipant);
  const waiting = useLobby(isHostRole(role));
  const idle = useIdle(3500);
  const panel = useCallUi((state) => state.panel);
  const reconnecting = useReconnecting();

  useAnnotationChannel(localParticipant.identity);
  useMeetingChatNotices();
  useHostMuteNotice();
  useDeviceGuard();
  useCaptionChannel();

  return (
    <HandQueueContext.Provider value={hands}>
      <Shortcuts>
        {(controls) => (
          <div className="flex h-dvh flex-col gap-4 overflow-hidden pad-screen pb-28">
            <TopBar title={title} code={code} />
            {reconnecting ? <ReconnectingBanner /> : null}
            {callId ? <OutgoingCallBanner callId={callId} /> : null}
            <div className="flex min-h-0 flex-1 gap-4">
              <main className="relative min-h-0 min-w-0 flex-1" aria-label="Meeting stage">
                <Stage />
                <Captions />
              </main>
              {panel ? (
                <PanelFrame>
                  <SidePanel tab={panel} waiting={waiting} />
                </PanelFrame>
              ) : null}
            </div>
            <AudioUnlock />
            <ConsentNotice />
            <RoomAudioRenderer />
            <Dock hidden={idle && panel === null} controls={controls} />
          </div>
        )}
      </Shortcuts>
    </HandQueueContext.Provider>
  );
}

/** Owns the local controls (they need the hand queue context) and wires keyboard shortcuts to them. */
function Shortcuts({ children }: { children: (controls: ReturnType<typeof useLocalControls>) => ReactNode }) {
  const controls = useLocalControls();
  useCallShortcuts(controls);
  return children(controls);
}

/** 340px side panel on wide screens; a full-height sheet over the stage on phones and tablets. */
function PanelFrame({ children }: { children: ReactNode }) {
  const wide = useMediaQuery("(min-width: 1024px)");
  if (wide) {
    return <div className="flex w-[340px] shrink-0 pb-0">{children}</div>;
  }
  return <div className="fixed inset-x-2 bottom-24 top-16 z-40 flex sm:left-auto sm:w-[380px]">{children}</div>;
}

function ReconnectingBanner() {
  return (
    <div role="status" className="lumio-fade flex items-center justify-center gap-3 rounded-card border border-accent bg-surface px-4 py-2.5 text-14">
      <WifiOff aria-hidden className="size-4 text-accent-text" />
      <span>Connection lost. Reconnecting…</span>
      <Spinner />
    </div>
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
