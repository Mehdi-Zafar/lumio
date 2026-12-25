import { execFile } from "node:child_process";
import { mkdtempSync, rmSync } from "node:fs";
import { createRequire } from "node:module";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { _electron as electron, expect, test, type ElectronApplication, type Page } from "@playwright/test";

const SERVER = process.env.E2E_BASE_URL ?? "http://localhost:5173";
// No trailing separator: on Windows "...\desktop\" would escape the closing quote and garble the arguments.
const appDir = resolve(fileURLToPath(new URL("..", import.meta.url)));
const electronPath = createRequire(import.meta.url)("electron") as string;

/** Hooks the app exposes to tests only when started with LUMIO_E2E (never in an installed build). */
type Hooks = {
  handleLink(link: string): void;
  shortcutRegistered(name: "toggleMute" | "toggleCamera" | "showHide"): boolean;
  fireShortcut(name: "toggleMute" | "toggleCamera" | "showHide"): void;
  callState(): { title: string; muted: boolean; cameraOn: boolean; speaker: string | null } | null;
  miniVisible(): boolean;
  windowVisible(): boolean;
  hide(): void;
  minimize(): void;
  show(): void;
};

function env(extra: Record<string, string> = {}): Record<string, string> {
  return { ...(process.env as Record<string, string>), LUMIO_E2E: "1", LUMIO_SERVER_URL: SERVER, ...extra };
}

/** Runs one of the app's test hooks in the main process and returns what it answers. */
function call<K extends keyof Hooks>(app: ElectronApplication, name: K, ...args: Parameters<Hooks[K]>): Promise<ReturnType<Hooks[K]>> {
  return app.evaluate(
    (_electron, [hookName, hookArgs]) => {
      const hooks = (globalThis as unknown as { lumioE2E: Record<string, (...values: unknown[]) => unknown> }).lumioE2E;
      return hooks[hookName as string]?.(...(hookArgs as unknown[]));
    },
    [name, args] as const,
  ) as Promise<ReturnType<Hooks[K]>>;
}

let userData: string;
let app: ElectronApplication;
let page: Page;

test.beforeEach(async () => {
  userData = mkdtempSync(join(tmpdir(), "lumio-desktop-"));
  app = await electron.launch({ args: [appDir, `--user-data-dir=${userData}`], env: env({ LUMIO_E2E_PICK: "first" }) });
  page = await app.firstWindow();
  await page.waitForURL(`${SERVER}/**`);
});

test.afterEach(async () => {
  // Undefined when the launch itself failed; that error is the one to report.
  await (app as ElectronApplication | undefined)?.close();
  rmSync(userData, { recursive: true, force: true });
});

