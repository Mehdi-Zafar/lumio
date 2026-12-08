import { create } from "zustand";

export type LayoutMode = "auto" | "grid" | "speaker" | "sidebar" | "spotlight";
export type PanelTab = "people";

type CallUiState = {
  layout: LayoutMode;
  /** Track key ("identity:source") pinned to the main stage. */
  pinned: string | null;
  page: number;
  panel: PanelTab | null;
  pushToTalk: boolean;
  setLayout: (layout: LayoutMode) => void;
  togglePin: (key: string) => void;
  setPage: (page: number) => void;
  setPanel: (panel: PanelTab | null) => void;
  togglePanel: (panel: PanelTab) => void;
  setPushToTalk: (on: boolean) => void;
  reset: () => void;
};

const initial = { layout: "auto" as LayoutMode, pinned: null, page: 0, panel: null, pushToTalk: false };

export const useCallUi = create<CallUiState>((set) => ({
  ...initial,
  setLayout: (layout) => set({ layout, page: 0 }),
  togglePin: (key) => set((state) => ({ pinned: state.pinned === key ? null : key })),
  setPage: (page) => set({ page }),
  setPanel: (panel) => set({ panel }),
  togglePanel: (panel) => set((state) => ({ panel: state.panel === panel ? null : panel })),
  setPushToTalk: (pushToTalk) => set({ pushToTalk }),
  reset: () => set(initial),
}));
