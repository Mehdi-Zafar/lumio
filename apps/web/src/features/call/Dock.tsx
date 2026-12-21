import { useLocalParticipant } from "@livekit/components-react";
import { isHostRole, REACTION_EMOJI, type DockItem, type DockPosition } from "@lumio/shared";
import { Button, cn } from "@lumio/ui";
import {
  BarChart3,
  Bookmark,
  Check,
  Command,
  DoorOpen,
  Hand,
  LayoutGrid,
  ListChecks,
  MessageSquare,
  Mic,
  MicOff,
  MonitorUp,
  MoreHorizontal,
  NotebookPen,
  Palette,
  PenLine,
  PhoneOff,
  Settings2,
  ShieldCheck,
  Smile,
  Sparkles,
  Stethoscope,
  SwitchCamera,
  Target,
  Undo2,
  Users,
  Video,
  VideoOff,
  XCircle,
} from "lucide-react";
import { DropdownMenu, Popover } from "radix-ui";
import { Fragment, useState, type ReactNode } from "react";
import { useCommandStore } from "@/features/commands/store";
import { ConnectionDoctor } from "@/features/doctor/ConnectionDoctor";
import { useSaveMoment } from "@/features/outcomes/use-moments";
import { usePreferences } from "@/features/preferences/store";
import { RecordingMenuItems } from "@/features/recording/RecordingMenuItems";
import { useRoomState } from "@/features/recording/room-state";
import { useSideRooms } from "@/features/side-rooms/use-side-room";
import { useMediaQuery } from "@/lib/use-media-query";
import { useCallInfo, useCallRooms } from "./call-context";
import { useCallUi, type LayoutMode } from "./call-store";
import { DeviceSettingsDialog } from "./DeviceSettingsDialog";
import { LAYOUTS } from "./layouts";
import { endMeetingForAll } from "./meeting-actions";
import { MeetingSettingsDialog } from "./MeetingSettingsDialog";
import { PHONE_SCREEN, useDockPosition } from "./use-dock-position";
import type { useLocalControls } from "./use-local-controls";
import { useRole } from "./use-participant-state";
import { useCameraFlip } from "./use-camera-flip";
import { useSendReaction } from "./use-reactions";

type Controls = ReturnType<typeof useLocalControls>;
type Emoji = (typeof REACTION_EMOJI)[number];
type Side = "top" | "bottom" | "left" | "right";

/** Menus and popovers open away from the edge the dock is on. */
const AWAY: Record<DockPosition, Side> = { bottom: "top", top: "bottom", left: "right", right: "left" };

const PLACE: Record<DockPosition, string> = {
  bottom: "inset-x-0 bottom-0 justify-center px-3 pb-[max(16px,env(safe-area-inset-bottom))]",
  top: "inset-x-0 top-0 justify-center px-3 pt-[max(12px,env(safe-area-inset-top))]",
  left: "inset-y-0 left-0 items-center py-3 pl-3",
  right: "inset-y-0 right-0 items-center py-3 pr-3",
};

const TUCK: Record<DockPosition, string> = {
  bottom: "data-[hidden]:translate-y-4",
  top: "data-[hidden]:-translate-y-4",
  left: "data-[hidden]:-translate-x-4",
  right: "data-[hidden]:translate-x-4",
};