test.describe("desktop app", () => {
  test("shows the web app with the desktop bridge and nothing else from Node", async () => {
    await expect.poll(() => page.evaluate(() => document.documentElement.dataset.platform)).toBe("desktop");
    expect(await page.evaluate(() => (window as unknown as { lumioDesktop?: { version: number } }).lumioDesktop?.version)).toBe(1);
    expect(await page.evaluate(() => typeof (window as unknown as { require?: unknown }).require)).toBe("undefined");
    // The web app defines a bare `process.env` for its libraries, in any browser; Node's own object has versions.
    expect(await page.evaluate(() => typeof (window as unknown as { process?: { versions?: unknown } }).process?.versions)).toBe("undefined");
    // The app presents as ordinary Chromium, so Google sign-in is not refused.
    expect(await page.evaluate(() => navigator.userAgent)).not.toMatch(/Electron/);
  });

  test("never leaves the server for a file or another scheme", async () => {
    await page.evaluate(() => {
      window.location.href = "file:///C:/Windows/win.ini";
    });
    await page.waitForTimeout(1500);
    expect(page.url().startsWith(SERVER)).toBe(true);
  });

  test("opens lumio:// links in the running app and ignores the rest", async () => {
    await expect(page.getByRole("link", { name: /sign in/i }).first()).toBeVisible();
    const open = (link: string) =>
      new Promise<void>((done, reject) => {
        execFile(electronPath, [appDir, `--user-data-dir=${userData}`, link], { env: env() }, (error) => (error ? reject(error) : done()));
      });
    await open("lumio://m/kqd-mvwx-pta");
    await expect(page).toHaveURL(`${SERVER}/m/kqd-mvwx-pta`);

    // A link the app does not recognise changes nothing.
    await page.goto(`${SERVER}/sign-in`);
    await open("lumio://settings");
    await page.waitForTimeout(1500);
    expect(page.url()).toBe(`${SERVER}/sign-in`);
  });

  test("tray, mini controls, global shortcuts and screen sharing follow a call", async () => {
    // Sign up and start a meeting in the desktop window.
    await page.goto(`${SERVER}/sign-up`);
    await page.getByLabel("Name").fill("Desk Top");
    await page.getByLabel("Email").fill(`desk.${Date.now()}@example.com`);
    await page.getByLabel("Password").fill("correct-horse-battery");
    await page.getByRole("button", { name: "Create account" }).click();
    await page.getByRole("button", { name: "New meeting" }).click();
    await expect(page.getByText("Network check passed")).toBeVisible({ timeout: 30_000 });
    await page.getByRole("button", { name: "Join meeting" }).click();
    await expect(page.getByRole("navigation", { name: "Call controls" })).toBeVisible();

    // The shell hears about the call, and the system accepted the shortcuts.
    await expect.poll(() => call(app, "callState").then((state) => state?.muted)).toBe(false);
    for (const name of ["toggleMute", "toggleCamera", "showHide"] as const) {
      expect(await call(app, "shortcutRegistered", name), name).toBe(true);
    }

    // A global shortcut mutes and unmutes the call.
    await call(app, "fireShortcut", "toggleMute");
    await expect(page.getByRole("button", { name: "Unmute" })).toBeVisible();
    await expect.poll(() => call(app, "callState").then((state) => state?.muted)).toBe(true);
    await call(app, "fireShortcut", "toggleCamera");
    await expect(page.getByRole("button", { name: "Start video" })).toBeVisible();
    await call(app, "fireShortcut", "toggleCamera");
    await expect(page.getByRole("button", { name: "Stop video" })).toBeVisible();

    // Sharing the screen opens the chosen source (the test picks the first one).
    await page.getByRole("button", { name: "Share screen" }).click();
    await expect(page.getByRole("button", { name: "Stop sharing" })).toBeVisible({ timeout: 30_000 });
    await page.getByRole("button", { name: "Stop sharing" }).click();
    await expect(page.getByRole("button", { name: "Share screen" })).toBeVisible();

    // Minimising brings up the floating controls, which drive the call.
    expect(await call(app, "miniVisible")).toBe(false);
    await call(app, "minimize");
    await expect.poll(() => app.windows().length, { timeout: 15_000 }).toBe(2);
    const mini = app.windows().find((window) => window.url().endsWith("mini.html"));
    if (!mini) {
      throw new Error("The call controls window did not open.");
    }
    await expect(mini.getByText("Desk's meeting")).toBeVisible();
    await expect.poll(() => call(app, "miniVisible")).toBe(true);

    await mini.getByRole("button", { name: "Unmute" }).click();
    await expect.poll(() => call(app, "callState").then((state) => state?.muted)).toBe(false);
    await expect(mini.getByRole("button", { name: "Mute" })).toBeVisible();

    // "Back to Lumio" restores the window and puts the controls away.
    await mini.getByRole("button", { name: "Back to Lumio" }).click();
    await expect.poll(() => call(app, "windowVisible")).toBe(true);
    await expect.poll(() => call(app, "miniVisible")).toBe(false);

    // Hidden in the tray, the controls come back and can leave the meeting.
    await call(app, "hide");
    await expect.poll(() => call(app, "miniVisible")).toBe(true);
    await mini.getByRole("button", { name: "Leave meeting" }).click();
    await expect.poll(() => call(app, "callState")).toBeNull();
    await expect.poll(() => call(app, "miniVisible")).toBe(false);
    await call(app, "show");
    await expect(page.getByRole("heading", { name: "You left the meeting" })).toBeVisible();
  });
});
