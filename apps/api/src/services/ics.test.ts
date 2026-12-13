import { describe, expect, it } from "vitest";
import { buildIcs, escapeText, fold } from "./ics";

const build = (timeZone: string, recurrence: "none" | "weekdays" = "none") =>
  buildIcs({
    uid: "abc",
    title: "Plan; review, and\nmore",
    url: "http://localhost:5173/m/abc-defg-hij",
    schedule: { startsAt: "2026-06-02T08:00:00Z", durationMinutes: 45, timeZone, recurrence },
    now: new Date("2026-05-01T00:00:00Z"),
  });

describe("calendar files", () => {
  it("writes local times with the zone's clock changes", () => {
    const ics = build("Europe/London", "weekdays");
    expect(ics).toContain("DTSTART;TZID=Europe/London:20260602T090000");
    expect(ics).toContain("DTEND;TZID=Europe/London:20260602T094500");
    expect(ics).toContain("RRULE:FREQ=WEEKLY;BYDAY=MO,TU,WE,TH,FR");
    // Clocks go forward at 01:00 local on 29 March 2026.
    expect(ics).toContain("BEGIN:DAYLIGHT\r\nDTSTART:20260329T010000\r\nTZOFFSETFROM:+0000\r\nTZOFFSETTO:+0100");
  });

  it("handles a zone with a half-hour offset and no changes", () => {
    const ics = build("Asia/Kolkata");
    expect(ics).toContain("DTSTART;TZID=Asia/Kolkata:20260602T133000");
    expect(ics).toContain("TZOFFSETTO:+0530");
    expect(ics).not.toContain("BEGIN:DAYLIGHT");
    expect(ics).not.toContain("RRULE");
  });

  it("escapes text and folds long lines without splitting characters", () => {
    expect(escapeText("a;b,c\\d\ne")).toBe("a\\;b\\,c\\\\d\\ne");
    const folded = fold(`SUMMARY:${"é".repeat(100)}`);
    expect(folded.split("\r\n ").join("")).toBe(`SUMMARY:${"é".repeat(100)}`);
    expect(folded.split("\r\n").every((line) => Buffer.byteLength(line) <= 75)).toBe(true);
  });
});
