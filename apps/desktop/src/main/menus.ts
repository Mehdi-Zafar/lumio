import type { MenuItemConstructorOptions } from "electron";
import type { CallShellState } from "@lumio/shared";
import type { Settings } from "./settings";

export type UpdateState = { phase: "off" | "idle" | "checking" | "downloading" | "ready" | "error"; version?: string };

export type MenuContext = {
  call: CallShellState | null;
  settings: Settings;
  miniVisible: boolean;
  update: UpdateState;
  /** Where this app is pointed (shown so a person can tell which server they are on). */
  server: string | null;
  actions: {
    show(): void;
    quit(): void;
    command(command: "toggle-mute" | "toggle-camera" | "leave"): void;
    toggleMini(): void;
    setSetting(patch: Partial<Settings>): void;
    changeServer(): void;
    checkForUpdates(): void;
    installUpdate(): void;
  };
};

function updateItem({ update, actions }: MenuContext): MenuItemConstructorOptions {
  switch (update.phase) {
    case "ready":
      return { label: `Restart to update${update.version ? ` to ${update.version}` : ""}`, click: actions.installUpdate };
    case "checking":
      return { label: "Checking for updates…", enabled: false };
    case "downloading":
      return { label: "Downloading update…", enabled: false };
    default:
      return { label: "Check for updates…", click: actions.checkForUpdates };
  }
}

function preferenceItems({ settings, actions }: MenuContext): MenuItemConstructorOptions[] {
  return [
    {
      label: "Start Lumio when I sign in",
      type: "checkbox",
      checked: settings.launchAtLogin,
      click: (item) => actions.setSetting({ launchAtLogin: item.checked }),
    },
    {
      label: "Keep running in the tray when closed",
      type: "checkbox",
      checked: settings.closeToTray,
      click: (item) => actions.setSetting({ closeToTray: item.checked }),
    },
    {
      label: "Show call controls when Lumio is out of sight",
      type: "checkbox",
      checked: settings.miniWindow,
      click: (item) => actions.setSetting({ miniWindow: item.checked }),
    },
  ];
}

/** The tray icon's menu: the call's controls first while there is a call. */
export function trayTemplate(context: MenuContext): MenuItemConstructorOptions[] {
  const { call, actions, miniVisible } = context;
  const items: MenuItemConstructorOptions[] = [{ label: "Open Lumio", click: actions.show }];
  if (call) {
    items.push(
      { type: "separator" },
      { label: call.title, enabled: false },
      { label: call.muted ? "Unmute" : "Mute", click: () => actions.command("toggle-mute") },
      { label: call.cameraOn ? "Turn camera off" : "Turn camera on", click: () => actions.command("toggle-camera") },
      { label: "Show call controls", type: "checkbox", checked: miniVisible, click: actions.toggleMini },
      { label: "Leave meeting", click: () => actions.command("leave") },
    );
  }
  items.push(
    { type: "separator" },
    ...preferenceItems(context),
    { type: "separator" },
    updateItem(context),
    { label: "Change server…", click: actions.changeServer },
    { type: "separator" },
    { label: "Quit Lumio", click: actions.quit },
  );
  return items;
}

/** The application menu. Windows and Linux hide it until Alt is pressed; macOS shows it in the menu bar. */
export function appMenuTemplate(context: MenuContext, options: { isMac: boolean; devTools: boolean }): MenuItemConstructorOptions[] {
  const { actions, server } = context;
  const lumio: MenuItemConstructorOptions = {
    label: "Lumio",
    submenu: [
      ...(server ? ([{ label: server, enabled: false }, { type: "separator" }] as MenuItemConstructorOptions[]) : []),
      updateItem(context),
      { label: "Change server…", click: actions.changeServer },
      { type: "separator" },
      ...preferenceItems(context),
      { type: "separator" },
      ...(options.isMac ? ([{ role: "hide" }, { role: "hideOthers" }, { type: "separator" }] as MenuItemConstructorOptions[]) : []),
      { label: "Quit Lumio", accelerator: options.isMac ? "Command+Q" : "Alt+F4", click: actions.quit },
    ],
  };
  const view: MenuItemConstructorOptions = {
    label: "View",
    submenu: [
      { role: "togglefullscreen" },
      { type: "separator" },
      { role: "resetZoom" },
      { role: "zoomIn" },
      { role: "zoomOut" },
      ...(options.devTools ? ([{ type: "separator" }, { role: "reload" }, { role: "toggleDevTools" }] as MenuItemConstructorOptions[]) : []),
    ],
  };
  return [lumio, { role: "editMenu" }, view, { role: "windowMenu" }];
}
