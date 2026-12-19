import type { CatchUp, CatchUpRange } from "@lumio/shared";
import { create } from "zustand";
import { useCallUi } from "@/features/call/call-store";
import { announce } from "@/lib/announce";
import { api, ApiError } from "@/lib/api";
import { toast } from "@/lib/toast";

type State = {
  pending: boolean;
  result: CatchUp | null;
  error: string | null;
  run: (code: string, range: CatchUpRange) => Promise<void>;
  reset: () => void;
};

/** Kept outside the panel, so closing it while the model is working loses nothing. */
export const useCatchUp = create<State>((set, get) => {
  /** Bumped on leaving, so an answer from an earlier call is dropped. */
  let generation = 0;
  return {
    pending: false,
    result: null,
    error: null,
    run: async (code, range) => {
      if (get().pending) {
        return;
      }
      const mine = generation;
      set({ pending: true, error: null, result: null });
      try {
        const result = await api<CatchUp>(`/meetings/${code}/catch-up`, { method: "POST", body: { range } });
        if (mine !== generation) {
          return;
        }
        set({ pending: false, result });
        announce("Your catch-up is ready");
        const ui = useCallUi.getState();
        if (ui.panel !== "catchup" && ui.floating !== "catchup") {
          toast("Your catch-up is ready", "success", { label: "Read it", run: () => useCallUi.getState().setPanel("catchup") });
        }
      } catch (error) {
        if (mine === generation) {
          set({ pending: false, error: error instanceof ApiError ? error.message : "That did not work. Try again." });
        }
      }
    },
    reset: () => {
      generation += 1;
      set({ pending: false, result: null, error: null });
    },
  };
});
