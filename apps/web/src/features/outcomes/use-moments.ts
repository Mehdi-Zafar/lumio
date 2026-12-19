import { MOMENT_SECONDS } from "@lumio/shared";
import { useCallback, useRef } from "react";
import { useActivityAction } from "@/features/activities/use-activities";
import { useCallUi } from "@/features/call/call-store";
import { toast } from "@/lib/toast";

/** Bookmarks the last half minute, from the dock, the palette or the M key. */
export function useSaveMoment(): () => Promise<void> {
  const act = useActivityAction();
  const busy = useRef(false);
  return useCallback(async () => {
    if (busy.current) {
      return;
    }
    busy.current = true;
    if (await act("/moments", "POST")) {
      toast(`Moment saved: the last ${MOMENT_SECONDS} seconds`, "success", {
        label: "View",
        run: () => useCallUi.getState().setPanel("outcomes"),
      });
    }
    busy.current = false;
  }, [act]);
}
