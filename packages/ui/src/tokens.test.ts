import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import { contrastRatio } from "./contrast";

const root = fileURLToPath(new URL("../../../", import.meta.url));
const designMd = readFileSync(`${root}DESIGN.md`, "utf8");
const tokensCss = readFileSync(fileURLToPath(new URL("./tokens.css", import.meta.url)), "utf8");

type Theme = "dark" | "light";

/** Parses the color table in DESIGN.md: | --token | #dark | #light | use | */
function designTokens(): Array<{ token: string; dark: string; light: string }> {
  const rows = designMd.split("\n").filter((line) => /^\|\s*--[a-z][a-z-]*\s*\|/.test(line));
  return rows.map((line) => {
    const cells = line.split("|").map((cell) => cell.trim());
    return { token: cells[1] ?? "", dark: (cells[2] ?? "").toLowerCase(), light: (cells[3] ?? "").toLowerCase() };
  });
}

/** Collects declarations visible for a theme: the shared :root block, then the theme block. */
function cssValues(theme: Theme): Map<string, string> {
  const values = new Map<string, string>();
  const blocks = [...tokensCss.matchAll(/([^{}]+)\{([^{}]*)\}/g)];
  const applies = (selector: string) => {
    const withoutComments = selector.replace(/\/\*[\s\S]*?\*\//g, "");
    const parts = withoutComments.split(",").map((part) => part.trim());
    if (parts.some((part) => part === `:root[data-theme="${theme}"]`)) {
      return 2;
    }
    if (parts.some((part) => part === ":root")) {
      return 1;
    }
    return 0;
  };
  for (const pass of [1, 2]) {
    for (const block of blocks) {
      const selector = block[1] ?? "";
      if (selector.includes("@media") || applies(selector) !== pass) {
        continue;
      }
      for (const decl of (block[2] ?? "").matchAll(/(--[a-z0-9-]+)\s*:\s*([^;]+);/g)) {
        values.set(decl[1] ?? "", (decl[2] ?? "").trim().toLowerCase());
      }
    }
  }
  return values;
}

describe("design tokens", () => {
  const tokens = designTokens();

  it("reads the full DESIGN.md color table", () => {
    expect(tokens.map((t) => t.token)).toEqual([
      "--bg",
      "--surface",
      "--raised",
      "--line",
      "--text",
      "--muted",
      "--accent",
      "--accent-text",
      "--on-accent",
      "--teal",
      "--danger",
    ]);
  });

  for (const theme of ["dark", "light"] as const) {
    it(`matches DESIGN.md in the ${theme} theme`, () => {
      const css = cssValues(theme);
      for (const token of tokens) {
        expect(css.get(token.token), `${token.token} (${theme})`).toBe(token[theme]);
      }
    });

    it(`defines the four tile placeholders in the ${theme} theme`, () => {
      const expected = {
        dark: ["#243247", "#2f2a45", "#1f3a38", "#3a2c2a"],
        light: ["#d5e0f2", "#e2dcf4", "#d0ebe7", "#f3e0d8"],
      }[theme];
      const css = cssValues(theme);
      expect([1, 2, 3, 4].map((n) => css.get(`--tile-${n}`))).toEqual(expected);
    });

    it(`keeps body text and secondary text at WCAG AA in the ${theme} theme`, () => {
      const css = cssValues(theme);
      const text = css.get("--text") ?? "";
      const muted = css.get("--muted") ?? "";
      for (const background of ["--bg", "--surface", "--raised"]) {
        const bg = css.get(background) ?? "";
        expect(contrastRatio(text, bg)).toBeGreaterThanOrEqual(4.5);
        expect(contrastRatio(muted, bg)).toBeGreaterThanOrEqual(4.5);
      }
      expect(contrastRatio(css.get("--accent-text") ?? "", css.get("--surface") ?? "")).toBeGreaterThanOrEqual(4.5);
    });
  }

  it("keeps text on amber and on danger readable", () => {
    expect(contrastRatio("#1c1202", "#ffb547")).toBeGreaterThanOrEqual(4.5);
    expect(contrastRatio("#ffffff", "#c9243f")).toBeGreaterThanOrEqual(4.5);
  });
});
