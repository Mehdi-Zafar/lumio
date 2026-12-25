import { expect, type Browser, type Page } from "@playwright/test";

export function uniqueEmail(prefix: string): string {
  return `${prefix}.${Date.now()}.${Math.random().toString(36).slice(2, 7)}@example.com`;
}

export async function signUp(page: Page, name: string): Promise<string> {
  const email = uniqueEmail(name.split(" ")[0]?.toLowerCase() ?? "user");
  await page.goto("/sign-up");
  await page.getByLabel("Name").fill(name);
  await page.getByLabel("Email").fill(email);
  await page.getByLabel("Password").fill("correct-horse-battery");
  await page.getByRole("button", { name: "Create account" }).click();
  await expect(page.getByRole("button", { name: "New meeting" })).toBeVisible();
  return email;
}

/** Signs up a host and creates a meeting. Returns the meeting code. */
export async function hostNewMeeting(page: Page, name: string): Promise<string> {
  await signUp(page, name);
  await page.getByRole("button", { name: "New meeting" }).click();
  await expect(page).toHaveURL(/\/m\/[a-z]{3}-[a-z]{4}-[a-z]{3}$/);
  const code = page.url().split("/m/")[1] ?? "";
  return code;
}

export async function joinFromPreJoin(page: Page): Promise<void> {
  await expect(page.getByText("Network check passed")).toBeVisible({ timeout: 20_000 });
  await page.getByRole("button", { name: "Join meeting" }).click();
  await expect(page.getByRole("navigation", { name: "Call controls" })).toBeVisible();
}

export async function joinAsGuest(browser: Browser, code: string, name: string): Promise<Page> {
  const context = await browser.newContext({ permissions: ["camera", "microphone"] });
  const page = await context.newPage();
  await page.goto(`/m/${code}`);
  await page.getByLabel("Your name").fill(name);
  await joinFromPreJoin(page);
  return page;
}

export function tile(page: Page, name: string) {
  return page.getByTestId("participant-tile").filter({ hasText: name });
}

/** Total decoded frames of the video inside a tile; increases while video is actually flowing. */
export async function decodedFrames(page: Page, name: string): Promise<number> {
  return tile(page, name)
    .locator("video")
    .evaluate((video: HTMLVideoElement) => video.getVideoPlaybackQuality().totalVideoFrames);
}

export async function expectVideoFlowing(page: Page, name: string): Promise<void> {
  const before = await decodedFrames(page, name);
  await expect.poll(() => decodedFrames(page, name), { timeout: 10_000 }).toBeGreaterThan(before + 10);
}

export async function newMediaPage(browser: Browser): Promise<Page> {
  const context = await browser.newContext({ permissions: ["camera", "microphone"] });
  return context.newPage();
}

/** Signs up a second account in a fresh browser context and joins the meeting. */
export async function joinAsMember(browser: Browser, code: string, name: string): Promise<Page> {
  const page = await newMediaPage(browser);
  await signUp(page, name);
  await page.goto(`/m/${code}`);
  await joinFromPreJoin(page);
  return page;
}

/** Opens the dock's More menu and picks an item. */
export async function moreMenu(page: Page, item: string | RegExp): Promise<void> {
  await page.getByRole("button", { name: "More", exact: true }).click();
  await page.getByRole("menuitem", { name: item }).or(page.getByRole("menuitemradio", { name: item })).or(page.getByRole("menuitemcheckbox", { name: item })).first().click();
}

export async function openPeople(page: Page) {
  const panel = page.getByRole("complementary", { name: "People" });
  if (!(await panel.isVisible())) {
    await moreMenu(page, "People");
  }
  await expect(panel).toBeVisible();
  return panel;
}

/** Runs a host action from the People panel's per-person menu. */
export async function hostAction(page: Page, person: string, action: string | RegExp): Promise<void> {
  const panel = await openPeople(page);
  await panel.getByRole("button", { name: `Actions for ${person}` }).click();
  await page.getByRole("menuitem", { name: action }).click();
}

/** Opens the host's meeting settings dialog. */
export async function meetingSettings(page: Page) {
  await moreMenu(page, "Meeting settings");
  const dialog = page.getByRole("dialog", { name: "Meeting settings" });
  await expect(dialog).toBeVisible();
  return dialog;
}

export async function setSwitch(page: Page, label: string, on: boolean): Promise<void> {
  const dialog = page.getByRole("dialog", { name: "Meeting settings" });
  const control = dialog.getByRole("switch", { name: label });
  if ((await control.getAttribute("aria-checked")) !== String(on)) {
    await control.click();
  }
  await expect(control).toHaveAttribute("aria-checked", String(on));
}

/** Signs up in a fresh browser context (with fake media) and returns the page and the account's email. */
export async function newAccount(browser: Browser, name: string): Promise<{ page: Page; email: string }> {
  const page = await newMediaPage(browser);
  const email = await signUp(page, name);
  return { page, email };
}

/** Adds a contact by email and opens a DM with them from the Contacts page. */
export async function openDmWith(page: Page, email: string, name: string): Promise<void> {
  await page.goto("/chat/contacts");
  await page.getByLabel("Add a contact by email").fill(email);
  await page.getByRole("button", { name: "Add contact" }).click();
  await page.getByRole("button", { name: `Message ${name}` }).click();
  await expect(page.getByRole("heading", { level: 1, name })).toBeVisible();
}

export function composer(page: Page, label: string | RegExp = /^Message /) {
  return page.getByRole("combobox", { name: label });
}

export function messages(page: Page) {
  return page.getByRole("log", { name: "Messages" });
}

/** The servers' master switch for captions, transcripts and the assistant (playwright.config.ts loads .env). */
export const aiEnabled = process.env.AI_ENABLED === "true" || process.env.AI_ENABLED === "1";

/** True for the server under test, including the rtc. and files. names of an installed one; false for any other site. */
export function isOwnHost(hostname: string): boolean {
  const own = process.env.E2E_BASE_URL ? new URL(process.env.E2E_BASE_URL).hostname : "localhost";
  return ["localhost", "127.0.0.1", own, `rtc.${own}`, `files.${own}`].includes(hostname);
}
