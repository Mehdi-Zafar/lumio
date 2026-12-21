import { expect, test, type Page } from "@playwright/test";
import { decodedFrames, hostNewMeeting, joinAsGuest, joinFromPreJoin, moreMenu } from "./helpers";

/** The average colour of the middle of a video, to tell the fake camera's pattern from a replaced background. */
async function colourOf(page: Page, selector: string): Promise<{ r: number; g: number; b: number }> {
  return page.locator(selector).first().evaluate((video: HTMLVideoElement) => {
    const canvas = document.createElement("canvas");
    canvas.width = 64;
    canvas.height = 36;
    const context = canvas.getContext("2d")!;
    context.drawImage(video, 0, 0, 64, 36);
    const { data } = context.getImageData(16, 9, 32, 18);
    let r = 0;
    let g = 0;
    let b = 0;
    for (let i = 0; i < data.length; i += 4) {
      r += data[i]!;
      g += data[i + 1]!;
      b += data[i + 2]!;
    }
    const count = data.length / 4;
    return { r: r / count, g: g / count, b: b / count };
  });
}

// Chromium's fake camera is mostly saturated green; no scene is.
const isFakeCamera = (colour: { r: number; g: number; b: number }) => colour.g > 120 && colour.g > colour.r * 1.6 && colour.g > colour.b * 1.6;

test.describe("background effects and captions placement", () => {
  test.setTimeout(150_000);

  test("a scene replaces the background before joining and in the call, fetching nothing from other sites", async ({ page, browser }) => {
    const code = await hostNewMeeting(page, "Bea Background");
    const elsewhere: string[] = [];
    page.on("request", (request) => {
      const url = new URL(request.url());
      if (url.protocol.startsWith("http") && !["localhost", "127.0.0.1"].includes(url.hostname)) {
        elsewhere.push(url.origin);
      }
    });
    await page.goto(`/m/${code}`);
    const preview = 'section[aria-label="Camera preview"] video';
    await expect.poll(async () => isFakeCamera(await colourOf(page, preview))).toBe(true);

    await page.getByRole("button", { name: "Background" }).click();
    await page.getByRole("radio", { name: "Dusk" }).click();
    await expect.poll(async () => isFakeCamera(await colourOf(page, preview)), { timeout: 45_000 }).toBe(false);
    await page.keyboard.press("Escape");

    await joinFromPreJoin(page);
    const guest = await joinAsGuest(browser, code, "Gil Guest");
    // Software segmentation in headless Chromium manages only a few frames a second.
    await expect.poll(() => decodedFrames(guest, "Bea Background"), { timeout: 30_000 }).toBeGreaterThan(3);
    const seen = `[data-testid="participant-tile"]:has-text("Bea Background") video`;
    await expect.poll(async () => isFakeCamera(await colourOf(guest, seen)), { timeout: 20_000 }).toBe(false);

    // Turned off from the in-call settings: the others see the camera again.
    await moreMenu(page, "Audio and video settings");
    await page.getByRole("radio", { name: "No effect" }).click();
    await page.getByRole("button", { name: "Done" }).click();
    await expect.poll(async () => isFakeCamera(await colourOf(guest, seen)), { timeout: 20_000 }).toBe(true);

    expect(elsewhere).toEqual([]);
    await guest.context().close();
  });
});
