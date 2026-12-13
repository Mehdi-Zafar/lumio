import { log } from "@livekit/agents";
import type { TranscriptSegmentInput, TranscriptUpload } from "@lumio/shared";
import { AccessToken } from "livekit-server-sdk";
import type { Config } from "./config";

const ATTEMPTS = 4;

/**
 * Delivers transcript lines to the API, one request at a time and in order. A failed request is retried; the
 * server ignores lines it already has. Transcript text is never logged.
 */
export class Uploader {
  private queue: Promise<void> = Promise.resolve();

  constructor(
    private readonly config: Config,
    private readonly meetingId: string,
    private readonly roomSid: string,
  ) {}

  add(segment: TranscriptSegmentInput): void {
    this.queue = this.queue.then(() => this.send([segment]));
  }

  /** Resolves once everything added so far has been delivered or given up on. */
  drain(): Promise<void> {
    return this.queue;
  }

  private async send(segments: TranscriptSegmentInput[]): Promise<void> {
    const body: TranscriptUpload = { roomSid: this.roomSid, segments };
    for (let attempt = 1; attempt <= ATTEMPTS; attempt += 1) {
      try {
        const response = await fetch(`${this.config.API_URL}/api/internal/meetings/${this.meetingId}/transcript`, {
          method: "POST",
          headers: { "content-type": "application/json", authorization: `Bearer ${await this.token()}` },
          body: JSON.stringify(body),
          signal: AbortSignal.timeout(10_000),
        });
        if (response.ok) {
          return;
        }
        // Refused (transcription was switched off, or a bad line): retrying would not help.
        if (response.status < 500 && response.status !== 429) {
          log().warn({ status: response.status }, "transcript line refused");
          return;
        }
      } catch {
        // Network trouble; try again.
      }
      await new Promise((resolve) => setTimeout(resolve, 500 * 2 ** attempt));
    }
    log().error({ meetingId: this.meetingId }, "gave up delivering a transcript line");
  }

  private async token(): Promise<string> {
    const token = new AccessToken(this.config.LIVEKIT_API_KEY, this.config.LIVEKIT_API_SECRET, {
      identity: "lumio-transcriber",
      ttl: "1m",
    });
    token.addGrant({ agent: true, room: this.meetingId });
    return token.toJwt();
  }
}
