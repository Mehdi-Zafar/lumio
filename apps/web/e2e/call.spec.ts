import { expect, test } from "@playwright/test";
import { expectVideoFlowing, hostNewMeeting, joinAsGuest, joinFromPreJoin, tile } from "./helpers";

test.describe("phase 1: two-person call", () => {
  test.setTimeout(150_000);

  test("an account holder and a guest hold a stable call, mute, and leave", async ({ page, browser }) => {
    const code = await hostNewMeeting(page, "Sara Ahmed");

    // Pre-join: camera preview, device pickers and network check.
    await expect(page.getByRole("heading", { name: /Ready to join/ })).toBeVisible();
    await expect(page.locator("video")).toBeVisible();
    await expect(page.getByLabel("Microphone", { exact: true })).toBeVisible();
    await expect(page.getByLabel("Camera", { exact: true })).toBeVisible();
    await expect(page.getByRole("meter", { name: "Microphone level" })).toBeVisible();
    await joinFromPreJoin(page);
    await expect(tile(page, "You")).toBeVisible();

    // The guest sees who is already there before joining.
    const guest = await joinAsGuest(browser, code, "Hina Noor");
    await expect(tile(page, "Hina Noor")).toBeVisible();
    await expect(tile(guest, "Sara Ahmed")).toBeVisible();

    // Media flows both ways, and keeps flowing (stability window).
    await expectVideoFlowing(page, "Hina Noor");
    await expectVideoFlowing(guest, "Sara Ahmed");
    await page.waitForTimeout(15_000);
    await expectVideoFlowing(page, "Hina Noor");
    await expectVideoFlowing(guest, "Sara Ahmed");
    await expect(page.getByText(/Connection (good|poor)|Connected/)).toBeVisible();

    // Remote audio is attached for playback.
    await expect.poll(() => page.locator("audio").count()).toBeGreaterThan(0);

    // Muting shows on the other side.
    await guest.getByRole("button", { name: "Mute" }).click();
    await expect(tile(page, "Hina Noor")).toHaveAttribute("aria-label", /muted/);
    await guest.getByRole("button", { name: "Unmute" }).click();
    await expect(tile(page, "Hina Noor")).not.toHaveAttribute("aria-label", /muted/);

    // Stopping video falls back to the placeholder tile.
    await guest.getByRole("button", { name: "Stop video" }).click();
    await expect(tile(page, "Hina Noor").locator("video")).toHaveCount(0);
    await guest.getByRole("button", { name: "Start video" }).click();
    await expectVideoFlowing(page, "Hina Noor");

    // Leaving.
    await guest.getByRole("button", { name: "Leave" }).click();
    await expect(guest.getByRole("heading", { name: "You left the meeting" })).toBeVisible();
    await expect(tile(page, "Hina Noor")).toHaveCount(0);
    await guest.context().close();
  });

  test("joining the same meeting from a second tab disconnects the first", async ({ page }) => {
    const code = await hostNewMeeting(page, "Bilal Khan");
    await joinFromPreJoin(page);

    const second = await page.context().newPage();
    await second.goto(`/m/${code}`);
    await joinFromPreJoin(second);

    await expect(page.getByRole("heading", { name: "You joined from somewhere else" })).toBeVisible();
    await expect(tile(second, "You")).toBeVisible();
  });

  test("joining before the preview has started still publishes camera and mic", async ({ page, browser }) => {
    const code = await hostNewMeeting(page, "Daniyal Raza");
    await joinFromPreJoin(page);

    const context = await browser.newContext({ permissions: ["camera", "microphone"] });
    const guest = await context.newPage();
    await guest.goto(`/m/${code}`);
    await guest.getByLabel("Your name").fill("Quick Joiner");
    await guest.getByRole("button", { name: "Join meeting" }).click();

    await expect(tile(page, "Quick Joiner")).toBeVisible();
    await expectVideoFlowing(page, "Quick Joiner");
    await expect(tile(page, "Quick Joiner")).not.toHaveAttribute("aria-label", /muted/);
    await context.close();
  });

  test("an unknown meeting code shows a clear error", async ({ page }) => {
    await page.goto("/m/zzz-zzzz-zzz");
    await expect(page.getByText("We could not find a meeting with that code.", { exact: false })).toBeVisible();
  });
});
