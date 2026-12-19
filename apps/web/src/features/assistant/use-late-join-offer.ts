import { useEffect, useRef } from "react";
import { useActivities } from "@/features/activities/use-activities";
import { useCallUi } from "@/features/call/call-store";
import { useConsent } from "@/features/recording/consent-store";
import { useRoomState } from "@/features/recording/room-state";
import { toast } from "@/lib/toast";
import { joinedLate } from "./CatchUpPanel";

/** Offers a catch-up, once, to someone who arrives after the meeting has got going. */
export function useLateJoinOffer(): void {
  const data = useActivities().data;
  const { assistant } = useRoomState();
  // The notice about the assistant covers the screen; an offer made behind it would time out unseen.
  const told = useConsent((state) => state.known.assistant);
  const offered = useRef(false);
  useEffect(() => {
    if (offered.current || !assistant || !told || !data || !joinedLate(data)) {
      return;
    }
    offered.current = true;
    toast("You joined after the start.", "info", { label: "Catch me up", run: () => useCallUi.getState().setPanel("catchup") });
  }, [assistant, told, data]);
}
