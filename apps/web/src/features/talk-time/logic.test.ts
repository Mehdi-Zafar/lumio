import { describe, expect, it } from "vitest";
import { addSample, emptyTotals, NUDGE_WINDOW_SECONDS, share, shouldNudge, type TalkSample } from "./logic";

const seconds = (count: number, sample: TalkSample) => Array.from({ length: count }, () => sample);
const me: TalkSample = { me: true, speakers: 1 };
const other: TalkSample = { me: false, speakers: 1 };
const quiet: TalkSample = { me: false, speakers: 0 };

describe("talk time", () => {
  it("counts your seconds against everyone's speech", () => {
    const totals = [me, me, other, quiet, { me: true, speakers: 2 }].reduce(addSample, emptyTotals);
    expect(totals).toMatchObject({ mine: 3, all: 5 });
    expect(share(totals)).toBe(60);
    expect(share(emptyTotals)).toBe(0);
  });

  it("keeps only the last few minutes for the nudge", () => {
    const totals = seconds(NUDGE_WINDOW_SECONDS + 10, me).reduce(addSample, emptyTotals);
    expect(totals.recent).toHaveLength(NUDGE_WINDOW_SECONDS);
    expect(totals.mine).toBe(NUDGE_WINDOW_SECONDS + 10);
  });

  it("nudges only in a group, after real talking, when you have had most of it", () => {
    const mostlyMe = [...seconds(80, me), ...seconds(30, other)];
    expect(shouldNudge(mostlyMe, 4)).toBe(true);
    expect(shouldNudge(mostlyMe, 2)).toBe(false);
    expect(shouldNudge(seconds(40, me), 4)).toBe(false);
    expect(shouldNudge([...seconds(50, me), ...seconds(50, other)], 4)).toBe(false);
  });
});
