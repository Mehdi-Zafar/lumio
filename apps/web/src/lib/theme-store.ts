import { applyTheme, readStoredTheme, storeTheme, watchSystemTheme, type ThemeMode } from "@lumio/ui";
import { create } from "zustand";

type ThemeState = {
  mode: ThemeMode;
  resolved: "light" | "dark";
  setMode: (mode: ThemeMode) => void;
};

export const useThemeStore = create<ThemeState>((set) => ({
  mode: readStoredTheme(),
  resolved: document.documentElement.dataset.theme === "dark" ? "dark" : "light",
  setMode: (mode) => {
    storeTheme(mode);
    const resolved = applyTheme(mode);
    set({ mode, resolved });
  },
}));

/** Re-applies the theme whenever the OS scheme changes while in System mode. Call once at startup. */
export function startThemeSync(): () => void {
  return watchSystemTheme(() => {
    const { mode } = useThemeStore.getState();
    if (mode === "system") {
      const resolved = applyTheme("system");
      useThemeStore.setState({ resolved });
    }
  });
}
