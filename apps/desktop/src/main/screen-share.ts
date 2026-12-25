import { BrowserWindow, desktopCapturer, ipcMain, type DesktopCapturerSource, type Session } from "electron";
import { join } from "node:path";
import { IPC } from "../ipc";
import { isAppPage } from "./navigation";
import { panelPrefix } from "./app-window";

type PickerSource = { id: string; name: string; kind: "screen" | "window"; thumbnail: string };

type Options = {
  session: Session;
  serverOrigin: string;
  preload: string;
  panelDir: string;
  /** The app window: the picker sits on top of it, and it is left out of the list. */
  getParent: () => BrowserWindow | null;
  /** Test hook: pick the first screen without showing the picker. Ignored in installed builds. */
  autoPick: boolean;
};

/** Asks which screen or window to share, with a live thumbnail of each. Resolves null when cancelled. */
function pick(sources: DesktopCapturerSource[], { preload, panelDir, getParent }: Options): Promise<DesktopCapturerSource | null> {
  return new Promise((resolve) => {
    const parent = getParent();
    const picker = new BrowserWindow({
      width: 780,
      height: 560,
      minWidth: 480,
      minHeight: 360,
      title: "Share your screen",
      ...(parent && !parent.isDestroyed() ? { parent, modal: true } : {}),
      show: false,
      autoHideMenuBar: true,
      minimizable: false,
      maximizable: false,
      webPreferences: { preload, contextIsolation: true, sandbox: true, nodeIntegration: false },
    });
    let settled = false;
    const finish = (source: DesktopCapturerSource | null) => {
      if (settled) {
        return;
      }
      settled = true;
      ipcMain.removeListener(IPC.pickerChoose, onChoose);
      if (!picker.isDestroyed()) {
        picker.destroy();
      }
      resolve(source);
    };
    const onChoose = (event: Electron.IpcMainEvent, id: unknown) => {
      if (event.sender !== picker.webContents || !(event.senderFrame?.url ?? "").startsWith(panelPrefix(panelDir))) {
        return;
      }
      finish(typeof id === "string" ? (sources.find((source) => source.id === id) ?? null) : null);
    };
    ipcMain.on(IPC.pickerChoose, onChoose);
    picker.on("closed", () => finish(null));
    picker.webContents.setWindowOpenHandler(() => ({ action: "deny" }));
    picker.webContents.on("will-navigate", (event) => event.preventDefault());
    picker.webContents.on("did-finish-load", () => {
      const list: PickerSource[] = sources.map((source) => ({
        id: source.id,
        name: source.name,
        kind: source.id.startsWith("screen:") ? "screen" : "window",
        thumbnail: source.thumbnail.toDataURL(),
      }));
      picker.webContents.send(IPC.pickerSources, list);
      picker.show();
    });
    void picker.loadFile(join(panelDir, "picker.html"));
  });
}

/**
 * Answers the page's request to share the screen. macOS 15 and later show their own picker; everywhere
 * else the app shows its own list. Only the server's pages are answered; system audio is offered on
 * Windows, where the system can loop it back.
 */
export function installScreenShare(options: Options): void {
  const { session, serverOrigin, getParent, autoPick } = options;
  session.setDisplayMediaRequestHandler(
    (request, callback) => {
      if (!isAppPage(request.frame?.url, serverOrigin)) {
        callback({});
        return;
      }
      void (async () => {
        try {
          const own = getParent()?.getMediaSourceId();
          const all = await desktopCapturer.getSources({ types: ["screen", "window"], thumbnailSize: { width: 360, height: 220 } });
          const sources = all.filter((source) => source.id !== own);
          const chosen = autoPick ? (sources[0] ?? null) : await pick(sources, options);
          if (!chosen) {
            callback({});
            return;
          }
          callback({ video: chosen, ...(request.audioRequested && process.platform === "win32" ? { audio: "loopback" as const } : {}) });
        } catch {
          callback({});
        }
      })();
    },
    { useSystemPicker: true },
  );
}
