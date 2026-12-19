import { Preferences } from "@lumio/shared";
import { useEffect } from "react";
import { api } from "@/lib/api";
import { usePreferences } from "./store";

const SAVE_AFTER_MS = 800;

/** Brings an account's preferences to this browser, and saves changes back. */
export function usePreferenceSync(userId: string): void {
  useEffect(() => {
    let stopped = false;
    let timer: number | undefined;
    let unsubscribe = () => {};
    /** What the server is known to hold, so loading it does not save it straight back. */
    let saved = "";

    const save = () => {
      const preferences = usePreferences.getState().preferences;
      const next = JSON.stringify(preferences);
      if (next === saved) {
        return;
      }
      saved = next;
      void api("/me/preferences", { method: "PUT", body: preferences }).catch(() => {
        // Tried again with the next change.
        saved = "";
      });
    };

    const start = async () => {
      const { preferences } = await api<{ preferences: unknown }>("/me/preferences");
      if (stopped) {
        return;
      }
      if (preferences) {
        const parsed = Preferences.parse(preferences);
        saved = JSON.stringify(parsed);
        usePreferences.getState().update(parsed);
      } else {
        // First time on this account: what was chosen here becomes theirs.
        save();
      }
      unsubscribe = usePreferences.subscribe((state, previous) => {
        if (state.preferences === previous.preferences) {
          return;
        }
        window.clearTimeout(timer);
        timer = window.setTimeout(save, SAVE_AFTER_MS);
      });
    };
    void start().catch(() => {
      // Offline or signed out again; this browser keeps its own copy.
    });

    return () => {
      stopped = true;
      window.clearTimeout(timer);
      unsubscribe();
    };
  }, [userId]);
}
