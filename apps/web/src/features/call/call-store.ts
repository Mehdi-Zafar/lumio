import type { LayoutName, PanelName } from "@lumio/shared";
import { create } from "zustand";

export type LayoutMode = LayoutName;
export type PanelTab = PanelName;
/** Dialogs opened from both the More menu and the command palette. */
export type CallDialog = "devices" | "meeting" | "doctor";

type CallUiState = {
  layout: LayoutMode;
  /** Track key ("identity:source") pinned to the main stage. */
  pinned: string | null;
  page: number;
  panel: PanelTab | null;
  /** A second panel popped out into its own window. */
  floating: PanelTab | null;
  dialog: CallDialog | null;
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
  /** Opens or closes the whiteboard, telling others when it opens. */
  toggleBoard: () => void;
  setAnnounceBoard: (announce: (() => void) | null) => void;
  setLayout: (layout: LayoutMode) => void;
  togglePin: (key: string) => void;
  setPage: (page: number) => void;
  setPanel: (panel: PanelTab | null) => void;
  togglePanel: (panel: PanelTab) => void;
  /** Moves a panel out of the side into its own window. */
  float: (panel: PanelTab) => void;
  /** Puts the floating panel back at the side. */
  dock: () => void;
  closeFloating: () => void;
  setDialog: (dialog: CallDialog | null) => void;
  setPushToTalk: (on: boolean) => void;
  bumpChatUnread: () => void;
  reset: () => void;
};

const initial = {
  layout: "auto" as LayoutMode,
  pinned: null,
  page: 0,
  panel: null,
  floating: null,
  dialog: null,
  pushToTalk: false,
  chatUnread: 0,
  board: false,
  breakoutsDialog: false,
};

/** Opening a panel: one already floating stays where it is rather than appearing twice. */
function show(state: CallUiState, panel: PanelTab): Partial<CallUiState> {
  const read = panel === "chat" ? { chatUnread: 0 } : {};
  return state.floating === panel ? read : { panel, ...read };
}

export const useCallUi = create<CallUiState>((set, get) => ({
  ...initial,
  announceBoard: null,
  setBreakoutsDialog: (breakoutsDialog) => set({ breakoutsDialog }),
  setBoard: (board) => set({ board }),
  toggleBoard: () => {
    const { board, announceBoard } = get();
    set({ board: !board });
    if (!board) {
      announceBoard?.();
    }
  },
  setAnnounceBoard: (announceBoard) => set({ announceBoard }),
  setLayout: (layout) => set({ layout, page: 0 }),
  togglePin: (key) => set((state) => ({ pinned: state.pinned === key ? null : key })),
  setPage: (page) => set({ page }),
  setPanel: (panel) => set((state) => (panel === null ? { panel } : show(state, panel))),
  togglePanel: (panel) =>
    set((state) => (state.floating === panel ? { floating: null } : state.panel === panel ? { panel: null } : show(state, panel))),
  float: (panel) => set((state) => ({ floating: panel, panel: state.panel === panel ? null : state.panel })),
  dock: () => set((state) => ({ panel: state.floating, floating: null })),
  closeFloating: () => set({ floating: null }),
  setDialog: (dialog) => set({ dialog }),
  setPushToTalk: (pushToTalk) => set({ pushToTalk }),
  bumpChatUnread: () => set((state) => ({ chatUnread: state.chatUnread + 1 })),
  reset: () => set(initial),
}));