/** Floating control dock. It fades when idle and comes back on movement or keyboard focus. */
export function Dock({ hidden, controls }: { hidden: boolean; controls: Controls }) {
  // Leaving always means leaving the meeting, even from inside a breakout room.
  const { main } = useCallRooms();
  const compact = useMediaQuery(PHONE_SCREEN);
  // Room for the moment and catch-up buttons; narrower screens keep them in the More menu.
  const roomy = useMediaQuery("(min-width: 1100px)");
  const labelled = useMediaQuery("(min-width: 1360px)");
  const position = useDockPosition();
  const vertical = position === "left" || position === "right";
  const order = usePreferences((state) => state.preferences.dockOrder);
  const { assistant } = useRoomState();
  const saveMoment = useSaveMoment();
  const togglePanel = useCallUi((state) => state.togglePanel);
  const sendReaction = useSendReaction();
  const { localParticipant } = useLocalParticipant();
  const react = (emoji: Emoji) =>
    void sendReaction(emoji, { identity: localParticipant.identity, name: localParticipant.name || "You" });
  const words = !compact && !vertical;

  const buttons: Record<DockItem, ReactNode> = {
    mic: (
      <DockButton
        label={controls.isMicrophoneEnabled ? "Mute" : "Unmute"}
        icon={controls.isMicrophoneEnabled ? <Mic aria-hidden className="size-5" /> : <MicOff aria-hidden className="size-5" />}
        warn={!controls.isMicrophoneEnabled}
        busy={controls.busy === "mic"}
        showLabel={words}
        onClick={() => void controls.toggleMic()}
      />
    ),
    camera: (
      <DockButton
        label={controls.isCameraEnabled ? "Stop video" : "Start video"}
        icon={controls.isCameraEnabled ? <Video aria-hidden className="size-5" /> : <VideoOff aria-hidden className="size-5" />}
        warn={!controls.isCameraEnabled}
        busy={controls.busy === "camera"}
        showLabel={words}
        onClick={() => void controls.toggleCamera()}
      />
    ),
    share:
      !compact && (controls.canShare || controls.isScreenShareEnabled) ? (
        <DockButton
          label={controls.isScreenShareEnabled ? "Stop sharing" : "Share screen"}
          icon={<MonitorUp aria-hidden className="size-5" />}
          pressed={controls.isScreenShareEnabled}
          busy={controls.busy === "share"}
          showLabel={words}
          onClick={() => void controls.toggleShare()}
        />
      ) : null,
    react: compact ? null : <ReactPopover onReact={react} showLabel={words} side={AWAY[position]} />,
    hand: compact ? null : (
      <DockButton
        label={controls.handRaised ? "Lower hand" : "Raise hand"}
        icon={<Hand aria-hidden className="size-5" />}
        pressed={controls.handRaised}
        busy={controls.busy === "hand"}
        showLabel={words}
        onClick={() => void controls.toggleHand()}
      />
    ),
    moment: roomy ? (
      <DockButton
        label="Save moment"
        icon={<Bookmark aria-hidden className="size-5" />}
        showLabel={words && labelled}
        onClick={() => void saveMoment()}
      />
    ) : null,
    catchup:
      roomy && assistant ? (
        <DockButton
          label="Catch me up"
          icon={<Sparkles aria-hidden className="size-5" />}
          showLabel={words && labelled}
          onClick={() => togglePanel("catchup")}
        />
      ) : null,
  };

  return (
    <div className={cn("pointer-events-none fixed z-30 flex", PLACE[position])}>
      <nav
        aria-label="Call controls"
        data-hidden={hidden || undefined}
        data-position={position}
        className={cn(
          "pointer-events-auto flex gap-2 rounded-dock border border-line bg-surface p-2.5 shadow-float sm:p-3",
          vertical ? "max-h-full flex-col overflow-y-auto" : "max-w-full items-center overflow-x-auto",
          "transition-[opacity,transform] transition-lumio",
          "data-[hidden]:opacity-0 focus-within:translate-x-0 focus-within:translate-y-0 focus-within:opacity-100",
          TUCK[position],
        )}
      >
        {order.map((item) => (
          <Fragment key={item}>{buttons[item]}</Fragment>
        ))}
        <MoreMenu controls={controls} compact={compact} showLabel={words} roomy={roomy} menuSide={AWAY[position]} onReact={react} />
        <Button
          variant="danger"
          size="lg"
          aria-label="Leave"
          title={words ? undefined : "Leave"}
          icon={<PhoneOff aria-hidden className="size-5" />}
          className="shrink-0"
          onClick={() => void main.disconnect()}
        >
          {words ? "Leave" : null}
        </Button>
      </nav>
    </div>
  );
}

