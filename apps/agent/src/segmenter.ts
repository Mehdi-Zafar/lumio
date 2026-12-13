import { VADEventType, type VADEvent } from "@livekit/agents";
import type { AudioFrame } from "@livekit/rtc-node";

export type Utterance = { frames: AudioFrame[]; startedAt: number; endedAt: number };

const frameMillis = (frame: AudioFrame) => (frame.samplesPerChannel / frame.sampleRate) * 1000;

/**
 * Turns voice-activity events for one microphone into utterances to transcribe. Times come from the clock as
 * events arrive, so they stay right however long transcription takes.
 */
export class Segmenter {
  private frames: AudioFrame[] = [];
  private bufferedMs = 0;
  private startedAt = 0;
  private speaking = false;

  constructor(
    /** A speaker who never pauses is cut here, so captions keep coming. */
    private readonly maxMs = 15_000,
    /** Shorter bursts are coughs and clicks. */
    private readonly minMs = 300,
  ) {}

  get isSpeaking(): boolean {
    return this.speaking;
  }

  push(event: VADEvent, now: number): Utterance | null {
    switch (event.type) {
      case VADEventType.START_OF_SPEECH:
        this.reset();
        this.speaking = true;
        this.append(event.frames);
        // The first frames include the padding recorded before speech was detected.
        this.startedAt = now - this.bufferedMs;
        return null;
      case VADEventType.INFERENCE_DONE: {
        if (!this.speaking) {
          return null;
        }
        this.append(event.frames);
        if (this.bufferedMs < this.maxMs) {
          return null;
        }
        const cut = this.take(now);
        this.startedAt = now;
        return cut;
      }
      case VADEventType.END_OF_SPEECH: {
        if (!this.speaking) {
          return null;
        }
        const utterance = this.take(now - event.silenceDuration);
        this.speaking = false;
        return utterance;
      }
      default:
        return null;
    }
  }

  /** Ends the current utterance early: the microphone was muted or the track went away. */
  flush(now: number): Utterance | null {
    const utterance = this.speaking ? this.take(now) : null;
    this.reset();
    return utterance;
  }

  private append(frames: AudioFrame[]): void {
    for (const frame of frames) {
      this.frames.push(frame);
      this.bufferedMs += frameMillis(frame);
    }
  }

  private take(endedAt: number): Utterance | null {
    const utterance =
      this.bufferedMs >= this.minMs ? { frames: this.frames, startedAt: this.startedAt, endedAt: Math.max(endedAt, this.startedAt) } : null;
    this.frames = [];
    this.bufferedMs = 0;
    return utterance;
  }

  private reset(): void {
    this.frames = [];
    this.bufferedMs = 0;
    this.speaking = false;
  }
}
