/** Loopback addresses may use plain http (development); everything else must be https. */
function isLoopback(hostname: string): boolean {
  return hostname === "localhost" || hostname === "127.0.0.1" || hostname === "[::1]" || hostname.endsWith(".localhost");
}

/**
 * The origin of a Lumio server from whatever the person typed, or null when it cannot be one:
 * "meet.example.com" becomes "https://meet.example.com". Paths, queries and credentials are dropped.
 */
export function normalizeServerUrl(input: string): string | null {
  const trimmed = input.trim();
  if (trimmed === "" || trimmed.length > 300) {
    return null;
  }
  const hasScheme = /^[a-z][a-z0-9+.-]*:\/\//i.test(trimmed);
  const scheme = isLoopback(trimmed.split(/[/:]/)[0] ?? "") ? "http" : "https";
  let url: URL;
  try {
    url = new URL(hasScheme ? trimmed : `${scheme}://${trimmed}`);
  } catch {
    return null;
  }
  if (url.protocol !== "https:" && !(url.protocol === "http:" && isLoopback(url.hostname))) {
    return null;
  }
  return url.hostname === "" ? null : url.origin;
}

type Sources = {
  /** LUMIO_SERVER_URL in the environment. */
  environment: string | undefined;
  /** What the person saved from the setup page. */
  saved: string | null;
  /** What the installer was built with. */
  bundled: string | null;
};

/** The server to load: the environment wins (so a developer can point at a local stack), then the saved one, then the built-in one. */
export function resolveServerUrl({ environment, saved, bundled }: Sources): string | null {
  for (const candidate of [environment, saved, bundled]) {
    if (candidate) {
      const origin = normalizeServerUrl(candidate);
      if (origin) {
        return origin;
      }
    }
  }
  return null;
}
