import type { BrowserWindow} from "electron";
import { app, dialog, globalShortcut, Menu, nativeImage, session, systemPreferences, Tray, type NativeImage } from "electron";
import { join } from "node:path";
import { DESKTOP_PROTOCOL, parseDeepLink } from "@lumio/shared";
import { IPC } from "../ipc";
import { loadAppConfig } from "./app-config";
import { createAppWindow, setupUrl } from "./app-window";
import { CallShell } from "./call-shell";
import { registerIpc } from "./ipc";
import { appMenuTemplate, trayTemplate, type MenuContext, type UpdateState } from "./menus";
import { createMiniWindow, type MiniCommand } from "./mini-window";
import { permissionAllowed } from "./navigation";
import { createNotifier } from "./notifier";
import { installScreenShare } from "./screen-share";
import { resolveServerUrl } from "./server-url";
import { SettingsStore, type Settings } from "./settings";
import { registerShortcuts, unregisterShortcuts } from "./shortcuts";
import { createUpdater } from "./updater";

// Switches that must be set before the app is ready.
/** Test runs use fake devices and a scripted picker. Never honoured in an installed build. */
const e2e = process.env.LUMIO_E2E === "1" && !app.isPackaged;
if (e2e) {
  app.commandLine.appendSwitch("use-fake-device-for-media-stream");
  app.commandLine.appendSwitch("use-fake-ui-for-media-stream");
  app.commandLine.appendSwitch("autoplay-policy", "no-user-gesture-required");
}
if (process.platform === "linux") {
  // Screen capture on Wayland goes through PipeWire.
  app.commandLine.appendSwitch("enable-features", "WebRTCPipeWireCapturer");
}
// Notifications are grouped under this name on Windows.
app.setAppUserModelId("app.lumio.desktop");

const argvLink = (argv: string[]): string | undefined => argv.find((argument) => argument.startsWith(`${DESKTOP_PROTOCOL}://`));

if (!app.requestSingleInstanceLock()) {
  app.quit();
} else {
  void run();
}

