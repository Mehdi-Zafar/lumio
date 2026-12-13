import { describe, expect, it } from "vitest";
import { describeRecurrence, instantOf, MeetingSchedule, nextOccurrence, wallClock } from "./schedule";
import type { Recurrence } from "./schedule";

const schedule = (startsAt: string, recurrence: Recurrence, timeZone = "Europe/London"): MeetingSchedule => ({
  startsAt,
  durationMinutes: 30,
  timeZone,
  recurrence,
});

const next = (input: MeetingSchedule, now: string) => nextOccurrence(input, new Date(now))?.toISOString() ?? null;

describe("meeting schedules", () => {
  it("keeps the wall-clock time across a daylight-saving change", () => {
    // 09:00 in London is 09:00 UTC in winter and 08:00 UTC in summer.
    const weekly = schedule("2026-03-24T09:00:00Z", "weekly");
    expect(next(weekly, "2026-03-25T00:00:00Z")).toBe("2026-03-31T08:00:00.000Z");
    expect(next(weekly, "2026-10-28T00:00:00Z")).toBe("2026-11-03T09:00:00.000Z");
  });

  it("moves a time that does not exist later, and takes the first of a repeated one", () => {
    // London skips 01:00-02:00 on 29 March 2026 and repeats it on 25 October.
    const skipped = instantOf({ year: 2026, month: 3, day: 29, hour: 1, minute: 30 }, "Europe/London");
    expect(wallClock(skipped, "Europe/London")).toMatchObject({ hour: 2, minute: 30 });
    const repeated = instantOf({ year: 2026, month: 10, day: 25, hour: 1, minute: 30 }, "Europe/London");
    expect(repeated.toISOString()).toBe("2026-10-25T00:30:00.000Z");
  });

  it("reports an occurrence that is still running, and nothing once a one-off is over", () => {
    const once = schedule("2026-06-01T09:00:00Z", "none");
    expect(next(once, "2026-06-01T09:29:00Z")).toBe("2026-06-01T09:00:00.000Z");
    expect(next(once, "2026-06-01T09:30:00Z")).toBeNull();
  });

  it("skips weekends for weekday meetings and short months for monthly ones", () => {
    // Friday 5 June 2026.
    expect(next(schedule("2026-06-05T09:00:00Z", "weekdays"), "2026-06-05T12:00:00Z")).toBe("2026-06-08T09:00:00.000Z");
    const monthEnd = schedule("2026-01-31T09:00:00Z", "monthly");
    expect(next(monthEnd, "2026-02-01T00:00:00Z")).toBe("2026-03-31T08:00:00.000Z");
  });

  it("counts fortnights from the first meeting", () => {
    expect(next(schedule("2026-01-06T09:00:00Z", "biweekly"), "2026-01-13T00:00:00Z")).toBe("2026-01-20T09:00:00.000Z");
  });

  it("rejects a weekday series that starts on a weekend, unknown zones and silly lengths", () => {
    expect(MeetingSchedule.safeParse(schedule("2026-06-06T09:00:00Z", "weekdays")).success).toBe(false);
    expect(MeetingSchedule.safeParse(schedule("2026-06-05T09:00:00Z", "none", "Mars/Olympus")).success).toBe(false);
    expect(MeetingSchedule.safeParse({ ...schedule("2026-06-05T09:00:00Z", "none"), durationMinutes: 1 }).success).toBe(false);
  });

  it("describes a repeat in words", () => {
    expect(describeRecurrence(schedule("2026-06-02T09:00:00Z", "weekly"))).toBe("Weekly on Tuesday");
    expect(describeRecurrence(schedule("2026-06-02T09:00:00Z", "none"))).toBe("");
  });
});
