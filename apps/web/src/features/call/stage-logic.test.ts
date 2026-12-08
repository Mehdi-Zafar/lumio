import { describe, expect, it } from "vitest";
import { handQueue, paginate, pickMain, resolveLayout, tilesPerPage } from "./stage-logic";

describe("resolveLayout", () => {
  it("uses grid for 1:1 and speaker for groups or shares", () => {
    expect(resolveLayout("auto", 2, false)).toBe("grid");
    expect(resolveLayout("auto", 5, false)).toBe("speaker");
    expect(resolveLayout("auto", 2, true)).toBe("speaker");
    expect(resolveLayout("spotlight", 9, false)).toBe("spotlight");
  });
});

describe("pagination", () => {
  it("fits 25 tiles on a large desktop stage and fewer on a phone", () => {
    expect(tilesPerPage(1400, 760, 200)).toBe(25);
    expect(tilesPerPage(360, 560, 150)).toBeLessThanOrEqual(10);
  });

  it("splits 50 participants into pages and clamps the page", () => {
    const people = Array.from({ length: 50 }, (_, i) => i);
    const first = paginate(people, 25, 0);
    expect(first.pages).toBe(2);
    expect(first.items).toHaveLength(25);
    expect(paginate(people, 25, 9).page).toBe(1);
  });
});

describe("pickMain", () => {
  const base = {
    pinned: null,
    keys: ["a:camera", "b:camera", "me:camera"],
    screenKeys: [] as string[],
    speakingRemoteKey: null,
    previousKey: null,
    firstRemoteKey: "a:camera",
  };

  it("prefers a pin, then a screen share, then the speaker", () => {
    expect(pickMain({ ...base, pinned: "b:camera", speakingRemoteKey: "a:camera" })).toBe("b:camera");
    expect(pickMain({ ...base, keys: [...base.keys, "b:screen_share"], screenKeys: ["b:screen_share"] })).toBe(
      "b:screen_share",
    );
    expect(pickMain({ ...base, speakingRemoteKey: "b:camera" })).toBe("b:camera");
  });

  it("stays on the last speaker during silence", () => {
    expect(pickMain({ ...base, previousKey: "b:camera" })).toBe("b:camera");
  });

  it("does not keep you on the main stage once someone else is here", () => {
    expect(pickMain({ ...base, previousKey: "me:camera", localKey: "me:camera" })).toBe("a:camera");
    expect(pickMain({ ...base, keys: ["me:camera"], firstRemoteKey: null, previousKey: "me:camera", localKey: "me:camera" })).toBe("me:camera");
  });

  it("drops a pin whose tile has gone", () => {
    expect(pickMain({ ...base, pinned: "gone:camera" })).toBe("a:camera");
  });
});

describe("handQueue", () => {
  it("orders hands by when they were raised", () => {
    const queue = handQueue([
      { identity: "c", at: 300 },
      { identity: "a", at: 100 },
      { identity: "b", at: 200 },
    ]);
    expect([...queue.entries()]).toEqual([
      ["a", 1],
      ["b", 2],
      ["c", 3],
    ]);
  });
});
