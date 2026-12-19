import { useEffect, useRef } from "react";
import { create } from "zustand";

export type Command = {
  id: string;
  title: string;
  group: string;
  /** Other words people might type for it. */
  keywords?: string;
  /** Why it cannot run right now; it is still listed, with the reason. */
  disabled?: string | null;
  run: () => void;
};

type Source = () => Command[];

type State = {
  open: boolean;
  setOpen: (open: boolean) => void;
  sources: Set<Source>;
  register: (source: Source) => () => void;
  /** Set while a call is on screen, so commands that would drop the call are left out. */
  inCall: boolean;
  setInCall: (inCall: boolean) => void;
};

export const useCommandStore = create<State>((set, get) => ({
  open: false,
  setOpen: (open) => set({ open }),
  sources: new Set(),
  register: (source) => {
    get().sources.add(source);
    return () => {
      get().sources.delete(source);
    };
  },
  inCall: false,
  setInCall: (inCall) => set({ inCall }),
}));

/** Offers commands to the palette while the caller is mounted. `build` is read each time the palette opens. */
export function useCommands(build: () => Command[]): void {
  const latest = useRef(build);
  latest.current = build;
  const register = useCommandStore((state) => state.register);
  useEffect(() => register(() => latest.current()), [register]);
}

/** Commands matching every word typed, in the order they were offered. */
export function searchCommands(commands: readonly Command[], query: string): Command[] {
  const words = query.toLowerCase().split(/\s+/).filter(Boolean);
  return commands.filter((command) => {
    const haystack = `${command.title} ${command.group} ${command.keywords ?? ""}`.toLowerCase();
    return words.every((word) => haystack.includes(word));
  });
}
