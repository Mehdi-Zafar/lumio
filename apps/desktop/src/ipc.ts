/** Channel names between the desktop main process and the pages it hosts. */
export const IPC = {
  copyText: "lumio:copy-text",
  openExternal: "lumio:open-external",
  notify: "lumio:notify",
  notificationClick: "lumio:notification-click",
  keepAwake: "lumio:keep-awake",
  setBadge: "lumio:set-badge",
  reportCall: "lumio:report-call",
  callCommand: "lumio:call-command",
  openPath: "lumio:open-path",
  /** Local panels (mini window, source picker, server setup). */
  panelState: "lumio-panel:state",
  panelCommand: "lumio-panel:command",
  pickerSources: "lumio-panel:picker-sources",
  pickerChoose: "lumio-panel:picker-choose",
  setupSave: "lumio-panel:setup-save",
  setupInfo: "lumio-panel:setup-info",
} as const;

/** The argument the main process gives the app window's preload so it knows which origin may use the bridge. */
export const SERVER_ORIGIN_ARG = "--lumio-server-origin=";
