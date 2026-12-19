import { describe, expect, it } from "vitest";
import { offsetInRecording, parseRoomState, type Recording } from "./recording";

const at = (seconds: number) => new Date(Date.UTC(2026, 0, 1, 10, 0, 0) + seconds * 1000).toISOString();
const recording: Recording = { id: "r", status: "ready", startedAt: at(100), createdAt: at(98), durationMs: 60_000, sizeBytes: 1 };
const offset = (from: number, to: number) => offsetInRecording({ startedAt: at(from), endedAt: at(to) }, recording);

describe("recordings", () => {
  it("places a line by when it was said", () => {
    expect(offset(112, 115)).toBe(12);
    // Began just before the recording did: play from the start.
    expect(offset(99, 103)).toBe(0);
  });

  it("leaves out lines said before or after the recording", () => {
    expect(offset(90, 99)).toBeNull();
    expect(offset(163, 165)).toBeNull();
    expect(offsetInRecording({ startedAt: at(112), endedAt: at(115) }, { ...recording, startedAt: null })).toBeNull();
  });

  it("treats missing or malformed room metadata as nothing running", () => {
    const nothing = { recording: false, recordingFailed: false, transcription: false, assistant: false, breakouts: null };
    expect(parseRoomState(undefined)).toEqual(nothing);
    expect(parseRoomState("not json")).toEqual(nothing);
    expect(parseRoomState('{"recording":true}')).toEqual({ ...nothing, recording: true });
  });
});
