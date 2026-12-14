import { create } from "zustand";

export type LayoutMode = "auto" | "grid" | "speaker" | "sidebar" | "spotlight";
export type PanelTab = "chat" | "notes" | "agenda" | "activities" | "people";

type CallUiState = {
  layout: LayoutMode;
  /** Track key ("identity:source") pinned to the main stage. */
  pinned: string | null;
  page: number;
  panel: PanelTab | null;
  pushToTalk: boolean;
  /** Meeting chat messages that arrived while the chat tab was closed. */
  chatUnread: number;
  /** The shared whiteboard fills the stage. */
  board: boolean;
  /** Tells others the whiteboard was opened; set while the call is connected. */
  announceBoard: (() => void) | null;
  /** The host's breakout rooms dialog. */
  breakoutsDialog: boolean;
  setBreakoutsDialog: (open: boolean) => void;
  setBoard: (board: boolean) => void;
  setAnnounceBoard: (announce: (() => void) | null) => void;
  setLayout: (layout: LayoutMode) => void;
  togglePin: (key: string) => void;
  setPage: (page: number) => void;
  setPanel: (panel: PanelTab | null) => void;
  togglePanel: (panel: PanelTab) => void;
  setPushToTalk: (on: boolean) => void;
  bumpChatUnread: () => void;
  reset: () => void;
};

const initial = { layout: "auto" as LayoutMode, pinned: null, page: 0, panel: null, pushToTalk: false, chatUnread: 0, board: false, breakoutsDialog: false };

export const useCallUi = create<CallUiState>((set) => ({
  ...initial,
  announceBoard: null,
  setBreakoutsDialog: (breakoutsDialog) => set({ breakoutsDialog }),
  setBoard: (board) => set({ board }),
  setAnnounceBoard: (announceBoard) => set({ announceBoard }),
  setLayout: (layout) => set({ layout, page: 0 }),
  togglePin: (key) => set((state) => ({ pinned: state.pinned === key ? null : key })),
  setPage: (page) => set({ page }),
  setPanel: (panel) => set(panel === "chat" ? { panel, chatUnread: 0 } : { panel }),
  togglePanel: (panel) =>
    set((state) => (state.panel === panel ? { panel: null } : panel === "chat" ? { panel, chatUnread: 0 } : { panel })),
  setPushToTalk: (pushToTalk) => set({ pushToTalk }),
  bumpChatUnread: () => set((state) => ({ chatUnread: state.chatUnread + 1 })),
  reset: () => set(initial),
}));
