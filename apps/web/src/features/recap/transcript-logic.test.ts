import type { Recording, TranscriptSegment } from "@lumio/shared";
import { describe, expect, it } from "vitest";
import { buildLines, currentLineId, highlight, matches, linesBetween } from "./transcript-logic";

const at = (seconds: number) => new Date(Date.UTC(2026, 0, 1, 10, 0, 0) + seconds * 1000).toISOString();

const recording: Recording = { id: "r1", status: "ready", startedAt: at(60), createdAt: at(58), durationMs: 30_000, sizeBytes: 1 };

const segment = (id: string, from: number, to: number): TranscriptSegment => ({
  id,
  speakerId: null,
  speakerName: "Sara",
  text: `line ${id}`,
  startedAt: at(from),
  endedAt: at(to),
});

describe("meeting page transcript", () => {
  const lines = buildLines([segment("before", 10, 12), segment("first", 62, 65), segment("second", 70, 74)], [recording], at(0));

  it("places lines inside the recording and leaves the others unplayable", () => {
    expect(lines.map((line) => line.play?.seconds ?? null)).toEqual([null, 2, 10]);
    expect(lines[0]?.elapsed).toBe(10);
  });

  it("does not place lines in a recording that is not ready", () => {
    const pending = buildLines([segment("first", 62, 65)], [{ ...recording, status: "processing" }], at(0));
    expect(pending[0]?.play).toBeNull();
  });

  it("follows playback", () => {
    expect(currentLineId(lines, "r1", 0)).toBeNull();
    expect(currentLineId(lines, "r1", 2)).toBe("first");
    expect(currentLineId(lines, "r1", 9)).toBe("first");
    expect(currentLineId(lines, "r1", 25)).toBe("second");
    expect(currentLineId(lines, "other", 25)).toBeNull();
  });

  it("searches without regard to case and marks every match", () => {
    expect(matches("SARA", "Sara Ahmed")).toBe(true);
    expect(matches("budget", "the plan")).toBe(false);
    expect(highlight("Plan the plan", "plan")).toEqual([
      { text: "Plan", match: true },
      { text: " the ", match: false },
      { text: "plan", match: true },
    ]);
  });
});

describe("lines within a moment", () => {
  it("includes anything being said at either edge", () => {
    const at = (second: number) => new Date(Date.UTC(2026, 0, 1, 10, 0, second)).toISOString();
    const line = (id: string, from: number, to: number) => ({
      id,
      speakerId: "a",
      speakerName: "Ana",
      text: id,
      startedAt: at(from),
      endedAt: at(to),
      play: null,
      elapsed: from,
    });
    const lines = [line("before", 0, 4), line("into", 8, 12), line("inside", 15, 18), line("over", 28, 35), line("after", 41, 45)];
    expect(linesBetween(lines, at(10), at(40)).map((l) => l.id)).toEqual(["into", "inside", "over"]);
  });
});
