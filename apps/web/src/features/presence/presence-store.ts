import { topics, type Presence } from "@lumio/shared";
import { useEffect, useMemo } from "react";
import { create } from "zustand";
import { api } from "@/lib/api";
import { realtime } from "@/lib/realtime";

type PresenceState = {
  byUser: Record<string, Presence>;
  set: (entries: Presence[]) => void;
};

export const usePresenceStore = create<PresenceState>((set) => ({
  byUser: {},
  set: (entries) =>
    set((state) => {
      const byUser = { ...state.byUser };
      for (const entry of entries) {
        byUser[entry.userId] = entry;
      }
      return { byUser };
    }),
}));

/** Updates from `presence:<id>` topics land in the store (wired once by the app shell). */
export function applyPresenceEvent(presence: Presence): void {
  usePresenceStore.getState().set([presence]);
}

/**
 * Follows the presence of these people while mounted: fetches the current state, then listens. The server
 * only allows people you have a connection with (contacts, DMs, channels); others simply stay unknown.
 */
export function useFollowPresence(userIds: readonly string[]): void {
  const key = useMemo(() => [...new Set(userIds)].sort().join(","), [userIds]);
  useEffect(() => {
    if (!key) {
      return;
    }
    const ids = key.split(",");
    const unsubscribes = ids.map((id) => realtime.subscribe(topics.presence(id)));
    let cancelled = false;
    const load = () =>
      api<{ presence: Presence[] }>(`/presence?ids=${encodeURIComponent(key)}`)
        .then((result) => {
          if (!cancelled) {
            usePresenceStore.getState().set(result.presence);
          }
        })
        .catch(() => undefined);
    void load();
    const offOpen = realtime.onOpen(() => void load());
    return () => {
      cancelled = true;
      offOpen();
      for (const unsubscribe of unsubscribes) {
        unsubscribe();
      }
    };
  }, [key]);
}

export function usePresence(userId: string | null | undefined): Presence | undefined {
  return usePresenceStore((state) => (userId ? state.byUser[userId] : undefined));
}
