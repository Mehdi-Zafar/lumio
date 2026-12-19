import { offsetInRecording, type Recording, type TranscriptSegment } from "@lumio/shared";

export type PlayPoint = { recordingId: string; seconds: number };

export type Line = TranscriptSegment & {
  /** The recording this line can be played in, and where; null if it was not recorded. */
  play: PlayPoint | null;
  /** Seconds since the meeting started, for lines outside any recording. */
  elapsed: number;
};

/** The first finished recording that covers this stretch of the meeting. */
export function findInRecordings(span: Pick<TranscriptSegment, "startedAt" | "endedAt">, recordings: Recording[]): PlayPoint | null {
  for (const recording of recordings) {
    const seconds = recording.status === "ready" ? offsetInRecording(span, recording) : null;
    if (seconds !== null) {
      return { recordingId: recording.id, seconds };
    }
  }
  return null;
}

/** What was being said at any point between two times. */
export function linesBetween(lines: Line[], from: string, to: string): Line[] {
  return lines.filter((line) => line.endedAt >= from && line.startedAt <= to);
}

export function buildLines(transcript: TranscriptSegment[], recordings: Recording[], sessionStartedAt: string): Line[] {
  const start = new Date(sessionStartedAt).getTime();
  return transcript.map((segment) => ({
    ...segment,
    play: findInRecordings(segment, recordings),
    elapsed: Math.max(0, (new Date(segment.startedAt).getTime() - start) / 1000),
  }));
}

/** The line being said at this point of a recording: the last one that has started. */
export function currentLineId(lines: Line[], recordingId: string, seconds: number): string | null {
  let current: string | null = null;
  for (const line of lines) {
    if (line.play?.recordingId === recordingId && line.play.seconds <= seconds + 0.25) {
      current = line.id;
    }
  }
  return current;
}

export function matches(query: string, ...fields: string[]): boolean {
  const needle = query.trim().toLocaleLowerCase();
  return needle === "" || fields.some((field) => field.toLocaleLowerCase().includes(needle));
}

/** Splits text around every case-insensitive match, so matches can be marked. */
export function highlight(text: string, query: string): Array<{ text: string; match: boolean }> {
  const needle = query.trim().toLocaleLowerCase();
  if (!needle) {
    return [{ text, match: false }];
  }
  const haystack = text.toLocaleLowerCase();
  // A few characters change length when lower-cased; marking by index would then be wrong.
  if (haystack.length !== text.length) {
    return [{ text, match: false }];
  }
  const parts: Array<{ text: string; match: boolean }> = [];
  let from = 0;
  for (let at = haystack.indexOf(needle); at !== -1; at = haystack.indexOf(needle, from)) {
    if (at > from) {
      parts.push({ text: text.slice(from, at), match: false });
    }
    parts.push({ text: text.slice(at, at + needle.length), match: true });
    from = at + needle.length;
  }
  if (from < text.length) {
    parts.push({ text: text.slice(from), match: false });
  }
  return parts;
}
