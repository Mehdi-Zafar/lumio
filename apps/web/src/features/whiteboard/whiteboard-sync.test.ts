import { describe, expect, it } from "vitest";
import { changedElements, isNewer, mergeElements, type BoardElement } from "./whiteboard-sync";

const shape = (id: string, version: number, extra: Partial<BoardElement> = {}): BoardElement => ({
  id,
  type: "rectangle",
  version,
  versionNonce: 100,
  index: id,
  ...extra,
});

describe("whiteboard sharing", () => {
  it("prefers the higher version, then the lower nonce", () => {
    expect(isNewer(shape("a", 2), shape("a", 1))).toBe(true);
    expect(isNewer(shape("a", 1), shape("a", 2))).toBe(false);
    expect(isNewer(shape("a", 1, { versionNonce: 5 }), shape("a", 1))).toBe(true);
    expect(isNewer(shape("a", 1), shape("a", 1))).toBe(false);
  });

  it("writes only what changed here", () => {
    const shared = new Map([["a", shape("a", 3)]]);
    const changed = changedElements([shape("a", 3), shape("b", 1)], (id) => shared.get(id));
    expect(changed.map((element) => element.id)).toEqual(["b"]);
    expect(changedElements([shape("a", 2)], (id) => shared.get(id))).toEqual([]);
  });

  it("merges by version and keeps stacking order", () => {
    const merged = mergeElements([shape("b", 5), shape("c", 1)], [shape("b", 4), shape("c", 2), shape("a", 1)]);
    expect(merged.map((element) => [element.id, element.version])).toEqual([
      ["a", 1],
      ["b", 5],
      ["c", 2],
    ]);
  });

  it("never accepts or shares embeds and images", () => {
    expect(mergeElements([], [shape("a", 1, { type: "embeddable" }), shape("b", 1, { type: "iframe" })])).toEqual([]);
    expect(changedElements([shape("c", 1, { type: "image" })], () => undefined)).toEqual([]);
  });
});
