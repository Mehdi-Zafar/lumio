import { useDataChannel } from "@livekit/components-react";
import { DATA_TOPICS } from "@lumio/shared";
import { useEffect } from "react";
import { useCallUi } from "@/features/call/call-store";
import { toast } from "@/lib/toast";

/**
 * Tells the others when someone opens the whiteboard. It only offers to open it: nobody's screen changes
 * without them asking. Mount once per call, in the main room.
 */
export function useBoardChannel(): void {
  const setAnnounceBoard = useCallUi((state) => state.setAnnounceBoard);
  const { send } = useDataChannel(DATA_TOPICS.board, (message) => {
    if (!message.from || message.from.isAgent || useCallUi.getState().board) {
      return;
    }
    const name = message.from.name || "Someone";
    toast(`${name} opened the whiteboard`, "info", { label: "Open", run: () => useCallUi.getState().setBoard(true) });
  });

  useEffect(() => {
    setAnnounceBoard(() => void send(new Uint8Array(), { reliable: true }));
    return () => setAnnounceBoard(null);
  }, [send, setAnnounceBoard]);
}
