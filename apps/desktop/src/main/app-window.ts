import { BrowserWindow, nativeTheme, screen, shell, type NativeImage } from "electron";
import { join, sep } from "node:path";
import { pathToFileURL } from "node:url";
import { classifyNavigation, isSafeExternal } from "./navigation";
import type { SettingsStore } from "./settings";

/** Window backgrounds that match the app's two themes, shown for the moment before the page paints. */
const BACKGROUND = { dark: "#0e1116", light: "#f4f6f9" } as const;

type Options = {
  /** The Lumio server this window shows; null until one has been chosen. */
  serverOrigin: string | null;
  settings: SettingsStore;
  preload: string;
  /** Folder with the local pages (setup, mini window, source picker). */
  panelDir: string;
  icon: NativeImage;
  /** Whether the app is really quitting (otherwise closing the window may only hide it). */
  quitting: () => boolean;
  /** Start without showing (the app was started at login). */
  startHidden: boolean;
  onVisibilityChange: () => void;
};

function savedBoundsAreOnScreen(bounds: { x: number; y: number; width: number; height: number }): boolean {
  return screen.getAllDisplays().some(({ workArea }) => {
    const overlapX = Math.min(bounds.x + bounds.width, workArea.x + workArea.width) - Math.max(bounds.x, workArea.x);
    const overlapY = Math.min(bounds.y + bounds.height, workArea.y + workArea.height) - Math.max(bounds.y, workArea.y);
    return overlapX > 100 && overlapY > 100;
  });
}

/** The `file:` prefix every local page lives under (with the trailing slash, so a sibling folder cannot match). */
export function panelPrefix(panelDir: string): string {
  return pathToFileURL(`${panelDir}${sep}`).toString();
}

/** The page shown when there is no server yet, or the chosen one cannot be reached. */
export function setupUrl(panelDir: string, query: Record<string, string>): string {
  const url = pathToFileURL(join(panelDir, "setup.html"));
  for (const [key, value] of Object.entries(query)) {
    url.searchParams.set(key, value);
  }
  return url.toString();
}

/**
 * The window that shows the Lumio web app. It holds the desktop bridge, so it may only ever show the
 * server's own pages (and a sign-in page): every other link opens in the system browser or is refused.
 */
export function createAppWindow(options: Options) {
  const { serverOrigin, settings, panelDir } = options;
  const saved = settings.get().bounds;
  const bounds = saved && savedBoundsAreOnScreen(saved) ? saved : null;
  const window = new BrowserWindow({
    title: "Lumio",
    width: bounds?.width ?? 1280,
    height: bounds?.height ?? 800,
    ...(bounds ? { x: bounds.x, y: bounds.y } : {}),
    minWidth: 360,
    minHeight: 480,
    show: false,
    autoHideMenuBar: true,
    icon: options.icon,
    backgroundColor: nativeTheme.shouldUseDarkColors ? BACKGROUND.dark : BACKGROUND.light,
    webPreferences: {
      preload: options.preload,
      contextIsolation: true,
      sandbox: true,
      nodeIntegration: false,
      webSecurity: true,
      spellcheck: true,
      // A call must keep running while the window is hidden in the tray or covered by another one.
      backgroundThrottling: false,
    },
  });
  if (bounds?.maximized) {
    window.maximize();
  }

  const { webContents } = window;
  webContents.setWindowOpenHandler(({ url }) => {
    if (isSafeExternal(url)) {
      void shell.openExternal(url);
    }
    return { action: "deny" };
  });
  const guard = (event: { preventDefault(): void }, url: string) => {
    if (url.startsWith(panelPrefix(panelDir))) {
      return;
    }
    const verdict = serverOrigin ? classifyNavigation(url, serverOrigin) : "blocked";
    if (verdict === "app") {
      return;
    }
    event.preventDefault();
    if (verdict === "external" && isSafeExternal(url)) {
      void shell.openExternal(url);
    }
  };
  webContents.on("will-navigate", (event) => guard(event, event.url));
  webContents.on("will-redirect", (event) => guard(event, event.url));
  webContents.on("will-attach-webview", (event) => event.preventDefault());

  webContents.on("did-fail-load", (_event, code, _description, url, isMainFrame) => {
    // -3 is a navigation that was replaced by another one, which is not a failure.
    if (isMainFrame && code !== -3 && serverOrigin && url.startsWith(serverOrigin)) {
      void window.loadURL(setupUrl(panelDir, { reason: "unreachable", server: serverOrigin }));
    }
  });
  webContents.on("render-process-gone", (_event, details) => {
    if (details.reason !== "clean-exit" && details.reason !== "killed") {
      webContents.reload();
    }
  });

  const remember = () => {
    if (window.isDestroyed() || window.isMinimized()) {
      return;
    }
    const normal = window.getNormalBounds();
    settings.update({ bounds: { ...normal, maximized: window.isMaximized() } });
  };
  let timer: NodeJS.Timeout | undefined;
  const rememberSoon = () => {
    clearTimeout(timer);
    timer = setTimeout(remember, 600);
  };
  window.on("resize", rememberSoon);
  window.on("move", rememberSoon);

  window.on("close", (event) => {
    clearTimeout(timer);
    remember();
    if (!options.quitting() && settings.get().closeToTray) {
      event.preventDefault();
      window.hide();
    }
  });
  window.on("show", options.onVisibilityChange);
  window.on("hide", options.onVisibilityChange);
  window.on("minimize", options.onVisibilityChange);
  window.on("restore", options.onVisibilityChange);
  window.once("ready-to-show", () => {
    if (!options.startHidden) {
      window.show();
    }
  });
  return window;
}
