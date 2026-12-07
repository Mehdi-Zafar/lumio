import { describe, expect, it } from "vitest";
import { describePresent, extractMeetingCode, generateMeetingCode, MeetingCode } from "./meetings";

describe("meeting codes", () => {
  it("generates codes that validate", () => {
    let seed = 7;
    const random = (max: number) => {
      seed = (seed * 9301 + 49297) % 233280;
      return Math.floor((seed / 233280) * max);
    };
    for (let i = 0; i < 50; i += 1) {
      expect(MeetingCode.safeParse(generateMeetingCode(random)).success).toBe(true);
    }
  });

  it("extracts a code from an invite link or bare input", () => {
    expect(extractMeetingCode("https://lumio.app/m/kqd-mvwx-pta?x=1")).toBe("kqd-mvwx-pta");
    expect(extractMeetingCode("  KQD-MVWX-PTA ")).toBe("kqd-mvwx-pta");
    expect(extractMeetingCode("hello")).toBeNull();
  });
});

describe("describePresent", () => {
  it("matches the pre-join copy", () => {
    expect(describePresent([])).toBe("No one else is here yet.");
    expect(describePresent(["Sara Ahmed"])).toBe("Sara is already here.");
    expect(describePresent(["Sara Ahmed", "Bilal Khan", "Hina Noor", "Daniyal Raza"])).toBe(
      "Sara, Bilal and 2 others are already here.",
    );
  });
});
