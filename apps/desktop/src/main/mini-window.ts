import { BrowserWindow, ipcMain, screen } from "electron";
import { join } from "node:path";
import type { CallShellState } from "@lumio/shared";
import { IPC } from "../ipc";
import { panelPrefix } from "./app-window";
import type { SettingsStore } from "./settings";

export type MiniCommand = "toggle-mute" | "toggle-camera" | "leave" | "expand";
const COMMANDS = new Set<string>(["toggle-mute", "toggle-camera", "leave", "expand"]);

const WIDTH = 392;
const HEIGHT = 76;

type Options = {
  settings: SettingsStore;
  preload: string;
  panelDir: string;
  onCommand: (command: MiniCommand) => void;
};

/**
 * A small always-on-top bar with the call's controls, shown while the call is running and the main
 * window is out of sight (minimised or in the tray), so a person can mute or leave without going back.
 */
export function createMiniWindow({ settings, preload, panelDir, onCommand }: Options) {
  let window: BrowserWindow | null = null;
  let call: CallShellState | null = null;

  ipcMain.on(IPC.panelCommand, (event, command: unknown) => {
    if (event.sender !== window?.webContents || typeof command !== "string" || !COMMANDS.has(command)) {
      return;
    }
    if (!(event.senderFrame?.url ?? "").startsWith(panelPrefix(panelDir))) {
      return;
    }
    onCommand(command as MiniCommand);
  });

  // Set once the page listens. `isLoading()` cannot tell: it is still true while "did-finish-load" is handled.
  let ready = false;
  const push = () => {
    if (ready && window && !window.isDestroyed()) {
      window.webContents.send(IPC.panelState, call);
    }
  };

  const open = (): BrowserWindow => {
    if (window && !window.isDestroyed()) {
      return window;
    }
    const area = screen.getPrimaryDisplay().workArea;
    const remembered = settings.get().miniPosition;
    const x = remembered?.x ?? area.x + area.width - WIDTH - 24;
    const y = remembered?.y ?? area.y + 24;
    const created = new BrowserWindow({
      width: WIDTH,
      height: HEIGHT,
      x,
      y,
      show: false,
      frame: false,
      resizable: false,
      maximizable: false,
      minimizable: false,
      fullscreenable: false,
      skipTaskbar: true,
      alwaysOnTop: true,
      title: "Lumio call controls",
      webPreferences: { preload, contextIsolation: true, sandbox: true, nodeIntegration: false, backgroundThrottling: false },
    });
    created.setAlwaysOnTop(true, "floating");
    created.setVisibleOnAllWorkspaces(true, { visibleOnFullScreen: true });
    created.webContents.setWindowOpenHandler(() => ({ action: "deny" }));
    created.webContents.on("will-navigate", (event) => event.preventDefault());
    created.webContents.on("did-finish-load", () => {
      ready = true;
      push();
    });
    created.on("moved", () => {
      const [px, py] = created.getPosition();
      if (px !== undefined && py !== undefined) {
        settings.update({ miniPosition: { x: px, y: py } });
      }
    });
    created.on("closed", () => {
      window = null;
      ready = false;
    });
    void created.loadFile(join(panelDir, "mini.html"));
    window = created;
    return created;
  };

  return {
    /** Shows or hides the bar for the current call; `wanted` is whether the person should see it now. */
    sync(state: CallShellState | null, wanted: boolean): void {
      call = state;
      if (!state || !wanted) {
        window?.hide();
        return;
      }
      const bar = open();
      push();
      if (!bar.isVisible()) {
        bar.showInactive();
      }
    },
    get visible(): boolean {
      return window !== null && !window.isDestroyed() && window.isVisible();
    },
    /** For tests and the shell: the bar's web contents, when it exists. */
    get webContents() {
      return window && !window.isDestroyed() ? window.webContents : null;
    },
    destroy(): void {
      if (window && !window.isDestroyed()) {
        window.destroy();
      }
    },
  };
}
