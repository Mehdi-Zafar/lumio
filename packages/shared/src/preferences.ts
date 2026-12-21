import { z } from "zod";

/**
 * How a person has set Lumio up: appearance, dock, panels and saved arrangements. Stored in the browser and,
 * for accounts, on the server. Every field falls back to its default, so older or partial data stays usable.
 */

export const HexColor = z.string().regex(/^#[0-9a-fA-F]{6}$/);

export const ThemePreference = z.enum(["system", "light", "dark"]);
export const Density = z.enum(["compact", "comfortable", "spacious"]);
export type Density = z.infer<typeof Density>;
export const CornerStyle = z.enum(["sharp", "default", "round"]);
export type CornerStyle = z.infer<typeof CornerStyle>;
export const TileShape = z.enum(["wide", "classic", "square"]);
export type TileShape = z.infer<typeof TileShape>;
export const DockPosition = z.enum(["bottom", "top", "left", "right"]);
export type DockPosition = z.infer<typeof DockPosition>;
export const Ambience = z.enum(["none", "glow", "dusk"]);
export type Ambience = z.infer<typeof Ambience>;

/** Dock buttons whose order can be changed. More and Leave always come last. */
export const DockItem = z.enum(["mic", "camera", "share", "react", "hand", "moment", "catchup"]);
export type DockItem = z.infer<typeof DockItem>;
export const DEFAULT_DOCK_ORDER: DockItem[] = ["mic", "camera", "share", "react", "hand", "moment", "catchup"];

export const PanelName = z.enum(["outcomes", "chat", "notes", "agenda", "activities", "people", "catchup"]);
export type PanelName = z.infer<typeof PanelName>;

export const LayoutName = z.enum(["auto", "grid", "speaker", "sidebar", "spotlight"]);
export type LayoutName = z.infer<typeof LayoutName>;

export const PanelSide = z.enum(["right", "left"]);
export type PanelSide = z.infer<typeof PanelSide>;

export const PANEL_MIN_WIDTH = 280;
export const PANEL_MAX_WIDTH = 560;
export const PANEL_DEFAULT_WIDTH = 340;

export const CaptionPlacement = z.enum(["over", "below", "float"]);
export type CaptionPlacement = z.infer<typeof CaptionPlacement>;

const coordinate = z.number().finite().min(0).max(10_000);

export const FloatRect = z.object({ x: coordinate, y: coordinate, width: coordinate, height: coordinate });
export type FloatRect = z.infer<typeof FloatRect>;

export const Appearance = z.object({
  /** Null keeps the Lumio amber. */
  accent: HexColor.nullable().catch(null).default(null),
  density: Density.catch("comfortable").default("comfortable"),
  corners: CornerStyle.catch("default").default("default"),
  tile: TileShape.catch("wide").default("wide"),
  dock: DockPosition.catch("bottom").default("bottom"),
  ambience: Ambience.catch("none").default("none"),
});
export type Appearance = z.infer<typeof Appearance>;

export const PanelPrefs = z.object({
  side: PanelSide.catch("right").default("right"),
  width: z.number().min(PANEL_MIN_WIDTH).max(PANEL_MAX_WIDTH).catch(PANEL_DEFAULT_WIDTH).default(PANEL_DEFAULT_WIDTH),
  float: FloatRect.catch({ x: 24, y: 96, width: 360, height: 460 }).default({ x: 24, y: 96, width: 360, height: 460 }),
  captions: CaptionPlacement.catch("over").default("over"),
  /** Where floating captions sit, from the top left of the window. */
  captionsAt: z.object({ x: coordinate, y: coordinate }).catch({ x: 48, y: 120 }).default({ x: 48, y: 120 }),
});
export type PanelPrefs = z.infer<typeof PanelPrefs>;

/** A saved arrangement of the call screen. */
export const Preset = z.object({
  id: z.string().max(40),
  name: z.string().trim().min(1, "Name the arrangement.").max(40),
  layout: LayoutName,
  panel: PanelName.nullable(),
  side: PanelSide,
  width: z.number().min(PANEL_MIN_WIDTH).max(PANEL_MAX_WIDTH),
  dock: DockPosition,
  captions: z.boolean(),
});
export type Preset = z.infer<typeof Preset>;

export const MAX_PRESETS = 8;

/** A dock order that lists every button exactly once, keeping the order given. */
export function completeDockOrder(order: readonly DockItem[]): DockItem[] {
  const unique = [...new Set(order)].filter((item) => DEFAULT_DOCK_ORDER.includes(item));
  return [...unique, ...DEFAULT_DOCK_ORDER.filter((item) => !unique.includes(item))];
}

export const Preferences = z.object({
  theme: ThemePreference.catch("system").default("system"),
  appearance: Appearance.catch(() => Appearance.parse({})).default(() => Appearance.parse({})),
  dockOrder: z
    .array(DockItem)
    .catch(DEFAULT_DOCK_ORDER)
    .default(DEFAULT_DOCK_ORDER)
    .transform(completeDockOrder),
  panel: PanelPrefs.catch(() => PanelPrefs.parse({})).default(() => PanelPrefs.parse({})),
  presets: z.array(Preset).max(MAX_PRESETS).catch([]).default([]),
  /** A private note when you have been doing most of the talking. */
  talkNudge: z.boolean().catch(true).default(true),
});
export type Preferences = z.infer<typeof Preferences>;

export const defaultPreferences = (): Preferences => Preferences.parse({});