function DockButton({
  label,
  icon,
  warn,
  pressed,
  busy,
  showLabel,
  onClick,
}: {
  label: string;
  icon: ReactNode;
  warn?: boolean;
  pressed?: boolean;
  busy?: boolean;
  showLabel: boolean;
  onClick: () => void;
}) {
  return (
    <Button
      size="lg"
      icon={icon}
      loading={busy}
      onClick={onClick}
      aria-label={label}
      title={showLabel ? undefined : label}
      {...(pressed === undefined ? {} : { pressed })}
      className={cn("shrink-0", warn && "text-danger")}
    >
      {showLabel ? label : null}
    </Button>
  );
}

function ReactPopover({ onReact, showLabel, side }: { onReact: (emoji: Emoji) => void; showLabel: boolean; side: Side }) {
  const [open, setOpen] = useState(false);
  return (
    <Popover.Root open={open} onOpenChange={setOpen}>
      <Popover.Trigger asChild>
        <Button size="lg" aria-label="React" icon={<Smile aria-hidden className="size-5" />} className="shrink-0">
          {showLabel ? "React" : null}
        </Button>
      </Popover.Trigger>
      <Popover.Portal>
        <Popover.Content
          side={side}
          sideOffset={12}
          collisionPadding={8}
          aria-label="Reactions"
          className="lumio-fade z-40 flex gap-1 rounded-card border border-line bg-surface p-2 shadow-float"
        >
          {REACTION_EMOJI.map((emoji) => (
            <button
              key={emoji}
              type="button"
              aria-label={`React ${emoji}`}
              className="grid size-11 place-items-center rounded-control text-22 hover:bg-raised"
              onClick={() => {
                onReact(emoji);
                setOpen(false);
              }}
            >
              {emoji}
            </button>
          ))}
        </Popover.Content>
      </Popover.Portal>
    </Popover.Root>
  );
}

const itemClass =
  "flex min-h-11 cursor-default select-none items-center gap-3 rounded-[10px] px-3 text-14 outline-none data-[highlighted]:bg-raised data-[disabled]:opacity-50";

