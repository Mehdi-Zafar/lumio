import { z } from "zod";

export const Recurrence = z.enum(["none", "daily", "weekdays", "weekly", "biweekly", "monthly"]);
export type Recurrence = z.infer<typeof Recurrence>;

export function isTimeZone(value: string): boolean {
  try {
    new Intl.DateTimeFormat("en-US", { timeZone: value });
    return true;
  } catch {
    return false;
  }
}

export const TimeZone = z.string().max(64).refine(isTimeZone, "That time zone is not recognised.");

/**
 * When a meeting happens. `startsAt` is the first occurrence as an instant; repeats keep the same wall-clock
 * time in `timeZone`, so a 09:00 standup stays at 09:00 across daylight-saving changes.
 */
export const MeetingSchedule = z
  .object({
    startsAt: z.iso.datetime({ offset: true, message: "Pick a date and time." }),
    durationMinutes: z.number().int().min(5, "Meetings last at least 5 minutes.").max(1440, "Meetings last at most 24 hours."),
    timeZone: TimeZone,
    recurrence: Recurrence.default("none"),
  })
  .refine((schedule) => schedule.recurrence !== "weekdays" || isWeekday(wallClock(new Date(schedule.startsAt), schedule.timeZone)), {
    message: "A weekday meeting has to start on a weekday.",
    path: ["startsAt"],
  });
export type MeetingSchedule = z.infer<typeof MeetingSchedule>;

export type WallClock = { year: number; month: number; day: number; hour: number; minute: number };

const formatters = new Map<string, Intl.DateTimeFormat>();

function formatterFor(timeZone: string): Intl.DateTimeFormat {
  let formatter = formatters.get(timeZone);
  if (!formatter) {
    formatter = new Intl.DateTimeFormat("en-US", {
      timeZone,
      hourCycle: "h23",
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
      hour: "2-digit",
      minute: "2-digit",
    });
    formatters.set(timeZone, formatter);
  }
  return formatter;
}

/** The date and time a clock in `timeZone` shows at this instant. */
export function wallClock(instant: Date, timeZone: string): WallClock {
  const parts = new Map(formatterFor(timeZone).formatToParts(instant).map((part) => [part.type, Number(part.value)]));
  return {
    year: parts.get("year") ?? 1970,
    month: parts.get("month") ?? 1,
    day: parts.get("day") ?? 1,
    hour: parts.get("hour") ?? 0,
    minute: parts.get("minute") ?? 0,
  };
}

const asUtcMillis = (clock: WallClock) => Date.UTC(clock.year, clock.month - 1, clock.day, clock.hour, clock.minute);

/** Minutes the zone is ahead of UTC at this instant. */
export function offsetMinutes(instant: Date, timeZone: string): number {
  const toMinute = Math.floor(instant.getTime() / 60_000) * 60_000;
  return Math.round((asUtcMillis(wallClock(instant, timeZone)) - toMinute) / 60_000);
}

/**
 * The instant a clock in `timeZone` shows `clock`. A time skipped by a spring-forward change moves later by
 * the size of the gap; a time that happens twice resolves to the first one.
 */
export function instantOf(clock: WallClock, timeZone: string): Date {
  const local = asUtcMillis(clock);
  const before = offsetMinutes(new Date(local - 86_400_000), timeZone);
  const after = offsetMinutes(new Date(local + 86_400_000), timeZone);
  const candidates = [...new Set([before, after])].map((offset) => new Date(local - offset * 60_000));
  const exact = candidates.filter((candidate) => asUtcMillis(wallClock(candidate, timeZone)) === local);
  if (exact.length > 0) {
    return exact.sort((a, b) => a.getTime() - b.getTime())[0] ?? new Date(local);
  }
  return new Date(local - before * 60_000);
}

const DAY_MS = 86_400_000;
/** Calendar day number (days since 1970) of a wall-clock date, ignoring the time. */
const dayNumber = (clock: WallClock) => Math.floor(Date.UTC(clock.year, clock.month - 1, clock.day) / DAY_MS);
const weekdayOf = (day: number) => new Date(day * DAY_MS).getUTCDay();

function isWeekday(clock: WallClock): boolean {
  const weekday = weekdayOf(dayNumber(clock));
  return weekday !== 0 && weekday !== 6;
}

function repeatsOn(recurrence: Recurrence, first: number, day: number): boolean {
  switch (recurrence) {
    case "none":
      return day === first;
    case "daily":
      return true;
    case "weekdays":
      return weekdayOf(day) !== 0 && weekdayOf(day) !== 6;
    case "weekly":
      return (day - first) % 7 === 0;
    case "biweekly":
      return (day - first) % 14 === 0;
    case "monthly":
      // Months without that day are skipped, as calendar apps do for the same RRULE.
      return new Date(day * DAY_MS).getUTCDate() === new Date(first * DAY_MS).getUTCDate();
  }
}

/** The start of the first occurrence that has not finished by `now`, or null when the series is over. */
export function nextOccurrence(schedule: MeetingSchedule, now: Date): Date | null {
  const start = new Date(schedule.startsAt);
  const duration = schedule.durationMinutes * 60_000;
  if (start.getTime() + duration > now.getTime()) {
    return start;
  }
  if (schedule.recurrence === "none") {
    return null;
  }
  const firstClock = wallClock(start, schedule.timeZone);
  const first = dayNumber(firstClock);
  const from = Math.max(first + 1, dayNumber(wallClock(now, schedule.timeZone)) - 2);
  // The longest gap between monthly repeats on the 31st is two months.
  for (let day = from; day < from + 100; day += 1) {
    if (!repeatsOn(schedule.recurrence, first, day)) {
      continue;
    }
    const date = new Date(day * DAY_MS);
    const instant = instantOf(
      { ...firstClock, year: date.getUTCFullYear(), month: date.getUTCMonth() + 1, day: date.getUTCDate() },
      schedule.timeZone,
    );
    if (instant.getTime() + duration > now.getTime()) {
      return instant;
    }
  }
  return null;
}

/** "Weekly on Tuesday", "Every weekday", or "" for a one-off. */
export function describeRecurrence(schedule: MeetingSchedule, locale = "en-US"): string {
  const start = new Date(schedule.startsAt);
  const weekday = new Intl.DateTimeFormat(locale, { weekday: "long", timeZone: schedule.timeZone }).format(start);
  switch (schedule.recurrence) {
    case "none":
      return "";
    case "daily":
      return "Every day";
    case "weekdays":
      return "Every weekday";
    case "weekly":
      return `Weekly on ${weekday}`;
    case "biweekly":
      return `Every 2 weeks on ${weekday}`;
    case "monthly":
      return `Monthly on day ${wallClock(start, schedule.timeZone).day}`;
  }
}
