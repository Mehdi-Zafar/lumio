import type { CallShellCommand, CallShellState } from "@lumio/shared";
import type { ScreenShareCaptureOptions } from "livekit-client";

/**
 * Everything that differs between the browser and the desktop shell goes through this interface, so
 * feature code never calls browser-only or Electron-only APIs directly. The desktop app (Phase 7)
 * installs its own implementation before the app mounts.
 */
export type Platform = {
  readonly kind: "web" | "desktop";
  copyText(text: string): Promise<void>;
  openExternal(url: string): void;
  /** Absolute invite link for a meeting code; `fragment` carries an encrypted meeting's key. */
  meetingLink(code: string, fragment?: string): string;
  /** Whether this device can share its screen at all (phones generally cannot). */
  supportsScreenShare(): boolean;
  /** Capture options for screen, window or tab sharing, including tab/system audio where offered. */
  screenShareOptions(): ScreenShareCaptureOptions;
  /** "granted", "denied", "default", or "unsupported" for system notifications. */
  notificationPermission(): NotificationPermission | "unsupported";
  /** Asks for permission to show system notifications; must run from a user gesture. */
  requestNotificationPermission(): Promise<NotificationPermission | "unsupported">;
  /** Shows a system notification if allowed. `onClick` focuses the app and runs. */
  notify(options: { title: string; body: string; tag: string; onClick?: () => void; requireInteraction?: boolean }): void;
  /** Keeps the screen on until the returned function is called. Does nothing where unsupported. */
  keepScreenAwake(): () => void;
  /** Whether messages can be pushed to this device while the app is closed. */
  supportsPush(): boolean;
  /** This device's push subscription, or null. */
  pushSubscription(): Promise<PushSubscription | null>;
  /** Subscribes with the server's public key; notification permission must already be granted. */
  subscribePush(serverKey: Uint8Array<ArrayBuffer>): Promise<PushSubscription>;
  /** Unread count shown on the tab title (or the dock/taskbar badge on desktop). */
  setBadge(count: number): void;
  /** Desktop: tells the tray, the mini window and the global shortcuts about the call (null when it ends). */
  reportCall(state: CallShellState | null): void;
  /** Desktop: the shell asks the call to mute, switch the camera or leave. Returns an unsubscribe. */
  onCallCommand(listener: (command: CallShellCommand) => void): () => void;
  /** Desktop: the shell asks the app to open a path (a lumio:// link). Returns an unsubscribe. */
  onOpenPath(listener: (path: string) => void): () => void;
};

export const webPlatform: Platform = {
  kind: "web",
  async copyText(text) {
    await navigator.clipboard.writeText(text);
  },
  openExternal(url) {
    window.open(url, "_blank", "noopener,noreferrer");
  },
  meetingLink(code, fragment) {
    return `${window.location.origin}/m/${code}${fragment ? `#${fragment}` : ""}`;
  },
  supportsScreenShare() {
    return typeof navigator.mediaDevices?.getDisplayMedia === "function";
  },
  screenShareOptions() {
    return {
      audio: true,
      selfBrowserSurface: "exclude",
      surfaceSwitching: "include",
      systemAudio: "include",
      video: { displaySurface: "monitor" },
      contentHint: "detail",
    };
  },
  notificationPermission() {
    return typeof Notification === "undefined" ? "unsupported" : Notification.permission;
  },
  async requestNotificationPermission() {
    if (typeof Notification === "undefined") {
      return "unsupported";
    }
    return Notification.requestPermission();
  },
  notify({ title, body, tag, onClick, requireInteraction }) {
    if (typeof Notification === "undefined" || Notification.permission !== "granted") {
      return;
    }
    try {
      const shown = new Notification(title, { body, tag, requireInteraction: requireInteraction ?? false });
      shown.onclick = () => {
        window.focus();
        shown.close();
        onClick?.();
      };
    } catch {
      // Some mobile browsers only allow notifications from a service worker; skip them there.
    }
  },
  keepScreenAwake() {
    let lock: WakeLockSentinel | null = null;
    let released = false;
    const acquire = async () => {
      if (released || !("wakeLock" in navigator) || document.visibilityState !== "visible") {
        return;
      }
      try {
        lock = await navigator.wakeLock.request("screen");
        if (released) {
          await lock.release();
        }
      } catch {
        // Refused (battery saver, for example): the screen behaves as usual.
      }
    };
    // The browser drops the lock whenever the page is hidden.
    const onVisible = () => void acquire();
    document.addEventListener("visibilitychange", onVisible);
    void acquire();
    return () => {
      released = true;
      document.removeEventListener("visibilitychange", onVisible);
      void lock?.release().catch(() => undefined);
    };
  },
  supportsPush() {
    return "serviceWorker" in navigator && "PushManager" in window && typeof Notification !== "undefined";
  },
  async pushSubscription() {
    if (!this.supportsPush()) {
      return null;
    }
    const registration = await navigator.serviceWorker.getRegistration("/");
    return (await registration?.pushManager.getSubscription()) ?? null;
  },
  async subscribePush(serverKey) {
    await navigator.serviceWorker.register("/sw.js");
    const registration = await navigator.serviceWorker.ready;
    return registration.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: serverKey });
  },
  setBadge(count) {
    const base = document.title.replace(/^\(\d+\+?\) /, "");
    document.title = count > 0 ? `(${count > 99 ? "99+" : count}) ${base}` : base;
  },
  reportCall() {
    // Only the desktop shell has anything to show.
  },
  onCallCommand() {
    return () => undefined;
  },
  onOpenPath() {
    return () => undefined;
  },
};

let current: Platform = webPlatform;

export function platform(): Platform {
  return current;
}

export function installPlatform(next: Platform): void {
  current = next;
}
