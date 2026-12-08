import { ApiErrorBody, type ErrorCode } from "@lumio/shared";

/** Error thrown by `api()`; `message` is safe to show to the user. */
export class ApiError extends Error {
  readonly code: ErrorCode | "network";
  readonly status: number;
  /** Machine-readable extra information, e.g. `{ reason: "passcode_required" }`. */
  readonly details: unknown;

  constructor(code: ErrorCode | "network", message: string, status: number, details?: unknown) {
    super(message);
    this.name = "ApiError";
    this.code = code;
    this.status = status;
    this.details = details;
  }

  /** The `reason` field of `details`, if any. */
  get reason(): string | undefined {
    const details = this.details;
    return typeof details === "object" && details !== null && "reason" in details && typeof details.reason === "string"
      ? details.reason
      : undefined;
  }
}

type Options = { method?: "GET" | "POST" | "PATCH" | "PUT" | "DELETE"; body?: unknown; signal?: AbortSignal };

/** JSON fetch against the API (same origin; Vite proxies /api in development). */
export async function api<T>(path: string, options: Options = {}): Promise<T> {
  let response: Response;
  try {
    response = await fetch(`/api${path}`, {
      method: options.method ?? "GET",
      credentials: "include",
      headers: options.body === undefined ? undefined : { "content-type": "application/json" },
      body: options.body === undefined ? undefined : JSON.stringify(options.body),
      signal: options.signal,
    });
  } catch (error) {
    if (error instanceof DOMException && error.name === "AbortError") {
      throw error;
    }
    throw new ApiError("network", "You appear to be offline. Check your connection and try again.", 0);
  }

  const text = await response.text();
  const data: unknown = text.length > 0 ? JSON.parse(text) : null;
  if (!response.ok) {
    const parsed = ApiErrorBody.safeParse(data);
    if (parsed.success) {
      throw new ApiError(parsed.data.error.code, parsed.data.error.message, response.status, parsed.data.error.details);
    }
    throw new ApiError("internal", "Something went wrong. Please try again.", response.status);
  }
  return data as T;
}
