import { describe, expect, it } from "vitest";
import { ChannelName, mentionedIds, searchTerms } from "./chat";

describe("chat helpers", () => {
  it("finds each mentioned id once", () => {
    expect(mentionedIds("<@a> hi <@b_2> and <@a> again, not <@bad id>")).toEqual(["a", "b_2"]);
  });

  it("splits search queries into unique lowercase words", () => {
    expect(searchTerms("Launch PLAN, launch-day: café")).toEqual(["launch", "plan", "day", "café"]);
    expect(searchTerms("   ")).toEqual([]);
  });

  it("normalises channel names", () => {
    expect(ChannelName.parse("  Launch-Plan ")).toBe("launch-plan");
    expect(ChannelName.parse("#Design  Review")).toBe("design-review");
    expect(ChannelName.safeParse("café!").success).toBe(false);
  });
});
