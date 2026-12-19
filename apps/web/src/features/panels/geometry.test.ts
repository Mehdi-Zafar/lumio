import { describe, expect, it } from "vitest";
import { clampRect, resizedWidth } from "./geometry";

const screen = { width: 1280, height: 720 };

describe("panel geometry", () => {
  it("leaves a panel that fits where it is", () => {
    const rect = { x: 100, y: 120, width: 360, height: 400 };
    expect(clampRect(rect, screen)).toEqual(rect);
  });

  it("brings a panel back on screen, shrinking it when the window is small", () => {
    expect(clampRect({ x: 3000, y: 3000, width: 360, height: 400 }, screen)).toEqual({ x: 912, y: 312, width: 360, height: 400 });
    expect(clampRect({ x: 0, y: 0, width: 900, height: 900 }, { width: 600, height: 500 })).toEqual({ x: 8, y: 8, width: 584, height: 484 });
    expect(clampRect({ x: 0, y: 0, width: 10, height: 10 }, screen)).toMatchObject({ width: 280, height: 280 });
  });

  it("widens the docked panel when its inner edge is dragged away from its side", () => {
    expect(resizedWidth(340, -60, "right", 1280)).toBe(400);
    expect(resizedWidth(340, -60, "left", 1280)).toBe(280);
    expect(resizedWidth(340, 900, "left", 1280)).toBe(560);
    expect(resizedWidth(340, -900, "right", 900)).toBe(450);
  });
});
