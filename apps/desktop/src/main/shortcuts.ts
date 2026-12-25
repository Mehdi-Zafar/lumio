import { globalShortcut } from "electron";
import type { Settings } from "./settings";

type Handlers = { toggleMute(): void; toggleCamera(): void; showHide(): void };

/**
 * Registers the system-wide shortcuts. One that another app already owns is skipped, not fatal; the
 * names of the ones that did not register are returned so the app can say so.
 */
export function registerShortcuts(shortcuts: Settings["shortcuts"], handlers: Handlers): string[] {
  globalShortcut.unregisterAll();
  const failed: string[] = [];
  for (const [name, handler] of Object.entries(handlers) as Array<[keyof Handlers, () => void]>) {
    const accelerator = shortcuts[name];
    try {
      if (!globalShortcut.register(accelerator, handler)) {
        failed.push(name);
      }
    } catch {
      // An accelerator that does not parse.
      failed.push(name);
    }
  }
  return failed;
}

export function unregisterShortcuts(): void {
  globalShortcut.unregisterAll();
}
