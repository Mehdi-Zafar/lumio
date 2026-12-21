import { useEffect } from "react";
import { platform } from "@/platform";

/** A call is watched and listened to without touching anything, so keep the screen from switching off. */
export function useWakeLock(): void {
  useEffect(() => platform().keepScreenAwake(), []);
}
