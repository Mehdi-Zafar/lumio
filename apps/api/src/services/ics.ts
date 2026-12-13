import { offsetMinutes, wallClock, type MeetingSchedule, type Recurrence } from "@lumio/shared";

const RULES: Record<Recurrence, string | null> = {
  none: null,
  daily: "FREQ=DAILY",
  weekdays: "FREQ=WEEKLY;BYDAY=MO,TU,WE,TH,FR",
  weekly: "FREQ=WEEKLY",
  biweekly: "FREQ=WEEKLY;INTERVAL=2",
  monthly: "FREQ=MONTHLY",
};

/** How many years of clock changes are written into the file's time zone definition. */
const ZONE_YEARS = 3;
const DAY_MS = 86_400_000;

const pad = (value: number, width = 2) => String(value).padStart(width, "0");

const utcStamp = (date: Date) => date.toISOString().replace(/[-:]/g, "").replace(/\.\d{3}/, "");

function localStamp(date: Date, timeZone: string): string {
  const clock = wallClock(date, timeZone);
  return `${pad(clock.year, 4)}${pad(clock.month)}${pad(clock.day)}T${pad(clock.hour)}${pad(clock.minute)}00`;
}

function offsetText(minutes: number): string {
  const size = Math.abs(minutes);
  return `${minutes < 0 ? "-" : "+"}${pad(Math.floor(size / 60))}${pad(size % 60)}`;
}

type Transition = { at: Date; from: number; to: number };

/** Instants where the zone's offset changes, found day by day and narrowed to the minute. */
function transitions(timeZone: string, start: Date, years: number): Transition[] {
  const found: Transition[] = [];
  let day = Date.UTC(start.getUTCFullYear(), 0, 1);
  const end = Date.UTC(start.getUTCFullYear() + years, 0, 1);
  let offset = offsetMinutes(new Date(day), timeZone);
  for (; day < end; day += DAY_MS) {
    const next = offsetMinutes(new Date(day + DAY_MS), timeZone);
    if (next === offset) {
      continue;
    }
    let low = day;
    let high = day + DAY_MS;
    while (high - low > 60_000) {
      const middle = low + Math.floor((high - low) / 120_000) * 60_000;
      if (offsetMinutes(new Date(middle), timeZone) === offset) {
        low = middle;
      } else {
        high = middle;
      }
    }
    found.push({ at: new Date(high), from: offset, to: next });
    offset = next;
  }
  return found;
}

/** A VTIMEZONE block, so calendar apps repeat the meeting at the same local time across clock changes. */
function zoneLines(timeZone: string, start: Date): string[] {
  const initial = offsetMinutes(new Date(Date.UTC(start.getUTCFullYear(), 0, 1)), timeZone);
  const block = (kind: "STANDARD" | "DAYLIGHT", onset: string, from: number, to: number) => [
    `BEGIN:${kind}`,
    `DTSTART:${onset}`,
    `TZOFFSETFROM:${offsetText(from)}`,
    `TZOFFSETTO:${offsetText(to)}`,
    `END:${kind}`,
  ];
  return [
    "BEGIN:VTIMEZONE",
    `TZID:${timeZone}`,
    ...block("STANDARD", "19700101T000000", initial, initial),
    ...transitions(timeZone, start, ZONE_YEARS).flatMap((change) => {
      // The onset is written as the clock read just before the change.
      const before = new Date(change.at.getTime() + change.from * 60_000).toISOString().slice(0, 19).replace(/[-:]/g, "");
      return block(change.to > change.from ? "DAYLIGHT" : "STANDARD", before, change.from, change.to);
    }),
    "END:VTIMEZONE",
  ];
}

export function escapeText(value: string): string {
  return value.replace(/\\/g, "\\\\").replace(/\r?\n/g, "\\n").replace(/([;,])/g, "\\$1");
}

/** Lines are folded at 75 bytes without splitting a character (RFC 5545 §3.1). */
export function fold(line: string): string {
  const parts: string[] = [];
  let current = "";
  let bytes = 0;
  for (const character of line) {
    const size = Buffer.byteLength(character);
    if (bytes + size > (parts.length === 0 ? 75 : 74)) {
      parts.push(current);
      current = "";
      bytes = 0;
    }
    current += character;
    bytes += size;
  }
  parts.push(current);
  return parts.join("\r\n ");
}

export function buildIcs(input: { uid: string; title: string; url: string; schedule: MeetingSchedule; now?: Date }): string {
  const { schedule } = input;
  const start = new Date(schedule.startsAt);
  const end = new Date(start.getTime() + schedule.durationMinutes * 60_000);
  const zone = schedule.timeZone;
  const rule = RULES[schedule.recurrence];
  const lines = [
    "BEGIN:VCALENDAR",
    "VERSION:2.0",
    "PRODID:-//Lumio//Meetings//EN",
    "CALSCALE:GREGORIAN",
    "METHOD:PUBLISH",
    ...zoneLines(zone, start),
    "BEGIN:VEVENT",
    `UID:${input.uid}@lumio`,
    `DTSTAMP:${utcStamp(input.now ?? new Date())}`,
    `DTSTART;TZID=${zone}:${localStamp(start, zone)}`,
    `DTEND;TZID=${zone}:${localStamp(end, zone)}`,
    ...(rule ? [`RRULE:${rule}`] : []),
    `SUMMARY:${escapeText(input.title)}`,
    `DESCRIPTION:${escapeText(`Join with Lumio: ${input.url}`)}`,
    `LOCATION:${escapeText(input.url)}`,
    `URL:${input.url}`,
    "END:VEVENT",
    "END:VCALENDAR",
  ];
  return `${lines.map(fold).join("\r\n")}\r\n`;
}
