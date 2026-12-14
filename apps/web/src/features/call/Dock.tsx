import { useLocalParticipant } from "@livekit/components-react";
import { isHostRole, REACTION_EMOJI } from "@lumio/shared";
import { Button, cn } from "@lumio/ui";
import {
  BarChart3,
  Check,
  Hand,
  ListChecks,
  NotebookPen,
  PenLine,
  DoorOpen,
  Undo2,
  LayoutGrid,
  MessageSquare,
  Mic,
  MicOff,
  MonitorUp,
  MoreHorizontal,
  PhoneOff,
  Settings2,
  ShieldCheck,
  Smile,
  Users,
  Video,
  VideoOff,
  XCircle,
} from "lucide-react";
import { DropdownMenu, Popover } from "radix-ui";
import { useState, type ReactNode } from "react";
import { RecordingMenuItems } from "@/features/recording/RecordingMenuItems";
import { useRoomState } from "@/features/recording/room-state";
import { useSideRooms } from "@/features/side-rooms/use-side-room";
import { api, ApiError } from "@/lib/api";
import { toast } from "@/lib/toast";
import { useMediaQuery } from "@/lib/use-media-query";
import { useCallInfo, useCallRooms } from "./call-context";
import { useCallUi, type LayoutMode } from "./call-store";
import { DeviceSettingsDialog } from "./DeviceSettingsDialog";
import { MeetingSettingsDialog } from "./MeetingSettingsDialog";
import type { useLocalControls } from "./use-local-controls";
import { useRole } from "./use-participant-state";
import { useReactionChannel } from "./use-reactions";

type Controls = ReturnType<typeof useLocalControls>;

const layouts: Array<{ value: LayoutMode; label: string }> = [
  { value: "auto", label: "Auto" },
  { value: "grid", label: "Grid" },
  { value: "speaker", label: "Speaker" },
  { value: "sidebar", label: "Sidebar" },
  { value: "spotlight", label: "Spotlight" },
];

/** Floating, centered control dock. It fades when idle and comes back on movement or keyboard focus. */
export function Dock({ hidden, controls }: { hidden: boolean; controls: Controls }) {
  // Leaving always means leaving the meeting, even from inside a breakout room.
  const { main } = useCallRooms();
  const compact = useMediaQuery("(max-width: 639px)");
  const sendReaction = useReactionChannel();
  const { localParticipant } = useLocalParticipant();
  const react = (emoji: (typeof REACTION_EMOJI)[number]) =>
    void sendReaction(emoji, { identity: localParticipant.identity, name: localParticipant.name || "You" });

  return (
    <div className="pointer-events-none fixed inset-x-0 bottom-0 z-30 flex justify-center px-3 pb-[max(16px,env(safe-area-inset-bottom))]">
      <nav
        aria-label="Call controls"
        data-hidden={hidden || undefined}
        className={cn(
          "pointer-events-auto flex max-w-full items-center gap-2 overflow-x-auto rounded-dock border border-line bg-surface p-2.5 shadow-float sm:p-3",
          "transition-[opacity,transform] transition-lumio",
          "data-[hidden]:translate-y-4 data-[hidden]:opacity-0 focus-within:translate-y-0 focus-within:opacity-100",
        )}
      >
        <DockButton
          label={controls.isMicrophoneEnabled ? "Mute" : "Unmute"}
          icon={controls.isMicrophoneEnabled ? <Mic aria-hidden className="size-5" /> : <MicOff aria-hidden className="size-5" />}
          warn={!controls.isMicrophoneEnabled}
          busy={controls.busy === "mic"}
          showLabel={!compact}
          onClick={() => void controls.toggleMic()}
        />
        <DockButton
          label={controls.isCameraEnabled ? "Stop video" : "Start video"}
          icon={controls.isCameraEnabled ? <Video aria-hidden className="size-5" /> : <VideoOff aria-hidden className="size-5" />}
          warn={!controls.isCameraEnabled}
          busy={controls.busy === "camera"}
          showLabel={!compact}
          onClick={() => void controls.toggleCamera()}
        />
        {!compact ? (
          <>
            {controls.canShare || controls.isScreenShareEnabled ? (
              <DockButton
                label={controls.isScreenShareEnabled ? "Stop sharing" : "Share screen"}
                icon={<MonitorUp aria-hidden className="size-5" />}
                pressed={controls.isScreenShareEnabled}
                busy={controls.busy === "share"}
                showLabel
                onClick={() => void controls.toggleShare()}
              />
            ) : null}
            <ReactPopover onReact={react} />
            <DockButton
              label={controls.handRaised ? "Lower hand" : "Raise hand"}
              icon={<Hand aria-hidden className="size-5" />}
              pressed={controls.handRaised}
              busy={controls.busy === "hand"}
              showLabel
              onClick={() => void controls.toggleHand()}
            />
          </>
        ) : null}
        <MoreMenu controls={controls} compact={compact} onReact={react} />
        <Button
          variant="danger"
          size="lg"
          aria-label="Leave"
          icon={<PhoneOff aria-hidden className="size-5" />}
          className="shrink-0"
          onClick={() => void main.disconnect()}
        >
          {compact ? null : "Leave"}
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
      {...(pressed === undefined ? {} : { pressed })}
      className={cn("shrink-0", warn && "text-danger")}
    >
      {showLabel ? label : null}
    </Button>
  );
}

