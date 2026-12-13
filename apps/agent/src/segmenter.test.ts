import { VADEventType, type VADEvent } from "@livekit/agents";
import { AudioFrame } from "@livekit/rtc-node";
import { describe, expect, it } from "vitest";
import { Segmenter } from "./segmenter";

/** `ms` of silent 16 kHz mono audio; only its length matters to the segmenter. */
const audio = (ms: number) => new AudioFrame(new Int16Array(ms * 16), 16_000, 1, ms * 16);

const event = (type: VADEventType, frameMs: number, silenceDuration = 0): VADEvent =>
  ({ type, frames: frameMs > 0 ? [audio(frameMs)] : [], silenceDuration }) as VADEvent;

describe("Segmenter", () => {
  it("collects one utterance with its start and end times", () => {
    const segmenter = new Segmenter();
    expect(segmenter.push(event(VADEventType.START_OF_SPEECH, 600), 10_000)).toBeNull();
    expect(segmenter.push(event(VADEventType.INFERENCE_DONE, 400), 10_400)).toBeNull();
    const utterance = segmenter.push(event(VADEventType.END_OF_SPEECH, 0, 550), 10_950);
    // Started 600 ms before detection (the padding); ended when the silence began.
    expect(utterance).toMatchObject({ startedAt: 9400, endedAt: 10_400 });
    expect(utterance?.frames).toHaveLength(2);
    expect(segmenter.isSpeaking).toBe(false);
  });

  it("ignores audio outside speech and bursts that are too short", () => {
    const segmenter = new Segmenter();
    expect(segmenter.push(event(VADEventType.INFERENCE_DONE, 500), 0)).toBeNull();
    segmenter.push(event(VADEventType.START_OF_SPEECH, 100), 100);
    expect(segmenter.push(event(VADEventType.END_OF_SPEECH, 0, 0), 200)).toBeNull();
  });

  it("cuts a speaker who never pauses, then carries on", () => {
    const segmenter = new Segmenter(1000);
    segmenter.push(event(VADEventType.START_OF_SPEECH, 500), 500);
    const first = segmenter.push(event(VADEventType.INFERENCE_DONE, 500), 1000);
    expect(first).toMatchObject({ startedAt: 0, endedAt: 1000 });
    segmenter.push(event(VADEventType.INFERENCE_DONE, 400), 1400);
    expect(segmenter.push(event(VADEventType.END_OF_SPEECH, 0, 0), 1400)).toMatchObject({ startedAt: 1000, endedAt: 1400 });
  });

  it("ends the line when the microphone is muted", () => {
    const segmenter = new Segmenter();
    segmenter.push(event(VADEventType.START_OF_SPEECH, 500), 500);
    expect(segmenter.flush(900)).toMatchObject({ startedAt: 0, endedAt: 900 });
    expect(segmenter.flush(950)).toBeNull();
    expect(segmenter.push(event(VADEventType.END_OF_SPEECH, 0, 0), 1000)).toBeNull();
  });
});