async function run(): Promise<void> {
  let quitting = false;
  let pendingPath: string | null = null;
  let listenerReady = false;
  let miniPinned = false;
  let update: UpdateState = { phase: "off" };
  let tray: Tray | null = null;
  let window: BrowserWindow | null = null;

  // A link that arrives before the app is ready (macOS) is kept and opened once it is.
  app.on("open-url", (event, url) => {
    event.preventDefault();
    handleLink(url);
  });
  app.on("second-instance", (_event, argv) => {
    const link = argvLink(argv);
    if (link) {
      handleLink(link);
    } else {
      showMain();
    }
  });
  await app.whenReady();

  const bundled = loadAppConfig(__dirname);
  const settings = new SettingsStore(join(app.getPath("userData"), "settings.json"));
  const serverOrigin = resolveServerUrl({ environment: process.env.LUMIO_SERVER_URL, saved: settings.get().serverUrl, bundled: bundled.serverUrl });
  const panelDir = join(__dirname, "panels");
  const preload = join(__dirname, "preload.cjs");
  const icon = nativeImage.createFromPath(join(__dirname, "icon.png"));
  const callShell = new CallShell();

  if (app.isPackaged) {
    app.setAsDefaultProtocolClient(DESKTOP_PROTOCOL);
  }
  applyLoginItem(settings.get());

  function showMain(): void {
    if (!window || window.isDestroyed()) {
      return;
    }
    if (window.isMinimized()) {
      window.restore();
    }
    window.show();
    window.focus();
  }

  function sendToApp(channel: string, ...args: unknown[]): void {
    if (window && !window.isDestroyed()) {
      window.webContents.send(channel, ...args);
    }
  }

  function deliverPath(): void {
    if (pendingPath && listenerReady) {
      sendToApp(IPC.openPath, pendingPath);
      pendingPath = null;
    }
  }

  function handleLink(link: string): void {
    const path = parseDeepLink(link);
    if (!path) {
      return;
    }
    pendingPath = path;
    showMain();
    deliverPath();
  }

  const notifier = createNotifier((tag) => {
    showMain();
    sendToApp(IPC.notificationClick, tag);
  });

  const mini = createMiniWindow({
    settings,
    preload,
    panelDir,
    onCommand: (command: MiniCommand) => {
      if (command === "expand") {
        miniPinned = false;
        showMain();
      } else {
        sendToApp(IPC.callCommand, command);
      }
    },
  });

  const updater = createUpdater(bundled.updateUrl, (state) => {
    update = state;
    refreshMenus();
  });

  function mainOutOfSight(): boolean {
    return !window || window.isDestroyed() || !window.isVisible() || window.isMinimized();
  }

  function syncMini(): void {
    mini.sync(callShell.state, settings.get().miniWindow && (miniPinned || mainOutOfSight()));
    refreshMenus();
  }

  function applySettings(patch: Partial<Settings>): void {
    const next = settings.update(patch);
    if (patch.launchAtLogin !== undefined) {
      applyLoginItem(next);
    }
    syncMini();
  }

  function menuContext(): MenuContext {
    return {
      call: callShell.state,
      settings: settings.get(),
      miniVisible: mini.visible,
      update,
      server: serverOrigin,
      actions: {
        show: showMain,
        quit: () => app.quit(),
        command: (command) => sendToApp(IPC.callCommand, command),
        toggleMini: () => {
          miniPinned = !mini.visible;
          syncMini();
        },
        setSetting: applySettings,
        changeServer: () => {
          showMain();
          if (window && !window.isDestroyed()) {
            void window.loadURL(setupUrl(panelDir, serverOrigin ? { server: serverOrigin } : {}));
          }
        },
        checkForUpdates: () => void updater.check(),
        installUpdate: () => updater.install(),
      },
    };
  }

  function refreshMenus(): void {
    const context = menuContext();
    tray?.setContextMenu(Menu.buildFromTemplate(trayTemplate(context)));
    tray?.setToolTip(context.call ? `Lumio: ${context.call.title}` : "Lumio");
    Menu.setApplicationMenu(Menu.buildFromTemplate(appMenuTemplate(context, { isMac: process.platform === "darwin", devTools: !app.isPackaged })));
  }

  registerIpc({
    serverOrigin,
    panelDir,
    getWindow: () => window,
    callShell,
    showNotification: (notification) => notifier.show(notification),
    onPathListenerReady: () => {
      listenerReady = true;
      deliverPath();
    },
    onServerChosen: (origin) => {
      settings.update({ serverUrl: origin });
      // The window's permissions and bridge belong to one server, so the simplest correct move is a fresh start.
      app.relaunch();
      app.exit(0);
    },
    onRetry: () => {
      if (window && !window.isDestroyed() && serverOrigin) {
        void window.loadURL(serverOrigin);
      }
    },
  });

  if (serverOrigin) {
    secureSession(serverOrigin);
  }

  // The window.
  const startHidden = process.argv.includes("--hidden") || app.getLoginItemSettings().wasOpenedAtLogin;
  window = createAppWindow({
    serverOrigin,
    settings,
    preload,
    panelDir,
    icon,
    quitting: () => quitting,
    startHidden: startHidden && serverOrigin !== null,
    onVisibilityChange: syncMini,
  });
  window.webContents.on("did-start-navigation", (_event, _url, _inPlace, isMainFrame) => {
    if (isMainFrame) {
      listenerReady = false;
    }
  });
  const first = argvLink(process.argv);
  if (first) {
    pendingPath = parseDeepLink(first);
  }
  if (serverOrigin) {
    void window.loadURL(serverOrigin + (pendingPath && pendingPath !== "/" ? pendingPath : ""));
    // Opened by the address, so it is not delivered again once the page announces itself.
    pendingPath = null;
  } else {
    void window.loadURL(setupUrl(panelDir, {}));
  }

  tray = createTray(icon);
  tray.on("click", () => {
    if (window?.isVisible() && !window.isMinimized()) {
      window.hide();
    } else {
      showMain();
    }
  });
  callShell.on("change", syncMini);
  refreshMenus();

  const shortcutHandlers = {
    toggleMute: () => sendToApp(IPC.callCommand, "toggle-mute"),
    toggleCamera: () => sendToApp(IPC.callCommand, "toggle-camera"),
    showHide: () => (window?.isVisible() && !window.isMinimized() ? window.hide() : showMain()),
  };
  const failed = registerShortcuts(settings.get().shortcuts, shortcutHandlers);
  if (failed.length > 0) {
    console.warn(`Shortcuts not registered (another app may use them): ${failed.join(", ")}`);
  }

  updater.start();

  app.on("activate", showMain);
  app.on("window-all-closed", () => {
    if (process.platform !== "darwin" && !settings.get().closeToTray) {
      app.quit();
    }
  });
  app.on("before-quit", (event) => {
    if (!quitting && callShell.state && !e2e) {
      const choice = dialog.showMessageBoxSync({
        type: "question",
        buttons: ["Stay in the meeting", "Quit Lumio"],
        defaultId: 0,
        cancelId: 0,
        message: "You are in a meeting.",
        detail: "Quitting leaves it.",
      });
      if (choice === 0) {
        event.preventDefault();
        return;
      }
    }
    quitting = true;
  });
  app.on("will-quit", () => {
    unregisterShortcuts();
    mini.destroy();
  });

  if (e2e) {
    (globalThis as Record<string, unknown>).lumioE2E = {
      handleLink,
      /** Whether the system accepted a shortcut. */
      shortcutRegistered: (name: "toggleMute" | "toggleCamera" | "showHide") => globalShortcut.isRegistered(settings.get().shortcuts[name]),
      /** Runs what a shortcut does (a test cannot press a global key). */
      fireShortcut: (name: "toggleMute" | "toggleCamera" | "showHide") => shortcutHandlers[name](),
      callState: () => callShell.state,
      miniVisible: () => mini.visible,
      windowVisible: () => (window ? window.isVisible() && !window.isMinimized() : false),
      hide: () => window?.hide(),
      minimize: () => window?.minimize(),
      show: showMain,
    };
  }

  /** The session of the app window: who may use the camera, screen and notifications, and what the page may call itself. */
  function secureSession(origin: string): void {
    const ses = session.defaultSession;
    // Google refuses to sign in from a browser that calls itself Electron, so the app presents as plain Chromium.
    ses.setUserAgent(app.userAgentFallback.replace(/\s(Electron|lumio-desktop|@lumio\/desktop)\/\S+/gi, ""));
    ses.setPermissionCheckHandler((_contents, permission, requestingOrigin) => permissionAllowed(permission, requestingOrigin, origin));
    ses.setPermissionRequestHandler((_contents, permission, callback, details) => {
      if (!permissionAllowed(permission, details.requestingUrl, origin)) {
        callback(false);
        return;
      }
      if (permission === "media") {
        const types = "mediaTypes" in details && Array.isArray(details.mediaTypes) ? details.mediaTypes : [];
        void allowSystemMedia(types).then(callback);
        return;
      }
      callback(true);
    });
    installScreenShare({
      session: ses,
      serverOrigin: origin,
      preload,
      panelDir,
      getParent: () => window,
      autoPick: e2e && process.env.LUMIO_E2E_PICK === "first",
    });
  }
}

function applyLoginItem(settings: Settings): void {
  // A development run must not register the Electron binary to start at login.
  if (app.isPackaged) {
    app.setLoginItemSettings({ openAtLogin: settings.launchAtLogin, args: ["--hidden"] });
  }
}

/** macOS asks the person once for camera and microphone access; other systems need nothing here. */
async function allowSystemMedia(types: string[]): Promise<boolean> {
  if (process.platform !== "darwin") {
    return true;
  }
  for (const type of types) {
    const kind = type === "audio" ? "microphone" : type === "video" ? "camera" : null;
    if (!kind) {
      continue;
    }
    const status = systemPreferences.getMediaAccessStatus(kind);
    if (status === "denied" || status === "restricted") {
      return false;
    }
    if (status === "not-determined" && !(await systemPreferences.askForMediaAccess(kind))) {
      return false;
    }
  }
  return true;
}

function createTray(icon: NativeImage): Tray {
  const size = process.platform === "darwin" ? 18 : process.platform === "win32" ? 16 : 24;
  const tray = new Tray(icon.resize({ width: size, height: size }));
  tray.setToolTip("Lumio");
  return tray;
}
