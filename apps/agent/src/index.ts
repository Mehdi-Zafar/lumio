import { fileURLToPath } from "node:url";
import { cli, ServerOptions, WorkerPermissions } from "@livekit/agents";
import { TRANSCRIBER_AGENT_NAME } from "@lumio/shared";
import { loadConfig } from "./config";

const config = loadConfig();

if (config.STT_PROVIDER === "none") {
  console.info("Transcription is off: set AI_ENABLED=true and STT_PROVIDER in .env to run the transcription agent.");
} else {
  // Sources run as TypeScript in development and as bundled JavaScript in production.
  const agentFile = import.meta.url.endsWith(".ts") ? "./agent.ts" : "./agent.js";
  cli.runApp(
    new ServerOptions({
      agent: fileURLToPath(new URL(agentFile, import.meta.url)),
      // A name means the worker only joins rooms the API dispatches it to: transcription is opt-in per meeting.
      agentName: TRANSCRIBER_AGENT_NAME,
      wsURL: config.LIVEKIT_URL,
      apiKey: config.LIVEKIT_API_KEY,
      apiSecret: config.LIVEKIT_API_SECRET,
      // It listens and sends captions; it never publishes audio or video.
      permissions: new WorkerPermissions(false, true, true, false, [], false),
      numIdleProcesses: 1,
      // Loading the voice-activity model can take longer than the 10 s default on a busy machine.
      initializeProcessTimeout: 60_000,
      // LiveKit gives no work to a worker reporting full load, which a development machine running browsers and
      // the recorder often would. Production keeps the CPU-based default, so a busy worker sheds load.
      ...(process.env.NODE_ENV === "production" ? {} : { loadFunc: async () => 0 }),
    }),
  );
}
