import { z } from "zod";

const booleanish = z
  .enum(["true", "false", "1", "0"])
  .optional()
  .transform((value) => value === "true" || value === "1");

const ConfigSchema = z.object({
  NODE_ENV: z.enum(["development", "test", "production"]).default("development"),
  PORT: z.coerce.number().int().default(3001),
  HOST: z.string().default("0.0.0.0"),
  /** Public origin of the web app (used for links, cookies and CORS). */
  APP_ORIGIN: z.url().default("http://localhost:5173"),
  DATABASE_URL: z.string().default("postgres://lumio:lumio@localhost:55432/lumio"),
  REDIS_URL: z.string().default("redis://localhost:6379"),
  LOG_LEVEL: z.enum(["fatal", "error", "warn", "info", "debug", "trace", "silent"]).default("info"),
  TRUST_PROXY: booleanish,

  /** Signs auth cookies and tokens. At least 32 random characters. */
  BETTER_AUTH_SECRET: z.string().min(32, "BETTER_AUTH_SECRET must be at least 32 characters"),
  /** Google sign-in is enabled only when both are set. */
  GOOGLE_CLIENT_ID: z.string().optional(),
  GOOGLE_CLIENT_SECRET: z.string().optional(),

  /** LiveKit server API (server to server). */
  LIVEKIT_URL: z.string().default("http://localhost:7880"),
  /** LiveKit WebSocket URL handed to browsers. */
  LIVEKIT_PUBLIC_URL: z.string().default("ws://localhost:7880"),
  LIVEKIT_API_KEY: z.string().min(1),
  LIVEKIT_API_SECRET: z.string().min(32),
  /** Lifetime of a LiveKit join token. LiveKit refreshes tokens for connected clients itself. */
  LIVEKIT_TOKEN_TTL: z.string().default("10m"),
  /**
   * Multiplies the per-IP sign-up and sign-in limits. Keep 1 in production; end-to-end runs create many
   * accounts and guests from one IP and use a higher value.
   */
  AUTH_RATE_LIMIT_SCALE: z.coerce.number().int().min(1).max(1000).default(1),

  /** S3-compatible storage for chat files (SeaweedFS locally; AWS S3, R2 or MinIO in production). */
  S3_ENDPOINT: z.string().default("http://localhost:9000"),
  /** Endpoint browsers use for presigned download links; defaults to S3_ENDPOINT. */
  S3_PUBLIC_ENDPOINT: z.string().optional(),
  S3_REGION: z.string().default("us-east-1"),
  S3_BUCKET: z.string().default("lumio"),
  S3_ACCESS_KEY: z.string().default("lumio"),
  S3_SECRET_KEY: z.string().default("lumio-s3-secret"),
  S3_FORCE_PATH_STYLE: z
    .enum(["true", "false", "1", "0"])
    .default("true")
    .transform((value) => value === "true" || value === "1"),
  /**
   * S3 endpoint as the recorder (LiveKit Egress) reaches it, when that differs from S3_ENDPOINT, e.g.
   * `http://s3:9000` when Egress runs in Docker and the API runs on the host.
   */
  S3_EGRESS_ENDPOINT: z.string().optional(),

  /**
   * The master switch for everything AI: captions, transcripts and the assistant. While it is off, the STT_* and
   * LLM_* settings are ignored, so they can stay filled in.
   */
  AI_ENABLED: booleanish,

  /**
   * Speech-to-text used by the transcription agent. "none" hides captions and transcripts; the agent reads
   * the matching STT_* settings.
   */
  STT_PROVIDER: z
    .enum(["", "none", "openai-compatible"])
    .default("none")
    .transform((value) => (value === "" ? "none" : value)),

  /**
   * The language model behind the AI assistant (suggestions, catch-up, summaries). "none" hides it. It also
   * needs speech-to-text, since the assistant reads the transcript.
   */
  LLM_PROVIDER: z
    .enum(["", "none", "openai-compatible"])
    .default("none")
    .transform((value) => (value === "" ? "none" : value)),
  LLM_BASE_URL: z.string().default("http://localhost:11434/v1"),
  LLM_API_KEY: z.string().default("local"),
  LLM_MODEL: z.string().default("qwen3.5:4b"),
  /** Sent as `reasoning_effort` when set. "none" keeps a thinking model from spending minutes before it answers. */
  LLM_REASONING_EFFORT: z.string().default(""),
  LLM_TIMEOUT_SECONDS: z.coerce.number().int().min(5).max(900).default(120),
  /** How much of the record goes into one request; a model with a larger context can read more. */
  LLM_CONTEXT_CHARS: z.coerce.number().int().min(1000).max(400_000).default(8000),
  /** The least time between two rounds of suggestions in one meeting. */
  LLM_SUGGEST_SECONDS: z.coerce.number().int().min(1).max(600).default(45),

  /** How long an incoming call rings before it counts as missed. */
  CALL_RING_SECONDS: z.coerce.number().int().min(5).max(120).default(30),

  /**
   * Outgoing mail, as a nodemailer connection URL, e.g. `smtps://user:password@smtp.example.com:465`. Password
   * reset and email verification are offered only when it is set.
   */
  SMTP_URL: z.string().optional(),
  EMAIL_FROM: z.string().default("Lumio <no-reply@localhost>"),
  /** Require a verified email address before an account can sign in. Needs SMTP_URL. */
  EMAIL_VERIFICATION: booleanish,

  /**
   * Web Push keys (`npx web-push generate-vapid-keys`). With them, calls, mentions and missed calls reach
   * people whose Lumio tab is closed.
   */
  VAPID_PUBLIC_KEY: z.string().optional(),
  VAPID_PRIVATE_KEY: z.string().optional(),
  /** Who push services can contact about this server: a `mailto:` address or an https URL. */
  VAPID_SUBJECT: z.string().default("mailto:admin@localhost"),
  /** Extra push service hosts to accept, comma separated, beyond those of the major browsers. */
  PUSH_EXTRA_HOSTS: z.string().default(""),

  /** Delete finished recordings after this many days; 0 keeps them until someone deletes them. */
  RECORDING_RETENTION_DAYS: z.coerce.number().int().min(0).max(3650).default(0),
}).transform((config) =>
  // One place applies the switch, so the rest of the API only ever asks which provider is set.
  config.AI_ENABLED ? config : { ...config, STT_PROVIDER: "none" as const, LLM_PROVIDER: "none" as const },
);

export type Config = z.infer<typeof ConfigSchema>;

export function loadConfig(env: NodeJS.ProcessEnv = process.env): Config {
  const parsed = ConfigSchema.safeParse(env);
  if (!parsed.success) {
    const issues = parsed.error.issues.map((issue) => `${issue.path.join(".")}: ${issue.message}`);
    throw new Error(`Invalid configuration:\n${issues.join("\n")}`);
  }
  return parsed.data;
}
