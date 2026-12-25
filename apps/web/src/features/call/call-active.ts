import { useEffect } from "react";

let active = false;

/** Whether this window is in a connected call right now. */
export function markCallActive(on: boolean): void {
  active = on;
}

/** Marks the call active for as long as the calling component is mounted. */
export function useCallActive(): void {
  useEffect(() => {
    markCallActive(true);
    return () => markCallActive(false);
  }, []);
}

export function isCallActive(): boolean {
  return active;
}
