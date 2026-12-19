import { AppError } from "@lumio/shared";
import { z } from "zod";
import type { Config } from "../config";

export type GenerateRequest<T extends z.ZodType> = {
  /** A short name for the shape of the answer. */
  name: string;
  system: string;
  prompt: string;
  /** Every property must be required: strict JSON schema modes reject optional ones. */
  schema: T;
  maxTokens: number;
};

/** A failed model call. `reason` is safe to log; it never holds anything from the prompt or the reply. */
export class LlmError extends AppError {
  constructor(readonly reason: string) {
    super("unavailable", "The assistant could not answer just now. Please try again.");
  }
}

/** Models sometimes wrap JSON in reasoning tags or code fences; take the outermost object. */
export function jsonIn(reply: string): unknown {
  const text = reply.replace(/<think>[\s\S]*?<\/think>/g, "");
  const start = text.indexOf("{");
  const end = text.lastIndexOf("}");
  if (start < 0 || end <= start) {
    throw new LlmError("reply held no JSON");
  }
  try {
    return JSON.parse(text.slice(start, end + 1));
  } catch {
    // The parser's own message quotes the reply, so it is not passed on.
    throw new LlmError("reply was not valid JSON");
  }
}

/**
 * The language model behind the assistant, behind one call: a prompt in, a validated object out. It speaks the
 * OpenAI chat completions API, which local servers (Ollama, vLLM) and most hosted providers offer, so changing
 * provider is a matter of `LLM_*` settings.
 */
export function createLlm(config: Config) {
  const available = config.LLM_PROVIDER !== "none";
  const endpoint = `${config.LLM_BASE_URL.replace(/\/$/, "")}/chat/completions`;

  async function generate<T extends z.ZodType>(request: GenerateRequest<T>): Promise<z.infer<T>> {
    if (!available) {
      throw new AppError("unavailable", "The AI assistant is not set up on this server.");
    }
    const { $schema: _dialect, ...schema } = z.toJSONSchema(request.schema) as Record<string, unknown>;
    let response: Response;
    try {
      response = await fetch(endpoint, {
        method: "POST",
        headers: { "content-type": "application/json", authorization: `Bearer ${config.LLM_API_KEY}` },
        body: JSON.stringify({
          model: config.LLM_MODEL,
          temperature: 0.1,
          max_tokens: request.maxTokens,
          messages: [
            // The schema is repeated here for providers that ignore `response_format`.
            { role: "system", content: `${request.system}\nReply with JSON only, matching this schema: ${JSON.stringify(schema)}` },
            { role: "user", content: request.prompt },
          ],
          response_format: { type: "json_schema", json_schema: { name: request.name, strict: true, schema } },
          ...(config.LLM_REASONING_EFFORT ? { reasoning_effort: config.LLM_REASONING_EFFORT } : {}),
        }),
        signal: AbortSignal.timeout(config.LLM_TIMEOUT_SECONDS * 1000),
      });
    } catch (error) {
      throw new LlmError(error instanceof Error && error.name === "TimeoutError" ? "timed out" : "unreachable");
    }
    if (!response.ok) {
      throw new LlmError(`provider answered ${response.status}`);
    }
    const body = (await response.json().catch(() => null)) as { choices?: Array<{ message?: { content?: unknown } }> } | null;
    const content = body?.choices?.[0]?.message?.content;
    if (typeof content !== "string") {
      throw new LlmError("reply had no content");
    }
    const parsed = request.schema.safeParse(jsonIn(content));
    if (!parsed.success) {
      throw new LlmError("reply did not match the schema");
    }
    return parsed.data;
  }

  return { available, generate };
}

export type Llm = ReturnType<typeof createLlm>;
