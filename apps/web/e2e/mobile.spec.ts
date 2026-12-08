import { expect, test } from "@playwright/test";
import { expectVideoFlowing, hostNewMeeting, joinFromPreJoin, tile } from "./helpers";

test.describe("mobile web @mobile", () => {
  test.setTimeout(120_000);

  test("a phone user joins as a guest and sees a stacked, touch-sized call", async ({ page, browser, isMobile }) => {
    test.skip(!isMobile, "mobile project only");
    // Host on a desktop-sized context.
    const desktop = await browser.newContext({ permissions: ["camera", "microphone"], viewport: { width: 1280, height: 800 } });
    const hostPage = await desktop.newPage();
    const code = await hostNewMeeting(hostPage, "Sara Ahmed");
    await joinFromPreJoin(hostPage);

    await page.goto(`/m/${code}`);
    await page.getByLabel("Your name").fill("Phone Guest");
    await joinFromPreJoin(page);
    await expect(tile(page, "Sara Ahmed")).toBeVisible();
    await expectVideoFlowing(page, "Sara Ahmed");

    // Portrait phone: tiles stack vertically.
    const remote = await tile(page, "Sara Ahmed").boundingBox();
    const self = await tile(page, "You").boundingBox();
    expect(remote && self && self.y > remote.y + remote.height - 1).toBeTruthy();

    // Dock buttons keep accessible names and 44px touch targets.
    for (const name of ["Mute", "Stop video", "Leave"]) {
      const button = page.getByRole("button", { name });
      await expect(button).toBeVisible();
      const box = await button.boundingBox();
      expect(box?.height ?? 0).toBeGreaterThanOrEqual(44);
    }

    // The compact dock keeps the rest in More: raising a hand from there reaches the host.
    await page.getByRole("button", { name: "More" }).click();
    await page.getByRole("menuitem", { name: "Raise hand" }).click();
    await expect(tile(hostPage, "Phone Guest")).toHaveAttribute("aria-label", /hand raised, number 1/);
    await page.getByRole("button", { name: "More" }).click();
    await page.getByRole("menuitem", { name: "React 👍" }).click();
    await expect(tile(hostPage, "Phone Guest").getByText("👍")).toBeVisible();
    await desktop.close();
  });
});
