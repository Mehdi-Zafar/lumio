/** WCAG 2.2 contrast helpers, used to validate custom accent colors. */

export type Rgb = { r: number; g: number; b: number };

export function parseHex(hex: string): Rgb {
  const match = /^#?([0-9a-f]{6})$/i.exec(hex.trim());
  if (!match || match[1] === undefined) {
    throw new Error(`Not a 6-digit hex color: ${hex}`);
  }
  const value = Number.parseInt(match[1], 16);
  return { r: (value >> 16) & 255, g: (value >> 8) & 255, b: value & 255 };
}

export function toHex({ r, g, b }: Rgb): string {
  const part = (n: number) => Math.round(Math.min(255, Math.max(0, n))).toString(16).padStart(2, "0");
  return `#${part(r)}${part(g)}${part(b)}`;
}

function channel(value: number): number {
  const s = value / 255;
  return s <= 0.04045 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4;
}

export function relativeLuminance(hex: string): number {
  const { r, g, b } = parseHex(hex);
  return 0.2126 * channel(r) + 0.7152 * channel(g) + 0.0722 * channel(b);
}

export function contrastRatio(a: string, b: string): number {
  const la = relativeLuminance(a);
  const lb = relativeLuminance(b);
  const lighter = Math.max(la, lb);
  const darker = Math.min(la, lb);
  return (lighter + 0.05) / (darker + 0.05);
}

/** Mixes `hex` toward `target` by `amount` (0..1). */
export function mix(hex: string, target: string, amount: number): string {
  const a = parseHex(hex);
  const b = parseHex(target);
  return toHex({
    r: a.r + (b.r - a.r) * amount,
    g: a.g + (b.g - a.g) * amount,
    b: a.b + (b.b - a.b) * amount,
  });
}

/**
 * Returns the closest shade of `accent` (moving toward black or white) that reaches `minRatio`
 * against `background`. Used to derive readable accent text from any user-chosen accent.
 */
export function readableShade(accent: string, background: string, minRatio = 4.5): string {
  if (contrastRatio(accent, background) >= minRatio) {
    return accent.toLowerCase();
  }
  const towardDark = relativeLuminance(background) > 0.5;
  const target = towardDark ? "#000000" : "#ffffff";
  for (let step = 1; step <= 100; step += 1) {
    const candidate = mix(accent, target, step / 100);
    if (contrastRatio(candidate, background) >= minRatio) {
      return candidate;
    }
  }
  return target;
}

/** Text color (dark ink or white) that reads best on an accent fill. */
export function onAccentColor(accent: string, dark = "#1c1202", light = "#ffffff"): string {
  return contrastRatio(accent, dark) >= contrastRatio(accent, light) ? dark : light;
}

/** Accent choices offered in Customize. Null is the Lumio amber. */
export const ACCENT_PRESETS: ReadonlyArray<{ name: string; value: string | null; swatch: string }> = [
  { name: "Amber", value: null, swatch: "#ffb547" },
  { name: "Coral", value: "#ff7a59", swatch: "#ff7a59" },
  { name: "Lime", value: "#a8d95b", swatch: "#a8d95b" },
  { name: "Teal", value: "#3dd6c6", swatch: "#3dd6c6" },
  { name: "Sky", value: "#5ab0ff", swatch: "#5ab0ff" },
  { name: "Violet", value: "#a78bfa", swatch: "#a78bfa" },
];

/**
 * The text colors that go with a custom accent: ink on accent fills, and accent-colored text that stays
 * readable on each theme's raised surface (the hardest one to read on).
 */
export function accentTheme(accent: string): { onAccent: string; accentTextDark: string; accentTextLight: string } {
  const check = checkAccent(accent, { dark: "#222833", light: "#ebeef3" });
  return { onAccent: check.onAccent, accentTextDark: check.accentText.dark, accentTextLight: check.accentText.light };
}

export type AccentCheck = {
  accentText: { dark: string; light: string };
  onAccent: string;
  fillRatio: number;
  ok: boolean;
};

/** Validates a custom accent against both themes' surfaces. */
export function checkAccent(accent: string, surfaces = { dark: "#171b22", light: "#ffffff" }): AccentCheck {
  const onAccent = onAccentColor(accent);
  const fillRatio = contrastRatio(accent, onAccent);
  return {
    accentText: {
      dark: readableShade(accent, surfaces.dark),
      light: readableShade(accent, surfaces.light),
    },
    onAccent,
    fillRatio,
    ok: fillRatio >= 4.5,
  };
}
