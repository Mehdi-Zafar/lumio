import { describe, expect, it } from "vitest";
import { fitGrid } from "./grid-fit";

describe("fitGrid", () => {
  it("puts two people side by side on a wide screen", () => {
    expect(fitGrid(2, 1400, 700).columns).toBe(2);
  });

  it("stacks two people on a phone in portrait", () => {
    expect(fitGrid(2, 360, 640).columns).toBe(1);
  });

  it("uses a single row on an ultrawide screen for a small call", () => {
    expect(fitGrid(4, 3400, 900).columns).toBe(4);
  });

  it("makes a 3x3 for nine people on a 16:9 stage", () => {
    const fit = fitGrid(9, 1600, 900);
    expect(fit.columns).toBe(3);
    expect(fit.rows).toBe(3);
  });

  it("handles an empty or collapsed container", () => {
    expect(fitGrid(0, 100, 100).columns).toBe(1);
    expect(fitGrid(3, 0, 0).columns).toBe(1);
  });
});
