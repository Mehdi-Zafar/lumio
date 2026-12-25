/** Sites the app window may visit besides the server: signing in with Google goes through them and comes back. */
const SIGN_IN_HOSTS = new Set(["accounts.google.com"]);

export type NavigationVerdict = "app" | "external" | "blocked";

/**
 * What to do with a link or redirect: stay in the app window (the server itself, or a sign-in page),
 * hand it to the system browser (an ordinary web or mail link), or refuse it (everything else, such as
 * file: or custom schemes, which must never load inside a window that holds the desktop bridge).
 */
export function classifyNavigation(target: string, serverOrigin: string): NavigationVerdict {
  let url: URL;
  try {
    url = new URL(target);
  } catch {
    return "blocked";
  }
  if (url.origin === serverOrigin) {
    return "app";
  }
  if (url.protocol === "https:" && SIGN_IN_HOSTS.has(url.hostname)) {
    return "app";
  }
  if (url.protocol === "https:" || url.protocol === "mailto:") {
    return "external";
  }
  return "blocked";
}

/** Whether `url` may be handed to the operating system to open (never a program, file or custom scheme). */
export function isSafeExternal(url: string): boolean {
  try {
    const parsed = new URL(url);
    return parsed.protocol === "https:" || parsed.protocol === "mailto:";
  } catch {
    return false;
  }
}

/** Permissions the server's pages may use. Everything else is refused without asking. */
const GRANTED = new Set([
  "media",
  "display-capture",
  "notifications",
  "fullscreen",
  "clipboard-sanitized-write",
  "speaker-selection",
  "window-management",
]);

export function permissionAllowed(permission: string, requestingUrl: string, serverOrigin: string): boolean {
  return GRANTED.has(permission) && isAppPage(requestingUrl, serverOrigin);
}

/** Whether `url` is a page of the server (the only origin the bridge's IPC answers). */
export function isAppPage(url: string | undefined, serverOrigin: string): boolean {
  if (!url) {
    return false;
  }
  try {
    return new URL(url).origin === serverOrigin;
  } catch {
    return false;
  }
}
