import { z } from "zod";

/** The custom URL scheme the desktop app registers: lumio://m/kqd-mvwx-pta */
export const DESKTOP_PROTOCOL = "lumio";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const MEETING = /^[a-z]{3}-[a-z]{4}-[a-z]{3}$/;
/** An encrypted meeting's key rides in the fragment ("key=…"): base64url characters only. */
const FRAGMENT = /^key=[A-Za-z0-9_-]{1,128}$/;

/**
 * Turns a `lumio://` link into a path inside the app, or null when the link is not one the app opens.
 * Only joining a meeting, opening a chat and the home page are reachable this way; everything else is
 * refused, so a link on a web page cannot steer the app anywhere else.
 */
export function parseDeepLink(link: string): string | null {
  let url: URL;
  try {
    url = new URL(link);
  } catch {
    return null;
  }
  if (url.protocol !== `${DESKTOP_PROTOCOL}:`) {
    return null;
  }
  // "lumio://m/code" parses with host "m"; "lumio:///m/code" has the whole thing in the path.
  const parts = `${url.host}${url.pathname}`.split("/").filter((part) => part !== "");
  const [kind, id, ...rest] = parts;
  if (rest.length > 0) {
    return null;
  }
  if (kind === "home" && id === undefined) {
    return "/";
  }
  if (kind === "m" && id !== undefined && MEETING.test(id.toLowerCase())) {
    const fragment = url.hash.startsWith("#") ? url.hash.slice(1) : "";
    if (fragment !== "" && !FRAGMENT.test(fragment)) {
      return null;
    }
    return `/m/${id.toLowerCase()}${fragment ? `#${fragment}` : ""}`;
  }
  if (kind === "chat" && id !== undefined && UUID.test(id)) {
    return `/chat/${id.toLowerCase()}`;
  }
  return null;
}

/** What the call tells the desktop shell, for the tray, the mini window and the global shortcuts. */
export const CallShellState = z.object({
  title: z.string().max(200),
  code: z.string().max(40),
  muted: z.boolean(),
  cameraOn: z.boolean(),
  /** Who is speaking right now, or null. */
  speaker: z.string().max(200).nullable(),
  /** When this person joined, in milliseconds since the epoch. */
  startedAt: z.number().int().nonnegative(),
});
export type CallShellState = z.infer<typeof CallShellState>;

/** What the shell can ask the call to do on the person's behalf. */
export const CallShellCommand = z.enum(["toggle-mute", "toggle-camera", "leave"]);
export type CallShellCommand = z.infer<typeof CallShellCommand>;

export const DesktopNotification = z.object({
  title: z.string().max(200),
  body: z.string().max(400),
  tag: z.string().max(200),
});
export type DesktopNotification = z.infer<typeof DesktopNotification>;

/**
 * What the desktop shell exposes to the web app as `window.lumioDesktop`. The web app builds its
 * `Platform` on it, so feature code never talks to Electron.
 */
export type DesktopBridge = {
  readonly version: 1;
  readonly os: "win32" | "darwin" | "linux";
  readonly appVersion: string;
  copyText(text: string): Promise<void>;
  openExternal(url: string): void;
  notify(notification: DesktopNotification): void;
  onNotificationClick(listener: (tag: string) => void): () => void;
  keepAwake(on: boolean): void;
  /** `overlay` is a PNG data URL for the Windows taskbar badge; other systems show `count`. */
  setBadge(count: number, overlay: string | null): void;
  /** Tells the shell about the call, or null once it ends. */
  reportCall(state: CallShellState | null): void;
  onCallCommand(listener: (command: CallShellCommand) => void): () => void;
  /** A path inside the app that the shell wants opened (a `lumio://` link or a notification click). */
  onOpenPath(listener: (path: string) => void): () => void;
};
