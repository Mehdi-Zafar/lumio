import type { BrowserWindow} from "electron";
import { app, clipboard, ipcMain, nativeImage, powerSaveBlocker, shell, type IpcMainEvent, type IpcMainInvokeEvent } from "electron";
import { CallShellState, DesktopNotification } from "@lumio/shared";
import { IPC } from "../ipc";
import { panelPrefix } from "./app-window";
import type { CallShell } from "./call-shell";
import { isAppPage, isSafeExternal } from "./navigation";
import { normalizeServerUrl } from "./server-url";

type Options = {
  serverOrigin: string | null;
  panelDir: string;
  getWindow: () => BrowserWindow | null;
  callShell: CallShell;
  showNotification: (notification: DesktopNotification) => void;
  /** The app page has registered its listener for paths, so queued ones can be delivered. */
  onPathListenerReady: () => void;
  /** The setup page chose a server. */
  onServerChosen: (origin: string) => void;
  onRetry: () => void;
};

const OVERLAY_PREFIX = "data:image/png;base64,";

/**
 * Everything the pages may ask of the shell. Each handler first checks who is asking: the bridge answers
 * only the app window while it shows the server's own page, the panel API only our packaged local pages.
 */
export function registerIpc(options: Options): void {
  const { serverOrigin, panelDir, getWindow, callShell } = options;

  const fromApp = (event: IpcMainEvent | IpcMainInvokeEvent): boolean =>
    serverOrigin !== null && event.sender === getWindow()?.webContents && isAppPage(event.senderFrame?.url, serverOrigin);
  const fromPanel = (event: IpcMainEvent | IpcMainInvokeEvent): boolean => (event.senderFrame?.url ?? "").startsWith(panelPrefix(panelDir));

  // The preload asks synchronously, before the page runs, to learn which kind of page it is serving.
  ipcMain.on("lumio:boot", (event) => {
    event.returnValue = {
      serverOrigin,
      panelPrefix: panelPrefix(panelDir),
      appVersion: app.getVersion(),
      os: process.platform === "win32" || process.platform === "darwin" ? process.platform : "linux",
    };
  });

  ipcMain.handle(IPC.copyText, (event, text: unknown) => {
    if (!fromApp(event) || typeof text !== "string") {
      return;
    }
    clipboard.writeText(text.slice(0, 100_000));
  });
  ipcMain.on(IPC.openExternal, (event, url: unknown) => {
    if (fromApp(event) && typeof url === "string" && isSafeExternal(url)) {
      void shell.openExternal(url);
    }
  });
  ipcMain.on(IPC.notify, (event, payload: unknown) => {
    const parsed = DesktopNotification.safeParse(payload);
    if (fromApp(event) && parsed.success) {
      options.showNotification(parsed.data);
    }
  });

  let blocker: number | null = null;
  ipcMain.on(IPC.keepAwake, (event, on: unknown) => {
    if (!fromApp(event)) {
      return;
    }
    if (on === true && blocker === null) {
      blocker = powerSaveBlocker.start("prevent-display-sleep");
    } else if (on !== true && blocker !== null) {
      powerSaveBlocker.stop(blocker);
      blocker = null;
    }
  });

  ipcMain.on(IPC.setBadge, (event, count: unknown, overlay: unknown) => {
    if (!fromApp(event) || typeof count !== "number" || !Number.isInteger(count) || count < 0 || count > 99_999) {
      return;
    }
    app.setBadgeCount(count);
    const window = getWindow();
    if (process.platform === "win32" && window) {
      if (typeof overlay === "string" && overlay.startsWith(OVERLAY_PREFIX) && overlay.length < 50_000) {
        window.setOverlayIcon(nativeImage.createFromDataURL(overlay), `${count} unread`);
      } else {
        window.setOverlayIcon(null, "");
      }
    }
  });

  ipcMain.on(IPC.reportCall, (event, state: unknown) => {
    if (!fromApp(event)) {
      return;
    }
    if (state === null) {
      callShell.set(null);
      return;
    }
    const parsed = CallShellState.safeParse(state);
    if (parsed.success) {
      callShell.set(parsed.data);
    }
  });

  ipcMain.on("lumio:path-listener-ready", (event) => {
    if (fromApp(event)) {
      options.onPathListenerReady();
    }
  });

  ipcMain.handle(IPC.setupInfo, (event) => {
    if (!fromPanel(event)) {
      return null;
    }
    return { server: serverOrigin };
  });
  ipcMain.handle(IPC.setupSave, (event, input: unknown) => {
    if (!fromPanel(event) || typeof input !== "string") {
      return { ok: false, error: "That did not work. Try again." };
    }
    const origin = normalizeServerUrl(input);
    if (!origin) {
      return { ok: false, error: "That is not a server address. Use something like meet.example.com." };
    }
    options.onServerChosen(origin);
    return { ok: true };
  });
  ipcMain.on("lumio-panel:retry", (event) => {
    if (fromPanel(event)) {
      options.onRetry();
    }
  });
}
