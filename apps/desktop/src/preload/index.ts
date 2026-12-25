import { contextBridge, ipcRenderer } from "electron";
import type { CallShellCommand, CallShellState, DesktopBridge, DesktopNotification } from "@lumio/shared";
import { IPC } from "../ipc";

type Boot = { serverOrigin: string | null; panelPrefix: string; appVersion: string; os: DesktopBridge["os"] };

/** Subscribes to a channel from the main process; returns the unsubscribe. */
function listen<T>(channel: string, listener: (value: T) => void): () => void {
  const handler = (_event: Electron.IpcRendererEvent, value: T) => listener(value);
  ipcRenderer.on(channel, handler);
  return () => ipcRenderer.removeListener(channel, handler);
}

// One preload serves every window. It decides what to expose from the page it is running in: the Lumio
// server's own pages get the bridge, our packaged local pages get the panel API, nothing else gets anything.
const boot = ipcRenderer.sendSync("lumio:boot") as Boot;

if (boot.serverOrigin !== null && window.location.origin === boot.serverOrigin) {
  const bridge: DesktopBridge = {
    version: 1,
    os: boot.os,
    appVersion: boot.appVersion,
    copyText: (text: string) => ipcRenderer.invoke(IPC.copyText, text),
    openExternal: (url: string) => ipcRenderer.send(IPC.openExternal, url),
    notify: (notification: DesktopNotification) => ipcRenderer.send(IPC.notify, notification),
    onNotificationClick: (listener) => listen<string>(IPC.notificationClick, listener),
    keepAwake: (on: boolean) => ipcRenderer.send(IPC.keepAwake, on),
    setBadge: (count: number, overlay: string | null) => ipcRenderer.send(IPC.setBadge, count, overlay),
    reportCall: (state: CallShellState | null) => ipcRenderer.send(IPC.reportCall, state),
    onCallCommand: (listener: (command: CallShellCommand) => void) => listen<CallShellCommand>(IPC.callCommand, listener),
    onOpenPath: (listener) => {
      const stop = listen<string>(IPC.openPath, listener);
      // Tells the main process a queued link can be delivered now.
      ipcRenderer.send("lumio:path-listener-ready");
      return stop;
    },
  };
  contextBridge.exposeInMainWorld("lumioDesktop", bridge);
} else if (window.location.href.startsWith(boot.panelPrefix)) {
  const panel = {
    onState: (listener: (state: CallShellState | null) => void) => listen(IPC.panelState, listener),
    command: (command: string) => ipcRenderer.send(IPC.panelCommand, command),
    onSources: (listener: (sources: unknown[]) => void) => listen(IPC.pickerSources, listener),
    choose: (id: string | null) => ipcRenderer.send(IPC.pickerChoose, id),
    setupInfo: () => ipcRenderer.invoke(IPC.setupInfo) as Promise<{ server: string | null } | null>,
    saveServer: (input: string) => ipcRenderer.invoke(IPC.setupSave, input) as Promise<{ ok: boolean; error?: string }>,
    retry: () => ipcRenderer.send("lumio-panel:retry"),
  };
  contextBridge.exposeInMainWorld("lumioPanel", panel);
}
