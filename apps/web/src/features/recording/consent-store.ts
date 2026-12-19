import type { RoomState } from "@lumio/shared";
import { create } from "zustand";

/** The parts of the room state that need consent. */
type Captured = Pick<RoomState, "recording" | "transcription" | "assistant">;

type ConsentState = {
  /** What this person already knows is happening, so they are told once each time it starts. */
  known: Captured;
  /** Called by the notice, and when you start something yourself. */
  acknowledge: (state: Partial<Captured>) => void;
  /** Forgets whatever has stopped, so starting it again is announced again. */
  forgetStopped: (current: Captured) => void;
  reset: () => void;
};

const nothing: Captured = { recording: false, transcription: false, assistant: false };

export const useConsent = create<ConsentState>((set) => ({
  known: nothing,
  acknowledge: (state) => set((previous) => ({ known: { ...previous.known, ...state } })),
  forgetStopped: (current) =>
    set((previous) => ({
      known: {
        recording: previous.known.recording && current.recording,
        transcription: previous.known.transcription && current.transcription,
        assistant: previous.known.assistant && current.assistant,
      },
    })),
  reset: () => set({ known: nothing }),
}));