function MoreMenu({
  controls,
  compact,
  showLabel,
  roomy,
  menuSide,
  onReact,
}: {
  controls: Controls;
  compact: boolean;
  showLabel: boolean;
  /** The dock shows moment and catch-up itself, so the menu does not repeat them. */
  roomy: boolean;
  menuSide: Side;
  onReact: (emoji: Emoji) => void;
}) {
  const { code } = useCallInfo();
  const { localParticipant } = useLocalParticipant();
  const role = useRole(localParticipant);
  const layout = useCallUi((state) => state.layout);
  const setLayout = useCallUi((state) => state.setLayout);
  const pushToTalk = useCallUi((state) => state.pushToTalk);
  const setPushToTalk = useCallUi((state) => state.setPushToTalk);
  const togglePanel = useCallUi((state) => state.togglePanel);
  const chatUnread = useCallUi((state) => state.chatUnread);
  const board = useCallUi((state) => state.board);
  const toggleBoard = useCallUi((state) => state.toggleBoard);
  const setBreakoutsDialog = useCallUi((state) => state.setBreakoutsDialog);
  const dialog = useCallUi((state) => state.dialog);
  const setDialog = useCallUi((state) => state.setDialog);
  const setCustomizing = usePreferences((state) => state.setCustomizing);
  const openPalette = useCommandStore((state) => state.setOpen);
  const saveMoment = useSaveMoment();
  const { breakouts, assistant } = useRoomState();
  const side = useSideRooms();
  const assigned = breakouts?.rooms.find((room) => room.id === breakouts.assignments[localParticipant.identity]);
  const flip = useCameraFlip();

  return (
    <>
      <DropdownMenu.Root>
        <DropdownMenu.Trigger asChild>
          <Button
            size="lg"
            icon={<MoreHorizontal aria-hidden className="size-5" />}
            aria-label="More"
            aria-description={chatUnread > 0 ? `${chatUnread} unread chat messages` : undefined}
            className="relative shrink-0"
          >
            {showLabel ? "More" : null}
            {chatUnread > 0 ? (
              <span aria-hidden className="absolute -right-1 -top-1 grid min-w-5 place-items-center rounded-full bg-accent px-1 text-12 font-semibold leading-5 text-on-accent">
                {chatUnread > 9 ? "9+" : chatUnread}
              </span>
            ) : null}
          </Button>
        </DropdownMenu.Trigger>
        <DropdownMenu.Portal>
          <DropdownMenu.Content
            side={menuSide}
            align="end"
            sideOffset={12}
            collisionPadding={8}
            className="lumio-fade z-40 max-h-[min(70dvh,var(--radix-dropdown-menu-content-available-height))] min-w-64 overflow-y-auto rounded-card border border-line bg-surface p-1.5 text-text shadow-float"
          >
            {compact ? (
              <>
                {controls.canShare || controls.isScreenShareEnabled ? (
                  <DropdownMenu.Item className={itemClass} onSelect={() => void controls.toggleShare()}>
                    <MonitorUp aria-hidden className="size-4" />
                    {controls.isScreenShareEnabled ? "Stop sharing" : "Share screen"}
                  </DropdownMenu.Item>
                ) : null}
                {flip ? (
                  <DropdownMenu.Item className={itemClass} onSelect={() => void flip()}>
                    <SwitchCamera aria-hidden className="size-4" />
                    Switch camera
                  </DropdownMenu.Item>
                ) : null}
                <DropdownMenu.Item className={itemClass} onSelect={() => void controls.toggleHand()}>
                  <Hand aria-hidden className="size-4" />
                  {controls.handRaised ? "Lower hand" : "Raise hand"}
                </DropdownMenu.Item>
                <div role="group" aria-label="Reactions" className="flex flex-wrap gap-1 px-1 py-1">
                  {REACTION_EMOJI.map((emoji) => (
                    <DropdownMenu.Item
                      key={emoji}
                      aria-label={`React ${emoji}`}
                      className="grid size-11 place-items-center rounded-[10px] text-22 outline-none data-[highlighted]:bg-raised"
                      onSelect={() => onReact(emoji)}
                    >
                      {emoji}
                    </DropdownMenu.Item>
                  ))}
                </div>
                <DropdownMenu.Separator className="my-1 h-px bg-line" />
              </>
            ) : null}

            {roomy ? null : (
              <>
                <DropdownMenu.Item className={itemClass} onSelect={() => void saveMoment()}>
                  <Bookmark aria-hidden className="size-4" />
                  Save moment
                </DropdownMenu.Item>
                {assistant ? (
                  <DropdownMenu.Item className={itemClass} onSelect={() => togglePanel("catchup")}>
                    <Sparkles aria-hidden className="size-4" />
                    Catch me up
                  </DropdownMenu.Item>
                ) : null}
              </>
            )}
            <DropdownMenu.Item className={itemClass} onSelect={() => togglePanel("outcomes")}>
              <Target aria-hidden className="size-4" />
              Outcomes
            </DropdownMenu.Item>
            <DropdownMenu.Item className={itemClass} onSelect={() => togglePanel("chat")}>
              <MessageSquare aria-hidden className="size-4" />
              {chatUnread > 0 ? `Chat (${chatUnread} new)` : "Chat"}
            </DropdownMenu.Item>
            <DropdownMenu.Item className={itemClass} onSelect={() => togglePanel("people")}>
              <Users aria-hidden className="size-4" />
              People
            </DropdownMenu.Item>
            <DropdownMenu.Item className={itemClass} onSelect={() => togglePanel("notes")}>
              <NotebookPen aria-hidden className="size-4" />
              Notes
            </DropdownMenu.Item>
            <DropdownMenu.Item className={itemClass} onSelect={() => togglePanel("agenda")}>
              <ListChecks aria-hidden className="size-4" />
              Agenda
            </DropdownMenu.Item>
            <DropdownMenu.Item className={itemClass} onSelect={() => togglePanel("activities")}>
              <BarChart3 aria-hidden className="size-4" />
              Polls and Q&A
            </DropdownMenu.Item>
            <DropdownMenu.Item className={itemClass} onSelect={toggleBoard}>
              <PenLine aria-hidden className="size-4" />
              {board ? "Close whiteboard" : "Whiteboard"}
            </DropdownMenu.Item>
            {isHostRole(role) ? (
              <DropdownMenu.Item className={itemClass} onSelect={() => setBreakoutsDialog(true)}>
                <DoorOpen aria-hidden className="size-4" />
                Breakout rooms
              </DropdownMenu.Item>
            ) : null}
            {assigned && side.active?.ref.id !== assigned.id ? (
              <DropdownMenu.Item className={itemClass} onSelect={() => void side.join({ kind: "breakout", id: assigned.id })}>
                <DoorOpen aria-hidden className="size-4" />
                Join {assigned.name}
              </DropdownMenu.Item>
            ) : null}
            {side.active?.ref.kind === "breakout" ? (
              <DropdownMenu.Item className={itemClass} onSelect={() => void side.leave()}>
                <Undo2 aria-hidden className="size-4" />
                Return to main room
              </DropdownMenu.Item>
            ) : null}

            <DropdownMenu.Label className="px-3 pb-1 pt-2 text-12 text-muted">
              <LayoutGrid aria-hidden className="mr-1.5 inline size-3.5" />
              Layout
            </DropdownMenu.Label>
            <DropdownMenu.RadioGroup value={layout} onValueChange={(value) => setLayout(value as LayoutMode)}>
              {LAYOUTS.map((option) => (
                <DropdownMenu.RadioItem key={option.value} value={option.value} className={itemClass}>
                  <span className="grid size-4 place-items-center">
                    <DropdownMenu.ItemIndicator>
                      <Check aria-hidden className="size-4" />
                    </DropdownMenu.ItemIndicator>
                  </span>
                  {option.label}
                </DropdownMenu.RadioItem>
              ))}
            </DropdownMenu.RadioGroup>

            <DropdownMenu.Separator className="my-1 h-px bg-line" />
            <RecordingMenuItems itemClass={itemClass} />
            {compact ? null : (
              <DropdownMenu.CheckboxItem className={itemClass} checked={pushToTalk} onCheckedChange={setPushToTalk}>
                <span className="grid size-4 place-items-center">
                  <DropdownMenu.ItemIndicator>
                    <Check aria-hidden className="size-4" />
                  </DropdownMenu.ItemIndicator>
                </span>
                Push to talk (hold Space)
              </DropdownMenu.CheckboxItem>
            )}
            <DropdownMenu.Item className={itemClass} onSelect={() => setDialog("devices")}>
              <Settings2 aria-hidden className="size-4" />
              Audio and video settings
            </DropdownMenu.Item>
            <DropdownMenu.Item className={itemClass} onSelect={() => setDialog("doctor")}>
              <Stethoscope aria-hidden className="size-4" />
              Connection doctor
            </DropdownMenu.Item>
            <DropdownMenu.Item className={itemClass} onSelect={() => setCustomizing(true)}>
              <Palette aria-hidden className="size-4" />
              Customize
            </DropdownMenu.Item>
            <DropdownMenu.Item className={itemClass} onSelect={() => openPalette(true)}>
              <Command aria-hidden className="size-4" />
              All commands
            </DropdownMenu.Item>
            {isHostRole(role) ? (
              <DropdownMenu.Item className={itemClass} onSelect={() => setDialog("meeting")}>
                <ShieldCheck aria-hidden className="size-4" />
                Meeting settings
              </DropdownMenu.Item>
            ) : null}
            {role === "host" ? (
              <DropdownMenu.Item className={cn(itemClass, "text-danger")} onSelect={() => void endMeetingForAll(code)}>
                <XCircle aria-hidden className="size-4" />
                End meeting for everyone
              </DropdownMenu.Item>
            ) : null}
          </DropdownMenu.Content>
        </DropdownMenu.Portal>
      </DropdownMenu.Root>
      <DeviceSettingsDialog open={dialog === "devices"} onOpenChange={(open) => setDialog(open ? "devices" : null)} />
      {isHostRole(role) ? (
        <MeetingSettingsDialog open={dialog === "meeting"} onOpenChange={(open) => setDialog(open ? "meeting" : null)} />
      ) : null}
      <ConnectionDoctor />
    </>
  );
}
