import { expect, type Browser, type Page } from "@playwright/test";

export function uniqueEmail(prefix: string): string {
  return `${prefix}.${Date.now()}.${Math.random().toString(36).slice(2, 7)}@example.com`;
}

export async function signUp(page: Page, name: string): Promise<void> {
  await page.goto("/sign-up");
  await page.getByLabel("Name").fill(name);
  await page.getByLabel("Email").fill(uniqueEmail(name.split(" ")[0]?.toLowerCase() ?? "user"));
  await page.getByLabel("Password").fill("correct-horse-battery");
  await page.getByRole("button", { name: "Create account" }).click();
  await expect(page.getByRole("button", { name: "New meeting" })).toBeVisible();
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
