import type { DesktopBridge } from "@lumio/shared";
import { installPlatform, webPlatform, type Platform } from "./index";

declare global {
  interface Window {
    /** Present only inside the Lumio desktop app: its preload script puts it there. */
    lumioDesktop?: DesktopBridge;
  }
}

/** A round badge for the Windows taskbar, drawn in the theme's accent colour. */
function badgeOverlay(count: number): string | null {
  if (count <= 0) {
    return null;
  }
  const canvas = document.createElement("canvas");
  canvas.width = 32;
  canvas.height = 32;
  const context = canvas.getContext("2d");
  if (!context) {
    return null;
  }
  const style = getComputedStyle(document.documentElement);
  context.fillStyle = style.getPropertyValue("--danger").trim() || "red";
  context.beginPath();
  context.arc(16, 16, 15, 0, Math.PI * 2);
  context.fill();
  context.fillStyle = style.getPropertyValue("--on-danger").trim() || "white";
  context.font = "bold 20px sans-serif";
  context.textAlign = "center";
  context.textBaseline = "middle";
  context.fillText(count > 9 ? "9+" : String(count), 16, 17);
  return canvas.toDataURL("image/png");
}

/** The platform for the desktop app, built on what its preload script exposes. */
export function createDesktopPlatform(bridge: DesktopBridge): Platform {
  const clicks = new Map<string, () => void>();
  bridge.onNotificationClick((tag) => {
    const handler = clicks.get(tag);
    clicks.delete(tag);
    handler?.();
  });
  return {
    ...webPlatform,
    kind: "desktop",
    copyText: (text) => bridge.copyText(text),
    openExternal: (url) => bridge.openExternal(url),
    // The system asks for camera, microphone and screen access itself; notifications need no prompt.
    notificationPermission: () => "granted",
    requestNotificationPermission: () => Promise.resolve("granted"),
    notify({ title, body, tag, onClick }) {
      if (onClick) {
        clicks.set(tag, onClick);
        // Only the latest few matter; a notification that was never clicked should not pile up.
        if (clicks.size > 50) {
          const oldest = clicks.keys().next().value;
          if (oldest !== undefined) {
            clicks.delete(oldest);
          }
        }
      }
      bridge.notify({ title, body, tag });
    },
    keepScreenAwake() {
      bridge.keepAwake(true);
      return () => bridge.keepAwake(false);
    },
    // The app keeps running in the tray, so it hears about messages itself; no push service is involved.
    supportsPush: () => false,
    pushSubscription: () => Promise.resolve(null),
    subscribePush: () => Promise.reject(new Error("Push is not used in the desktop app.")),
    setBadge(count) {
      bridge.setBadge(count, bridge.os === "win32" ? badgeOverlay(count) : null);
    },
    reportCall: (state) => bridge.reportCall(state),
    onCallCommand: (listener) => bridge.onCallCommand(listener),
    onOpenPath: (listener) => bridge.onOpenPath(listener),
  };
}

/** Switches to the desktop platform when running inside the desktop app. Call before the app mounts. */
export function installDesktopPlatform(): void {
  if (window.lumioDesktop) {
    installPlatform(createDesktopPlatform(window.lumioDesktop));
    document.documentElement.dataset.platform = "desktop";
  }
}
