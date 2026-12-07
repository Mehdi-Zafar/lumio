/**
 * Everything that differs between the browser and the desktop shell goes through this interface, so
 * feature code never calls browser-only or Electron-only APIs directly. The desktop app (Phase 7)
 * installs its own implementation before the app mounts.
 */
export type Platform = {
  readonly kind: "web" | "desktop";
  copyText(text: string): Promise<void>;
  openExternal(url: string): void;
  /** Absolute invite link for a meeting code. */
  meetingLink(code: string): string;
};

const webPlatform: Platform = {
  kind: "web",
  async copyText(text) {
    await navigator.clipboard.writeText(text);
  },
  openExternal(url) {
    window.open(url, "_blank", "noopener,noreferrer");
  },
  meetingLink(code) {
    return `${window.location.origin}/m/${code}`;
  },
};

let current: Platform = webPlatform;

export function platform(): Platform {
  return current;
}

export function installPlatform(next: Platform): void {
  current = next;
}
