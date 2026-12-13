import { AutoSubscribe, defineAgent, type JobContext, type JobProcess, type VAD } from "@livekit/agents";
import { VAD as SileroVAD } from "@livekit/agents-plugin-silero";
import { loadConfig } from "./config";
import { createStt } from "./stt";
import { transcribeRoom } from "./transcriber";

/** One job per meeting: join its room, transcribe while it is switched on, then leave. */
export default defineAgent({
  prewarm: async (process: JobProcess) => {
    process.userData.vad = await SileroVAD.load();
  },
  entry: async (context: JobContext) => {
    const config = loadConfig();
    const recognizer = createStt(config);
    await context.connect(undefined, AutoSubscribe.SUBSCRIBE_NONE);
    const meetingId = context.room.name;
    if (!meetingId) {
      context.shutdown("room has no name");
      return;
    }
    const stop = await transcribeRoom({
      room: context.room,
      meetingId,
      vad: context.proc.userData.vad as VAD,
      recognizer,
      config,
      onFinished: () => context.shutdown("transcription switched off"),
    });
    context.addShutdownCallback(stop);
  },
});
