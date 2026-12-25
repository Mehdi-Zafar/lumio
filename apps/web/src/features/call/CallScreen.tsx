import { RoomAudioRenderer, RoomContext, useAudioPlayback, useLocalParticipant, useRoomContext } from "@livekit/components-react";
import { isHostRole, type JoinResponse } from "@lumio/shared";
import { Button, cn, Spinner } from "@lumio/ui";
import { Lock, Volume2, WifiOff } from "lucide-react";
import { useEffect, useMemo, useRef } from "react";
import { useActivities, useActivityNotices } from "@/features/activities/use-activities";
import { useCatchUp } from "@/features/assistant/catch-up";
import { useLateJoinOffer } from "@/features/assistant/use-late-join-offer";
import { OutgoingCallBanner } from "@/features/calls/OutgoingCallBanner";
import { Captions, useCaptionChannel } from "@/features/captions/Captions";
import { useDoctorMonitor } from "@/features/doctor/use-doctor";
import { useCallBackground } from "@/features/media/use-call-background";
import { platform } from "@/platform";
import { useEncryptionErrors } from "@/features/encryption/use-encryption-errors";
import { useSaveMoment } from "@/features/outcomes/use-moments";
import { SharedDocumentContext, useSharedDocumentConnection } from "@/features/collab/use-shared-document";
import { ConsentNotice } from "@/features/recording/ConsentNotice";
import { useConsent } from "@/features/recording/consent-store";
import type { JoinChoices } from "@/features/prejoin/PreJoin";
import { BreakoutsDialog } from "@/features/side-rooms/BreakoutsDialog";
import { BreakoutInvitation, HuddleInvitation, SideRoomBanner } from "@/features/side-rooms/SideRoomUi";
import { useBreakoutFlow } from "@/features/side-rooms/use-breakouts";
import { SideRoomContext, useSideRoom } from "@/features/side-rooms/use-side-room";
import { useTalkTimeMeter } from "@/features/talk-time/use-talk-time";
import { useBoardChannel } from "@/features/whiteboard/use-board-channel";
import { Whiteboard } from "@/features/whiteboard/Whiteboard";
import { announce } from "@/lib/announce";
import { Toaster } from "@/lib/toast";
import { useAnnotationChannel } from "./annotations";
import { CallContext, CallRoomsContext, useCallInfo, type CallInfo, type CallRooms } from "./call-context";
import { useCallUi } from "./call-store";
import { Dock } from "./Dock";
import { Panels, useMeetingChatNotices } from "./SidePanel";
import { Stage, TileStrip } from "./Stage";
import { useCallCommands } from "./use-call-commands";
import { useReactionReceiver } from "./use-reactions";
import { TopBar } from "./TopBar";
import { useDeviceGuard, useHostMuteNotice, useReconnecting } from "./use-call-health";
import { useCallRoom, type CallEnd } from "./use-call-room";
import { useDockPosition } from "./use-dock-position";
import { useIdle } from "./use-idle";
import { useLobby } from "./use-lobby";
import { useLocalControls } from "./use-local-controls";
import { HandQueueContext, useHandQueueValue, useRole, useRoomParticipants } from "./use-participant-state";
import { useCallShortcuts } from "./use-shortcuts";
import { useCallActive } from "./call-active";
import { DesktopCallShell } from "./use-desktop-shell";
import { useWakeLock } from "./use-wake-lock";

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
      encryptionKey: choices.encryptionKey,
    }),
    [join.meeting.code, join.meeting.id, join.meeting.title, join.conversationId, callId, choices.encryptionKey],
  );
  const rooms = useMemo<CallRooms>(() => ({ main: room, voice: room }), [room]);

  useEffect(() => {
    useCallUi.getState().reset();
    useConsent.getState().reset();
    useCatchUp.getState().reset();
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
      <CallRoomsContext.Provider value={rooms}>
        <CallContext.Provider value={info}>
          {status.phase === "connecting" ? (
            <div className="flex h-dvh flex-col gap-4 overflow-hidden pad-screen">
              <TopBar title={info.title} connecting />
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
      </CallRoomsContext.Provider>
    </RoomContext.Provider>
  );
}

/** The connected call: every hook here can rely on a live room. */
function InCall() {
  const { title, code, callId, encryptionKey } = useCallInfo();
  const main = useRoomContext();
  const participants = useRoomParticipants();
  const hands = useHandQueueValue(participants);
  const { localParticipant } = useLocalParticipant();
  const role = useRole(localParticipant);
  const isHost = isHostRole(role);
  const waiting = useLobby(isHost);
  const idle = useIdle(3500);
  const panel = useCallUi((state) => state.panel);
  const dockPosition = useDockPosition();
  const board = useCallUi((state) => state.board);
  const breakoutsDialog = useCallUi((state) => state.breakoutsDialog);
  const setBreakoutsDialog = useCallUi((state) => state.setBreakoutsDialog);
  const reconnecting = useReconnecting();

  const side = useSideRoom(main, code, encryptionKey);
  const breakoutRoom = side.active?.ref.kind === "breakout" ? side.active : null;
  // What fills the stage and takes the camera, and where the microphone goes.
  const media = breakoutRoom?.room ?? main;
  const voice = side.active?.room ?? main;
  const rooms = useMemo<CallRooms>(() => ({ main, voice }), [main, voice]);
  const breakouts = useBreakoutFlow(localParticipant.identity, isHost, side);
  const notices = useActivityNotices(() => {
    // Nobody is coming: do not leave the host sitting alone in an empty huddle.
    if (side.active?.ref.kind === "huddle" && side.active.room.remoteParticipants.size === 0) {
      void side.leave();
    }
  });
  const sessionId = useActivities().data?.sessionId;
  const shared = useSharedDocumentConnection(sessionId);

  useMeetingChatNotices();
  useHostMuteNotice();
  useDeviceGuard();
  useCaptionChannel();
  useBoardChannel();
  useTalkTimeMeter(voice);
  useDoctorMonitor(main);
  useLateJoinOffer();
  useWakeLock();
  useCallActive();
  const encryptionFailed = useEncryptionErrors(main);

  const roomName = breakouts.breakouts?.rooms.find((room) => room.id === breakoutRoom?.ref.id)?.name ?? null;

  return (
    <HandQueueContext.Provider value={hands}>
      <SideRoomContext.Provider value={side}>
        <CallRoomsContext.Provider value={rooms}>
          <SharedDocumentContext.Provider value={shared}>
            <div className={cn("flex h-dvh flex-col gap-4 overflow-hidden pad-screen", ROOM_FOR_DOCK[dockPosition])}>
              <TopBar title={title} />
              {reconnecting ? <ReconnectingBanner /> : null}
              {encryptionFailed ? <EncryptionBanner /> : null}
              {callId ? <OutgoingCallBanner callId={callId} /> : null}
              <SideRoomBanner roomName={roomName} />
              <div className="flex min-h-0 flex-1 gap-4">
                <main className="relative flex min-h-0 min-w-0 flex-1 flex-col gap-3" aria-label="Meeting stage">
                  {board ? (
                    <div className="min-h-0 flex-1">
                      <Whiteboard />
                    </div>
                  ) : null}
                  {/* Remounted on moving between rooms, so nothing carries over from the other one. */}
                  <RoomContext.Provider value={media} key={breakoutRoom?.ref.id ?? "main"}>
                    <AnnotationChannel />
                    <div className={board ? "h-24 shrink-0" : "min-h-0 flex-1"}>{board ? <TileStrip /> : <Stage />}</div>
                  </RoomContext.Provider>
                  {breakoutRoom ? null : <Captions />}
                </main>
                <Panels waiting={waiting} isHost={isHost} />
              </div>
              <AudioUnlock />
              <ConsentNotice />
              {/* The meeting is silent in a breakout room and quiet during a huddle. */}
              <RoomAudioRenderer muted={breakoutRoom !== null} volume={side.active?.ref.kind === "huddle" ? 0.25 : 1} />
              {side.active ? <RoomAudioRenderer room={side.active.room} /> : null}
              <RoomContext.Provider value={media} key={`dock-${breakoutRoom?.ref.id ?? "main"}`}>
                <CallDock hidden={idle && panel === null} />
              </RoomContext.Provider>
              <BreakoutInvitation room={breakouts.invitation} onDismiss={breakouts.dismiss} />
              <HuddleInvitation invite={notices.invite} onDone={notices.clearInvite} />
              {isHost ? <BreakoutsDialog open={breakoutsDialog} onOpenChange={setBreakoutsDialog} /> : null}
            </div>
          </SharedDocumentContext.Provider>
        </CallRoomsContext.Provider>
      </SideRoomContext.Provider>
    </HandQueueContext.Provider>
  );
}

/** Screen-share drawings travel in whichever room is on the stage. */
function AnnotationChannel() {
  const { localParticipant } = useLocalParticipant();
  useAnnotationChannel(localParticipant.identity);
  return null;
}

/** The dock with the local controls (they need the hand queue) and their keyboard shortcuts. */
function CallDock({ hidden }: { hidden: boolean }) {
  const controls = useLocalControls();
  const saveMoment = useSaveMoment();
  useCallShortcuts(controls, saveMoment);
  useCallCommands(controls);
  useReactionReceiver();
  useCallBackground();
  return (
    <>
      {platform().kind === "desktop" ? <DesktopCallShell controls={controls} /> : null}
      <Dock hidden={hidden} controls={controls} />
    </>
  );
}

/** Space the floating dock needs on whichever edge it is. */
const ROOM_FOR_DOCK = { bottom: "pb-28", top: "pt-24", left: "pl-28", right: "pr-28" } as const;

function EncryptionBanner() {
  return (
    <div role="alert" className="flex items-center justify-center gap-3 rounded-card border border-danger bg-surface px-4 py-2.5 text-14">
      <Lock aria-hidden className="size-4 shrink-0 text-danger" />
      <span>Some audio or video cannot be decrypted. Someone may have joined with a different key: check the invite link.</span>
    </div>
  );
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
