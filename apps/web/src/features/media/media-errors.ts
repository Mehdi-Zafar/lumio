export type MediaProblem = "denied" | "missing" | "busy" | "unknown";

/** Classifies getUserMedia failures so each gets its own plain-language state. */
export function classifyMediaError(error: unknown): MediaProblem {
  const name = error instanceof Error ? error.name : "";
  if (name === "NotAllowedError" || name === "SecurityError") {
    return "denied";
  }
  if (name === "NotFoundError" || name === "OverconstrainedError" || name === "DevicesNotFoundError") {
    return "missing";
  }
  if (name === "NotReadableError" || name === "AbortError") {
    return "busy";
  }
  return "unknown";
}

export function describeMediaProblem(kind: "camera" | "microphone", problem: MediaProblem): string {
  switch (problem) {
    case "denied":
      return `Lumio is not allowed to use your ${kind}. Allow it in your browser's site settings, then try again.`;
    case "missing":
      return `No ${kind} was found. You can still join without one.`;
    case "busy":
      return `Your ${kind} is being used by another app. Close it there, then try again.`;
    default:
      return `Your ${kind} could not be started.`;
  }
}
