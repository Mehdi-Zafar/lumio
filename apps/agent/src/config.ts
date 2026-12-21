import { z } from "zod";

const ConfigSchema = z.object({
  LIVEKIT_URL: z.string().default("http://localhost:7880"),
  LIVEKIT_API_KEY: z.string().min(1),
  LIVEKIT_API_SECRET: z.string().min(32),
  /** Where the agent delivers finished transcript lines. */
  API_URL: z.string().default("http://localhost:3001"),

  /** The master switch for everything AI; the API reads the same one. */
  AI_ENABLED: z.enum(["true", "false", "1", "0"]).default("false"),

  STT_PROVIDER: z
    .enum(["", "none", "openai-compatible"])
    .default("none")
    .transform((value) => (value === "" ? "none" : value)),
  STT_BASE_URL: z.string().default("http://localhost:8010/v1"),
  STT_API_KEY: z.string().default("local"),
  STT_MODEL: z.string().default("Systran/faster-whisper-base"),
  /** Empty: detect the language of each sentence. */
  STT_LANGUAGE: z.string().default(""),
}).transform((config) =>
  config.AI_ENABLED === "true" || config.AI_ENABLED === "1" ? config : { ...config, STT_PROVIDER: "none" as const },
);

export type Config = z.infer<typeof ConfigSchema>;

export function loadConfig(env: NodeJS.ProcessEnv = process.env): Config {
  const parsed = ConfigSchema.safeParse(env);
  if (!parsed.success) {
    const issues = parsed.error.issues.map((issue) => `${issue.path.join(".")}: ${issue.message}`);
    throw new Error(`Invalid agent configuration:\n${issues.join("\n")}`);
  }
  return parsed.data;
}
