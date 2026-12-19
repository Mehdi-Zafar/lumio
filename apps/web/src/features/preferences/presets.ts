import { PANEL_DEFAULT_WIDTH, type Preset } from "@lumio/shared";
import { useCallUi } from "@/features/call/call-store";
import { useCaptions } from "@/features/captions/caption-store";
import { usePreferences } from "./store";

const base = { side: "right", width: PANEL_DEFAULT_WIDTH, dock: "bottom" } as const;

/** The arrangements that come with Lumio. People can save their own beside them. */
export const BUILT_IN_PRESETS: Preset[] = [
  { ...base, id: "presenting", name: "Presenting", layout: "sidebar", panel: null, captions: true },
  { ...base, id: "workshop", name: "Workshop", layout: "grid", panel: "agenda", width: 400, captions: true },
  { ...base, id: "focus", name: "Focus", layout: "speaker", panel: null, captions: false },
];

/** Arranges the call screen as the preset says. */
export function applyPreset(preset: Preset): void {
  const ui = useCallUi.getState();
  const { preferences, update } = usePreferences.getState();
  update({
    panel: { ...preferences.panel, side: preset.side, width: preset.width },
    appearance: { ...preferences.appearance, dock: preset.dock },
  });
  ui.closeFloating();
  ui.setLayout(preset.layout);
  ui.setPanel(preset.panel);
  useCaptions.getState().setVisible(preset.captions);
}

/** The arrangement on screen now, to save under a name. */
export function currentPreset(name: string): Preset {
  const ui = useCallUi.getState();
  const { panel, appearance } = usePreferences.getState().preferences;
  return {
    id: crypto.randomUUID(),
    name,
    layout: ui.layout,
    panel: ui.panel,
    side: panel.side,
    width: panel.width,
    dock: appearance.dock,
    captions: useCaptions.getState().visible,
  };
}
