import type { stt } from "@livekit/agents";
import { STT } from "@livekit/agents-plugin-openai";
import type { Config } from "./config";

/**
 * The one place that knows which speech-to-text service is used. The rest of the agent sees LiveKit's
 * `stt.STT`, so adding a provider means adding a case here (and to STT_PROVIDER).
 */
export function createStt(config: Config): stt.STT {
  switch (config.STT_PROVIDER) {
    case "openai-compatible":
      return new STT({
        baseURL: config.STT_BASE_URL,
        apiKey: config.STT_API_KEY,
        model: config.STT_MODEL,
        ...(config.STT_LANGUAGE ? { language: config.STT_LANGUAGE, detectLanguage: false } : { detectLanguage: true }),
        useRealtime: false,
      });
    case "none":
      throw new Error("Transcription is off: set STT_PROVIDER to enable it.");
  }
}
