import { expect, test, type Page } from "@playwright/test";
import { hostAction, hostNewMeeting, joinAsGuest, joinFromPreJoin, moreMenu, openPeople, tile } from "./helpers";

const stage = (page: Page) => page.getByTestId("stage");

/** Sum of alpha over the annotation canvas: above zero once something is drawn on it. */
async function inkOn(page: Page): Promise<number> {
  return page
    .getByTestId("screen-tile")
    .first()
    .getByTestId("annotation-canvas")
    .evaluate((canvas: HTMLCanvasElement) => {
      const context = canvas.getContext("2d");
      if (!context || canvas.width === 0) {
        return 0;
      }
      const data = context.getImageData(0, 0, canvas.width, canvas.height).data;
      let sum = 0;
      for (let index = 3; index < data.length; index += 4) {
        sum += data[index] ?? 0;
      }
      return sum;
    });
}

test.describe("phase 2: stage and collaboration", () => {
  test.setTimeout(180_000);

  test("layouts, pinning, screen share and annotations", async ({ page, browser }) => {
    const code = await hostNewMeeting(page, "Sara Ahmed");
    await joinFromPreJoin(page);
    const hina = await joinAsGuest(browser, code, "Hina Noor");
    await expect(tile(page, "Hina Noor")).toBeVisible();

    // Auto picks a grid for two people; every layout can be chosen from More.
    await expect(stage(page)).toHaveAttribute("data-layout", "grid");
    for (const [label, layout] of [
      ["Speaker", "speaker"],
      ["Sidebar", "sidebar"],
      ["Spotlight", "spotlight"],
      ["Grid", "grid"],
    ] as const) {
      await moreMenu(page, label);
      await expect(stage(page)).toHaveAttribute("data-layout", layout);
    }

    // Pinning myself in the speaker layout puts me on the main stage.
    await moreMenu(page, "Speaker");
    await tile(page, "You").first().hover();
    await page.getByRole("button", { name: "Pin You" }).click();
    const widthOf = async (name: string) => (await tile(page, name).boundingBox())?.width ?? 0;
    await expect.poll(async () => (await widthOf("You")) > 2 * (await widthOf("Hina Noor"))).toBe(true);
    await page.getByRole("button", { name: "Unpin You" }).click();
    await moreMenu(page, "Auto");

    // Hina presents: everyone sees the screen on the main stage.
    await hina.getByRole("button", { name: "Share screen" }).click();
    const screen = page.getByTestId("screen-tile");
    await expect(screen).toHaveAttribute("aria-label", "Hina Noor is presenting");
    await expect(stage(page)).toHaveAttribute("data-layout", "speaker");
    await expect.poll(() => screen.locator("video").evaluate((video: HTMLVideoElement) => video.videoWidth), { timeout: 15_000 }).toBeGreaterThan(0);

    // Sara draws on Hina's screen; the stroke appears for Hina too.
    await screen.hover();
    await screen.getByRole("button", { name: "Annotate" }).click();
    const box = await screen.boundingBox();
    if (!box) {
      throw new Error("screen tile has no size");
    }
    await page.mouse.move(box.x + box.width * 0.3, box.y + box.height * 0.4);
    await page.mouse.down();
    for (let step = 1; step <= 10; step += 1) {
      await page.mouse.move(box.x + box.width * (0.3 + step * 0.03), box.y + box.height * (0.4 + step * 0.02));
    }
    await page.mouse.up();
    await expect.poll(() => inkOn(page)).toBeGreaterThan(0);
    await expect.poll(() => inkOn(hina), { timeout: 5000 }).toBeGreaterThan(0);

    await hina.getByRole("button", { name: "Stop sharing" }).click();
    await expect(page.getByTestId("screen-tile")).toHaveCount(0);
    await expect(stage(page)).toHaveAttribute("data-layout", "grid");
    await hina.context().close();
  });

  test("reactions, the raised-hand queue and pagination with four people", async ({ page, browser }) => {
    await page.setViewportSize({ width: 900, height: 440 });
    const code = await hostNewMeeting(page, "Sara Ahmed");
    await joinFromPreJoin(page);
    const hina = await joinAsGuest(browser, code, "Hina Noor");
    const omar = await joinAsGuest(browser, code, "Omar Farooq");
    const zara = await joinAsGuest(browser, code, "Zara Iqbal");
    await expect(page.getByTestId("participant-tile")).toHaveCount(4);

    // A reaction floats over the sender's tile for everyone.
    await hina.getByRole("button", { name: "React" }).click();
    await hina.getByRole("button", { name: "React 🎉" }).click();
    await expect(tile(page, "Hina Noor").getByText("🎉")).toBeVisible();
    await expect(tile(omar, "Hina Noor").getByText("🎉")).toBeVisible();

    // Hands go up in order and form a queue.
    await hina.getByRole("button", { name: "Raise hand" }).click();
    await expect(tile(page, "Hina Noor")).toHaveAttribute("aria-label", /number 1 in the queue/);
    await omar.getByRole("button", { name: "Raise hand" }).click();
    await expect(tile(page, "Omar Farooq")).toHaveAttribute("aria-label", /number 2 in the queue/);
    const panel = await openPeople(page);
    await expect(panel.getByRole("listitem").filter({ hasText: "Hina Noor" }).first()).toContainText("1");
    await panel.getByRole("button", { name: "Lower Hina Noor's hand" }).click();
    await expect(tile(page, "Omar Farooq")).toHaveAttribute("aria-label", /number 1 in the queue/);
    await expect(hina.getByRole("button", { name: "Raise hand" })).toBeVisible();
    await omar.getByRole("button", { name: "Lower hand" }).click();
    await expect(tile(page, "Omar Farooq")).not.toHaveAttribute("aria-label", /hand raised/);
    await hostAction(page, "Zara Iqbal", "Mute microphone");
    await page.getByRole("button", { name: "Close people panel" }).click();

    // On a short window the grid pages instead of shrinking tiles below a readable size.
    await moreMenu(page, "Grid");
    const pager = page.getByRole("navigation", { name: "Participant pages" });
    await expect(pager).toContainText(/Page 1 of [2-4]/);
    const firstPage = await page.getByTestId("participant-tile").count();
    expect(firstPage).toBeLessThan(4);
    await pager.getByRole("button", { name: "Next page" }).click();
    await expect(pager).toContainText(/Page 2 of/);

    for (const other of [hina, omar, zara]) {
      await other.context().close();
    }
  });

  test("push to talk and reconnecting after a network drop", async ({ page, browser }) => {
    const code = await hostNewMeeting(page, "Sara Ahmed");
    await joinFromPreJoin(page);
    const hina = await joinAsGuest(browser, code, "Hina Noor");
    await expect(tile(page, "Hina Noor")).toBeVisible();

    // Push to talk: muted, hold Space to speak, release to mute again.
    await moreMenu(hina, /Push to talk/);
    await hina.getByRole("button", { name: "Mute" }).click();
    await expect(tile(page, "Hina Noor")).toHaveAttribute("aria-label", /muted/);
    await hina.getByTestId("stage").click({ position: { x: 5, y: 5 } });
    await hina.keyboard.down("Space");
    await expect(tile(page, "Hina Noor")).not.toHaveAttribute("aria-label", /muted/);
    await hina.keyboard.up("Space");
    await expect(tile(page, "Hina Noor")).toHaveAttribute("aria-label", /muted/);

    // Keyboard shortcut for the microphone.
    await hina.keyboard.press("Control+d");
    await expect(tile(page, "Hina Noor")).not.toHaveAttribute("aria-label", /muted/);

    // A short network drop: Hina sees the banner, then is back without rejoining.
    await hina.context().setOffline(true);
    await expect(hina.getByText("Connection lost. Reconnecting…").first()).toBeVisible({ timeout: 30_000 });
    await hina.context().setOffline(false);
    await expect(hina.getByRole("status").getByText("Back in the meeting")).toBeVisible({ timeout: 30_000 });
    await expect(tile(page, "Hina Noor")).toBeVisible();
    await expect(tile(hina, "Sara Ahmed")).toBeVisible();
    await hina.context().close();
  });
});
