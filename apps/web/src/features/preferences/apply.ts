import type { Appearance } from "@lumio/shared";
import { accentTheme, APPEARANCE_STORAGE_KEY } from "@lumio/ui";

const RADIUS_SCALE = { sharp: 0.35, default: 1, round: 1.35 } as const;
const DENSITY = { compact: 0.9, comfortable: 1, spacious: 1.12 } as const;

/** Puts the chosen appearance on the page, and keeps what the boot script needs for the next load. */
export function applyAppearance(appearance: Appearance, root: HTMLElement = document.documentElement): void {
  const accent = appearance.accent;
  const colors = accent ? accentTheme(accent) : null;
  const variables: Record<string, string | null> = {
    "--accent": accent,
    "--on-accent": colors?.onAccent ?? null,
    "--accent-text-dark": colors?.accentTextDark ?? null,
    "--accent-text-light": colors?.accentTextLight ?? null,
    "--radius-scale": String(RADIUS_SCALE[appearance.corners]),
    "--density-choice": String(DENSITY[appearance.density]),
  };
  for (const [name, value] of Object.entries(variables)) {
    if (value === null) {
      root.style.removeProperty(name);
    } else {
      root.style.setProperty(name, value);
    }
  }
  if (accent) {
    root.dataset.accent = "custom";
  } else {
    delete root.dataset.accent;
  }
  root.dataset.ambience = appearance.ambience;
  root.dataset.dock = appearance.dock;
  try {
    localStorage.setItem(
      APPEARANCE_STORAGE_KEY,
      JSON.stringify({
        accent,
        ...colors,
        radiusScale: RADIUS_SCALE[appearance.corners],
        density: DENSITY[appearance.density],
        ambience: appearance.ambience,
        dock: appearance.dock,
      }),
    );
  } catch {
    // Storage can be unavailable (private mode); the choice still applies for this visit.
  }
}
