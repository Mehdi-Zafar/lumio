import { useRemoteParticipants } from "@livekit/components-react";
import type { BreakoutRoom } from "@lumio/shared";
import { Button, Dialog } from "@lumio/ui";
import { Headphones, Users } from "lucide-react";
import { useEffect, useRef, type ReactNode } from "react";
import { useCallInfo } from "@/features/call/call-context";
import type { HuddleInvite } from "@/features/activities/use-activities";
import { api, ApiError } from "@/lib/api";
import { toast } from "@/lib/toast";
import { useSideRooms, type SideRoomSession } from "./use-side-room";

/** Says where you are while in a side room, with the way back. */
export function SideRoomBanner({ roomName }: { roomName: string | null }) {
  const { active } = useSideRooms();
  if (!active) {
    return null;
  }
  return active.ref.kind === "huddle" ? <HuddleBanner session={active} /> : <BreakoutBanner name={roomName ?? "Breakout room"} />;
}

function Banner({ icon, label, children, action }: { icon: ReactNode; label: string; children: ReactNode; action: ReactNode }) {
  return (
    <section
      aria-label={label}
      className="lumio-fade flex flex-wrap items-center justify-center gap-3 rounded-card border border-accent bg-surface px-4 py-2 text-14"
    >
      {icon}
      <p className="min-w-0">{children}</p>
      {action}
    </section>
  );
}

function BreakoutBanner({ name }: { name: string }) {
  const { leave, busy } = useSideRooms();
  return (
    <Banner
      icon={<Users aria-hidden className="size-4 text-accent-text" />}
      label="Breakout room"
      action={
        <Button size="sm" loading={busy} onClick={() => void leave()}>
          Return to main room
        </Button>
      }
    >
      <span className="font-semibold">{name}</span> · not recorded or transcribed
    </Banner>
  );
}

function HuddleBanner({ session }: { session: SideRoomSession }) {
  const { leave, busy } = useSideRooms();
  const others = useRemoteParticipants({ room: session.room });
  const hadCompany = useRef(false);

  // A huddle of one is over.
  useEffect(() => {
    if (others.length > 0) {
      hadCompany.current = true;
      return;
    }
    if (hadCompany.current) {
      hadCompany.current = false;
      toast("Everyone else left the huddle", "info");
      void leave();
    }
  }, [others.length, leave]);

  const names = others.map((participant) => participant.name || participant.identity).join(", ");
  return (
    <Banner
      icon={<Headphones aria-hidden className="size-4 text-accent-text" />}
      label="Side huddle"
      action={
        <Button size="sm" loading={busy} onClick={() => void leave()}>
          Leave huddle
        </Button>
      }
    >
      <span className="font-semibold">Private huddle</span> {names ? `with ${names}` : "· waiting for them to join"} · the meeting plays quietly
    </Banner>
  );
}

export function BreakoutInvitation({ room, onDismiss }: { room: BreakoutRoom | null; onDismiss: () => void }) {
  const { join } = useSideRooms();
  return (
    <Dialog
      open={room !== null}
      onOpenChange={(open) => {
        if (!open) {
          onDismiss();
        }
      }}
      title={room ? `Join ${room.name}` : "Breakout room"}
      description="The host has put you in a breakout room. Your microphone and camera move there until you come back. Breakout rooms are not recorded."
    >
      <div className="flex justify-end gap-2">
        <Button variant="ghost" onClick={onDismiss}>
          Stay for now
        </Button>
        <Button
          variant="accent"
          autoFocus
          onClick={() => {
            if (room) {
              void join({ kind: "breakout", id: room.id });
            }
          }}
        >
          Join room
        </Button>
      </div>
    </Dialog>
  );
}

export function HuddleInvitation({ invite, onDone }: { invite: HuddleInvite | null; onDone: () => void }) {
  const { code } = useCallInfo();
  const { join } = useSideRooms();

  async function decline() {
    if (invite) {
      await api(`/meetings/${code}/huddles/${invite.huddleId}/decline`, { method: "POST" }).catch((error: unknown) => {
        toast(error instanceof ApiError ? error.message : "Could not reply to the invitation.", "warning");
      });
    }
    onDone();
  }

  return (
    <Dialog
      open={invite !== null}
      onOpenChange={(open) => {
        if (!open) {
          void decline();
        }
      }}
      title={invite ? `${invite.fromName} invites you to a huddle` : "Huddle"}
      description="A private audio conversation inside the meeting. The meeting keeps playing quietly, and what you say in the huddle is not heard, recorded or transcribed there."
    >
      <div className="flex justify-end gap-2">
        <Button variant="ghost" onClick={() => void decline()}>
          Not now
        </Button>
        <Button
          variant="accent"
          autoFocus
          onClick={() => {
            if (invite) {
              void join({ kind: "huddle", id: invite.huddleId });
              onDone();
            }
          }}
        >
          Join huddle
        </Button>
      </div>
    </Dialog>
  );
}
