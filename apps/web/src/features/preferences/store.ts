import { defaultPreferences, Preferences } from "@lumio/shared";
import { create } from "zustand";
import { useThemeStore } from "@/lib/theme-store";
import { applyAppearance } from "./apply";

const STORAGE_KEY = "lumio.preferences";

function load(): Preferences {
  try {
    const stored = Preferences.safeParse(JSON.parse(localStorage.getItem(STORAGE_KEY) ?? "{}"));
    if (stored.success) {
      return { ...stored.data, theme: useThemeStore.getState().mode };
    }
  } catch {
    // Unreadable storage falls back to the defaults.
  }
  return { ...defaultPreferences(), theme: useThemeStore.getState().mode };
}

function save(preferences: Preferences): void {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(preferences));
  } catch {
    // Private mode: the choice lasts for this visit.
  }
}

type State = {
  preferences: Preferences;
  update: (change: Partial<Preferences>) => void;
  /** The Customize dialog, opened from the home page, the call menu and the command palette. */
  customizing: boolean;
  setCustomizing: (open: boolean) => void;
};

/** How this person has set Lumio up. Kept in the browser; `usePreferenceSync` copies it to their account. */
export const usePreferences = create<State>((set, get) => ({
  preferences: load(),
  update: (change) => {
    const preferences = { ...get().preferences, ...change };
    save(preferences);
    set({ preferences });
    applyAppearance(preferences.appearance);
    if (preferences.theme !== useThemeStore.getState().mode) {
      useThemeStore.getState().setMode(preferences.theme);
    }
  },
  customizing: false,
  setCustomizing: (customizing) => set({ customizing }),
}));

/** Applies what is stored, and keeps the theme switchers and the preferences in step. Call once at startup. */
export function startPreferences(): void {
  applyAppearance(usePreferences.getState().preferences.appearance);
  useThemeStore.subscribe(({ mode }) => {
    if (mode !== usePreferences.getState().preferences.theme) {
      usePreferences.getState().update({ theme: mode });
    }
  });
}
