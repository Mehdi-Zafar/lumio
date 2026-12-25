import { Notification } from "electron";
import type { DesktopNotification } from "@lumio/shared";

const MAX_LIVE = 50;

/**
 * Native system notifications. The app window asks for them; a click brings the window back and tells
 * the page which notification it was, so the page decides where to go.
 */
export function createNotifier(onClick: (tag: string) => void) {
  // Electron drops a notification that nothing references, which would lose its click.
  const live = new Map<string, Notification>();
  return {
    show({ title, body, tag }: DesktopNotification): void {
      if (!Notification.isSupported()) {
        return;
      }
      live.get(tag)?.close();
      const notification = new Notification({ title, body });
      notification.on("click", () => {
        live.delete(tag);
        onClick(tag);
      });
      notification.on("close", () => {
        if (live.get(tag) === notification) {
          live.delete(tag);
        }
      });
      live.set(tag, notification);
      if (live.size > MAX_LIVE) {
        const oldest = live.keys().next().value;
        if (oldest !== undefined) {
          live.delete(oldest);
        }
      }
      notification.show();
    },
  };
}
