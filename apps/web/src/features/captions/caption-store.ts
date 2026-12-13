import type { CaptionMessage } from "@lumio/shared";
import { create } from "zustand";

export type CaptionSize = "small" | "medium" | "large";

const PREFS_KEY = "lumio.captions";
/** How long a line stays on screen. */
export const CAPTION_VISIBLE_MS = 9000;
const MAX_LINES = 3;

type Prefs = { visible: boolean; size: CaptionSize };

function loadPrefs(): Prefs {
  const fallback: Prefs = { visible: true, size: "medium" };
  try {
    const stored = JSON.parse(localStorage.getItem(PREFS_KEY) ?? "null") as Partial<Prefs> | null;
    return {
      visible: typeof stored?.visible === "boolean" ? stored.visible : fallback.visible,
      size: stored?.size === "small" || stored?.size === "large" ? stored.size : fallback.size,
    };
  } catch {
    return fallback;
  }
}

type CaptionState = Prefs & {
  lines: CaptionMessage[];
  setVisible: (visible: boolean) => void;
  setSize: (size: CaptionSize) => void;
  add: (line: CaptionMessage) => void;
  clear: () => void;
};

export const useCaptions = create<CaptionState>((set, get) => {
  const save = () => {
    const { visible, size } = get();
    localStorage.setItem(PREFS_KEY, JSON.stringify({ visible, size }));
  };
  return {
    ...loadPrefs(),
    lines: [],
    setVisible: (visible) => {
      set({ visible });
      save();
    },
    setSize: (size) => {
      set({ size });
      save();
    },
    add: (line) => {
      set((state) => ({ lines: [...state.lines.filter((other) => other.id !== line.id), line].slice(-MAX_LINES) }));
      window.setTimeout(() => set((state) => ({ lines: state.lines.filter((other) => other !== line) })), CAPTION_VISIBLE_MS);
    },
    clear: () => set({ lines: [] }),
  };
});
