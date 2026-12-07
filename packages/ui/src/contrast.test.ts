import { describe, expect, it } from "vitest";
import { checkAccent, contrastRatio, onAccentColor, readableShade } from "./contrast";
import { resolveTheme } from "./theme";
import { themeBootScript } from "./theme-boot";

describe("contrast", () => {
  it("computes the WCAG ratio for black on white", () => {
    expect(contrastRatio("#000000", "#ffffff")).toBeCloseTo(21, 5);
  });

  it("darkens amber until it is readable on white (matches DESIGN.md's light accent text)", () => {
    const shade = readableShade("#ffb547", "#ffffff");
    expect(contrastRatio(shade, "#ffffff")).toBeGreaterThanOrEqual(4.5);
  });

  it("keeps amber as-is on the dark surface", () => {
    expect(readableShade("#ffb547", "#171b22")).toBe("#ffb547");
  });

  it("picks white text on a deep accent and dark ink on a pale one", () => {
    expect(onAccentColor("#1d3fbf")).toBe("#ffffff");
    expect(onAccentColor("#ffb547")).toBe("#1c1202");
  });

  it("flags an accent whose fill cannot carry readable text", () => {
    expect(checkAccent("#ffb547").ok).toBe(true);
    expect(checkAccent("#7a7a7a").ok).toBe(false);
  });
});

describe("theme", () => {
  it("follows the OS in system mode", () => {
    expect(resolveTheme("system", true)).toBe("dark");
    expect(resolveTheme("system", false)).toBe("light");
    expect(resolveTheme("light", true)).toBe("light");
  });

  it("boot script applies the stored theme before render", () => {
    const store = new Map<string, string>([["lumio.theme", "dark"]]);
    const dataset: Record<string, string> = {};
    const style = new Map<string, string>();
    const scope = {
      localStorage: { getItem: (key: string) => store.get(key) ?? null },
      matchMedia: () => ({ matches: false }),
      document: { documentElement: { dataset, style: { setProperty: (k: string, v: string) => style.set(k, v) } } },
    };
    new Function("localStorage", "matchMedia", "document", themeBootScript)(
      scope.localStorage,
      scope.matchMedia,
      scope.document,
    );
    expect(dataset.theme).toBe("dark");
    expect(dataset.themeMode).toBe("dark");
  });
});