function ReactPopover({ onReact }: { onReact: (emoji: (typeof REACTION_EMOJI)[number]) => void }) {
  const [open, setOpen] = useState(false);
  return (
    <Popover.Root open={open} onOpenChange={setOpen}>
      <Popover.Trigger asChild>
        <Button size="lg" icon={<Smile aria-hidden className="size-5" />} className="shrink-0">
          React
        </Button>
      </Popover.Trigger>
      <Popover.Portal>
        <Popover.Content
          side="top"
          sideOffset={12}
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
  onReact,
}: {
  controls: Controls;
  compact: boolean;
  onReact: (emoji: (typeof REACTION_EMOJI)[number]) => void;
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
  const setBoard = useCallUi((state) => state.setBoard);
  const announceBoard = useCallUi((state) => state.announceBoard);
  const setBreakoutsDialog = useCallUi((state) => state.setBreakoutsDialog);
  const { breakouts } = useRoomState();
  const side = useSideRooms();
  const assigned = breakouts?.rooms.find((room) => room.id === breakouts.assignments[localParticipant.identity]);
  const [dialog, setDialog] = useState<"devices" | "meeting" | null>(null);

  async function endForAll() {
    try {
      await api(`/meetings/${code}/end`, { method: "POST" });
    } catch (error) {
      toast(error instanceof ApiError ? error.message : "Could not end the meeting.", "warning");
    }
  }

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
            {compact ? null : "More"}
            {chatUnread > 0 ? (
              <span aria-hidden className="absolute -right-1 -top-1 grid min-w-5 place-items-center rounded-full bg-accent px-1 text-12 font-semibold leading-5 text-on-accent">
                {chatUnread > 9 ? "9+" : chatUnread}
              </span>
            ) : null}
          </Button>
        </DropdownMenu.Trigger>
        <DropdownMenu.Portal>
          <DropdownMenu.Content
            side="top"
            align="end"
            sideOffset={12}
            className="lumio-fade z-40 max-h-[70dvh] min-w-64 overflow-y-auto rounded-card border border-line bg-surface p-1.5 text-text shadow-float"
          >
            {compact ? (
              <>
                {controls.canShare || controls.isScreenShareEnabled ? (
                  <DropdownMenu.Item className={itemClass} onSelect={() => void controls.toggleShare()}>
                    <MonitorUp aria-hidden className="size-4" />
                    {controls.isScreenShareEnabled ? "Stop sharing" : "Share screen"}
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
            <DropdownMenu.Item
              className={itemClass}
              onSelect={() => {
                setBoard(!board);
                if (!board) {
                  announceBoard?.();
                }
              }}
            >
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
              {layouts.map((option) => (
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
            {isHostRole(role) ? (
              <DropdownMenu.Item className={itemClass} onSelect={() => setDialog("meeting")}>
                <ShieldCheck aria-hidden className="size-4" />
                Meeting settings
              </DropdownMenu.Item>
            ) : null}
            {role === "host" ? (
              <DropdownMenu.Item className={cn(itemClass, "text-danger")} onSelect={() => void endForAll()}>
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
    </>
  );
}
