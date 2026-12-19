import type { DockPosition } from "@lumio/shared";
import { usePreferences } from "@/features/preferences/store";
import { useMediaQuery } from "@/lib/use-media-query";

export const PHONE_SCREEN = "(max-width: 639px)";

/** Where the dock sits. Phones have room for it only along the bottom. */
export function useDockPosition(): DockPosition {
  const phone = useMediaQuery(PHONE_SCREEN);
  const dock = usePreferences((state) => state.preferences.appearance.dock);
  return phone ? "bottom" : dock;
}
