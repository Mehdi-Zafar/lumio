/** Turning a meeting into prompts and model replies back into results. No I/O, so it is easy to test. */

/** One thing said aloud or written in the meeting chat. */
export type Line = { id: string; at: Date; speaker: string; text: string; chat: boolean };

/** A line with the number the model cites it by. */
export type NumberedLine = Line & { number: number };

export function numbered(lines: readonly Line[]): NumberedLine[] {
  return lines.map((line, index) => ({ ...line, number: index + 1 }));
}

/** Time into the meeting, as "m:ss". */
export function clock(at: Date, start: Date): string {
  const seconds = Math.max(0, Math.floor((at.getTime() - start.getTime()) / 1000));
  return `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, "0")}`;
}

/** Newlines are flattened so nobody's words can pose as another numbered line. */
const flat = (text: string) => text.replace(/\s+/g, " ").trim();

export function render(lines: readonly NumberedLine[], start: Date): string {
  return lines
    .map((line) => `[${line.number}] ${clock(line.at, start)} ${flat(line.speaker)}${line.chat ? " (in chat)" : ""}: ${flat(line.text)}`)
    .join("\n");
}

/** Splits a long record into pieces a model with a small context can read, never splitting a line. */
export function chunk<T extends { speaker: string; text: string }>(lines: readonly T[], maxChars: number): T[][] {
  const pieces: T[][] = [];
  let current: T[] = [];
  let size = 0;
  for (const line of lines) {
    const length = line.speaker.length + line.text.length + 16;
    if (current.length > 0 && size + length > maxChars) {
      pieces.push(current);
      current = [];
      size = 0;
    }
    current.push(line);
    size += length;
  }
  if (current.length > 0) {
    pieces.push(current);
  }
  return pieces;
}

/** Points with real timestamps: one citing a line that does not exist is dropped. */
export function placePoints(
  points: ReadonlyArray<{ line: number; text: string }>,
  lines: readonly NumberedLine[],
): Array<{ number: number; at: string; text: string }> {
  const byNumber = new Map(lines.map((line) => [line.number, line]));
  return points
    .flatMap((point) => {
      const line = byNumber.get(point.line);
      const text = flat(point.text).slice(0, 400);
      return line && text ? [{ number: line.number, at: line.at.toISOString(), text }] : [];
    })
    .sort((a, b) => a.number - b.number);
}

const FILLER = new Set(["a", "an", "the", "to", "of", "on", "in", "for", "and", "will", "be", "is", "we", "our", "that", "this", "with", "by"]);

function words(text: string): Set<string> {
  return new Set(
    text
      .toLowerCase()
      .split(/[^\p{L}\p{N}]+/u)
      .filter((word) => word && !FILLER.has(word)),
  );
}

/** Whether two outcomes say much the same thing, so one is not proposed twice in different words. */
export function sameOutcome(a: string, b: string): boolean {
  const first = words(a);
  const second = words(b);
  if (first.size === 0 || second.size === 0) {
    return false;
  }
  const shared = [...first].filter((word) => second.has(word)).length;
  return shared / (first.size + second.size - shared) >= 0.6;
}

const NOBODY = new Set(["", "none", "null", "n/a", "unknown", "unassigned", "i", "we", "you", "team", "everyone", "someone"]);

/** The person a task was given to, or null when the model had no real name. */
export function ownerName(value: string): string | null {
  const name = flat(value).slice(0, 60);
  return NOBODY.has(name.toLowerCase()) ? null : name;
}
