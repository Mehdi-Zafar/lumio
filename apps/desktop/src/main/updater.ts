import { app, dialog } from "electron";
import type { UpdateState } from "./menus";

const CHECK_EVERY_MS = 6 * 60 * 60 * 1000;

/**
 * Updates from the address the build was given (`LUMIO_BUILD_UPDATE_URL`). Without one, or when running from
 * source, the app never looks for updates. A new version downloads in the background and is installed
 * the next time the app quits, or at once when the person chooses "Restart to update".
 */
export function createUpdater(updateUrl: string | null, onChange: (state: UpdateState) => void) {
  let state: UpdateState = { phase: "off" };
  const set = (next: UpdateState) => {
    state = next;
    onChange(next);
  };
  const enabled = app.isPackaged && updateUrl !== null;
  if (!enabled) {
    return {
      get state() {
        return state;
      },
      start() {},
      async check() {
        await dialog.showMessageBox({
          type: "info",
          message: app.isPackaged ? "Updates are not set up for this build." : "Updates are only checked in installed builds.",
        });
      },
      install() {},
    };
  }
  set({ phase: "idle" });
  let started = false;
  const load = async () => {
    const { autoUpdater } = await import("electron-updater");
    if (!started) {
      started = true;
      autoUpdater.autoDownload = true;
      autoUpdater.autoInstallOnAppQuit = true;
      // Only full installers are published; never fetch a separate web package.
      autoUpdater.disableWebInstaller = true;
      autoUpdater.setFeedURL({ provider: "generic", url: updateUrl });
      autoUpdater.on("checking-for-update", () => set({ phase: "checking" }));
      autoUpdater.on("update-available", (info) => set({ phase: "downloading", version: info.version }));
      autoUpdater.on("update-not-available", () => set({ phase: "idle" }));
      autoUpdater.on("update-downloaded", (info) => set({ phase: "ready", version: info.version }));
      autoUpdater.on("error", () => set({ phase: "error" }));
    }
    return autoUpdater;
  };
  const check = async () => {
    try {
      await (await load()).checkForUpdates();
    } catch {
      set({ phase: "error" });
    }
  };
  return {
    get state() {
      return state;
    },
    start() {
      void check();
      setInterval(() => void check(), CHECK_EVERY_MS).unref();
    },
    async check() {
      await check();
      if (state.phase === "idle") {
        await dialog.showMessageBox({ type: "info", message: "Lumio is up to date." });
      } else if (state.phase === "error") {
        await dialog.showMessageBox({ type: "warning", message: "Could not check for updates.", detail: "Check your connection and try again." });
      }
    },
    install() {
      void load().then((autoUpdater) => autoUpdater.quitAndInstall());
    },
  };
}
