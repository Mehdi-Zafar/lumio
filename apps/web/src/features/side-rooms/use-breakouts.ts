import type { BreakoutRoom } from "@lumio/shared";
import { useEffect, useState } from "react";
import { useRoomState } from "@/features/recording/room-state";
import { announce } from "@/lib/announce";
import { toast } from "@/lib/toast";
import type { SideRoomControls } from "./use-side-room";

/**
 * Follows the breakout rooms the host has open: invites this person to their room, and brings them back when
 * the rooms close or they are moved elsewhere.
 */
export function useBreakoutFlow(identity: string, isHost: boolean, side: SideRoomControls) {
  const { breakouts } = useRoomState();
  const assigned = breakouts?.rooms.find((room) => room.id === breakouts.assignments[identity]) ?? null;
  const inRoom = side.active?.ref.kind === "breakout" ? side.active.ref.id : null;
  const [dismissed, setDismissed] = useState<string | null>(null);
  const { leave } = side;

  // Hosts may sit in any room; everyone else only in their own.
  const misplaced = inRoom !== null && (!breakouts || (!isHost && assigned?.id !== inRoom));
  const closed = !breakouts;

  useEffect(() => {
    if (!misplaced) {
      return;
    }
    const message = closed ? "Breakout rooms closed. You are back in the main room." : "The host moved you out of that room.";
    toast(message, "info");
    announce(message);
    void leave();
  }, [misplaced, closed, leave]);

  useEffect(() => {
    if (closed) {
      setDismissed(null);
    }
  }, [closed]);

  const invitation: BreakoutRoom | null = assigned && assigned.id !== inRoom && assigned.id !== dismissed && !side.busy ? assigned : null;

  return { breakouts, assigned, invitation, dismiss: () => setDismissed(assigned?.id ?? null) };
}
