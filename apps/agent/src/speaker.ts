import { randomUUID } from "node:crypto";
import { log, type stt, type VAD, type VADStream } from "@livekit/agents";
import { AudioStream, type RemoteAudioTrack } from "@livekit/rtc-node";
import { Segmenter, type Utterance } from "./segmenter";

const SAMPLE_RATE = 16_000;
/** A muted or silent microphone can stop sending frames mid-sentence; end the line after this long. */
const STALL_MS = 1500;

export type Line = { id: string; text: string; startedAt: Date; endedAt: Date };

/** Listens to one microphone and reports what was said, one finished utterance at a time, in order. */
export class SpeakerPipeline {
  private readonly segmenter = new Segmenter();
  private readonly vadStream: VADStream;
  private readonly reader: ReadableStreamDefaultReader;
  private queue: Promise<void> = Promise.resolve();
  private lastFrameAt = Date.now();
  private readonly stallTimer: NodeJS.Timeout;
  private stopped = false;
  private readonly done: Promise<unknown>;

  constructor(
    track: RemoteAudioTrack,
    vad: VAD,
    private readonly recognizer: stt.STT,
    private readonly onLine: (line: Line) => void,
  ) {
    this.vadStream = vad.stream();
    this.reader = new AudioStream(track, { sampleRate: SAMPLE_RATE, numChannels: 1 }).getReader();
    this.done = Promise.all([this.readAudio(), this.readEvents()]);
    this.stallTimer = setInterval(() => {
      if (this.segmenter.isSpeaking && Date.now() - this.lastFrameAt > STALL_MS) {
        this.cut();
      }
    }, 500);
  }

  /** Ends the current utterance now (mute, or transcription being switched off). */
  cut(): void {
    this.transcribe(this.segmenter.flush(Date.now()));
    if (!this.stopped) {
      this.vadStream.flush();
    }
  }

  /** Stops listening and resolves once the last utterance has been transcribed. */
  async stop(): Promise<void> {
    if (this.stopped) {
      return this.queue;
    }
    this.cut();
    this.stopped = true;
    clearInterval(this.stallTimer);
    await this.reader.cancel().catch(() => {});
    this.vadStream.close();
    await this.done.catch(() => {});
    await this.queue;
  }

  private async readAudio(): Promise<void> {
    for (;;) {
      const { done, value } = await this.reader.read();
      if (done || this.stopped) {
        return;
      }
      this.lastFrameAt = Date.now();
      this.vadStream.pushFrame(value);
    }
  }

  private async readEvents(): Promise<void> {
    for await (const event of this.vadStream) {
      this.transcribe(this.segmenter.push(event, Date.now()));
    }
  }

  private transcribe(utterance: Utterance | null): void {
    if (!utterance) {
      return;
    }
    this.queue = this.queue.then(async () => {
      try {
        const result = await this.recognizer.recognize(utterance.frames);
        const text = result.alternatives?.[0]?.text.trim();
        if (text) {
          this.onLine({
            id: randomUUID(),
            text: text.slice(0, 4000),
            startedAt: new Date(utterance.startedAt),
            endedAt: new Date(utterance.endedAt),
          });
        }
      } catch (error) {
        log().warn({ err: error instanceof Error ? error.message : error }, "speech-to-text request failed");
      }
    });
  }
}
