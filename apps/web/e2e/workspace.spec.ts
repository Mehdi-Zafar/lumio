import { expect, test, type Page } from "@playwright/test";
import { hostNewMeeting, joinAsGuest, joinFromPreJoin, moreMenu, newAccount, openPeople, signUp, tile } from "./helpers";

/** Moments, outcomes, the command palette, panels, customization and the connection doctor. */

const dock = (page: Page) => page.getByRole("navigation", { name: "Call controls" });

async function runCommand(page: Page, text: string): Promise<void> {
  await page.keyboard.press("Control+k");
  const search = page.getByRole("combobox", { name: "Search commands" });
  await search.fill(text);
  await expect(page.getByRole("option").first()).toBeVisible();
  await search.press("Enter");
  await expect(search).toHaveCount(0);
}

test("moments, decisions and tasks are shared with the meeting and kept on its page", async ({ page, browser }) => {
  test.setTimeout(150_000);
  const code = await hostNewMeeting(page, "Sara Ahmed");
  await joinFromPreJoin(page);
  const { page: member } = await newAccount(browser, "Omar Khan");
  await member.goto(`/m/${code}`);
  await joinFromPreJoin(member);

  // M bookmarks the last half minute, and everyone sees it.
  await page.waitForTimeout(2000);
  await page.locator("body").press("m");
  await expect(page.getByRole("status").filter({ hasText: "Moment saved" })).toBeVisible();
  await moreMenu(member, "Outcomes");
  const theirs = member.getByRole("complementary", { name: "Outcomes" });
  await expect(theirs.getByTestId("moment")).toContainText("Saved by Sara Ahmed");
  // Someone else's moment is not yours to remove.
  await expect(theirs.getByRole("button", { name: /Remove moment/ })).toHaveCount(0);

  // Typing "m" in a text box is just typing.
  await theirs.getByRole("button", { name: "Add decision or task" }).click();
  const form = theirs.getByRole("form", { name: "Add a decision or task" });
  await form.getByRole("textbox", { name: /what/i }).pressSequentially("Ship the mobile build on Monday");
  await expect(theirs.getByTestId("moment")).toHaveCount(1);
  await form.getByRole("button", { name: "Add" }).click();
  await expect(theirs.getByTestId("outcome")).toContainText("Ship the mobile build on Monday");

  await moreMenu(page, "Outcomes");
  const mine = page.getByRole("complementary", { name: "Outcomes" });
  await expect(mine.getByTestId("outcome")).toContainText("Ship the mobile build on Monday");
  // The host can correct it.
  await mine.getByRole("button", { name: "Edit Ship the mobile build on Monday" }).click();
  const edit = mine.getByRole("form", { name: "Edit item" });
  await edit.getByRole("textbox", { name: /what/i }).fill("Ship the mobile build on Tuesday");
  await edit.getByRole("button", { name: "Save" }).click();
  await expect(theirs.getByTestId("outcome")).toContainText("on Tuesday");
  await page.screenshot({ path: "test-results/phase6-outcomes.png" });

  await moreMenu(page, "End meeting for everyone");
  await page.getByRole("link", { name: "Open meeting page" }).click();
  await expect(page.getByTestId("recap-outcome")).toContainText("Ship the mobile build on Tuesday");
  await expect(page.getByTestId("recap-moment")).toContainText("Saved by you");
  await page.getByLabel("Search this meeting").fill("nothing matches this");
  await expect(page.getByTestId("recap-outcome")).toHaveCount(0);
  await member.context().close();
});

test("the command palette drives the call, and the panel resizes and floats", async ({ page, browser }) => {
  test.setTimeout(150_000);
  const code = await hostNewMeeting(page, "Sara Ahmed");
  await joinFromPreJoin(page);
  const guest = await joinAsGuest(browser, code, "Hina Noor");
  await expect(tile(page, "Hina Noor")).toBeVisible();

  await runCommand(page, "grid layout");
  await expect(page.getByTestId("stage")).toHaveAttribute("data-layout", "grid");
  await runCommand(page, "mute micro");
  await expect(dock(page).getByRole("button", { name: "Unmute" })).toBeVisible();
  await runCommand(page, "open notes");
  const notes = page.getByRole("complementary", { name: "Notes" });
  await expect(notes).toBeVisible();

  const separator = page.getByRole("separator", { name: "Resize panel" });
  await expect(separator).toHaveAttribute("aria-valuenow", "340");
  await separator.focus();
  await page.keyboard.press("ArrowLeft");
  await page.keyboard.press("ArrowLeft");
  await expect(separator).toHaveAttribute("aria-valuenow", "372");
  expect((await notes.boundingBox())?.width).toBeCloseTo(372, 0);

  // Popped out, the notes stay while another panel is used at the side.
  await notes.getByRole("button", { name: "Pop out notes panel" }).click();
  const floating = page.getByTestId("floating-panel");
  await expect(floating).toContainText("Notes");
  await openPeople(page);
  await expect(floating).toBeVisible();
  await expect(page.getByRole("complementary", { name: "People" }).getByTestId("talk-time")).toContainText("You have spoken");

  const before = await floating.boundingBox();
  await floating.getByRole("button", { name: "Move Notes window. Use the arrow keys." }).focus();
  await page.keyboard.press("ArrowRight");
  await page.keyboard.press("ArrowDown");
  const after = await floating.boundingBox();
  expect(after!.x - before!.x).toBeCloseTo(16, 0);
  expect(after!.y - before!.y).toBeCloseTo(16, 0);
  await page.screenshot({ path: "test-results/phase6-floating.png" });
  await floating.getByRole("button", { name: "Dock panel" }).click();
  await expect(floating).toHaveCount(0);
  await expect(notes).toBeVisible();

  await runCommand(page, "arrange focus");
  await expect(notes).toHaveCount(0);
  await expect(page.getByTestId("stage")).toHaveAttribute("data-layout", "speaker");
  await guest.context().close();
});

test("appearance and dock are customizable and follow the account", async ({ page, browser }) => {
  test.setTimeout(150_000);
  const email = await signUp(page, "Sara Ahmed");
  await page.getByRole("button", { name: "Customize" }).click();
  const dialog = page.getByRole("dialog", { name: "Customize Lumio" });
  await dialog.getByRole("button", { name: "Teal" }).click();
  await dialog.getByRole("radiogroup", { name: "Corners" }).getByText("Sharp").click();
  await dialog.getByRole("radiogroup", { name: "Background" }).getByText("Dusk").click();
  await dialog.getByRole("radiogroup", { name: "Dock position" }).getByText("Left").click();
  await dialog.getByRole("button", { name: "Move Camera earlier" }).click();
  await dialog.getByRole("radiogroup", { name: "Theme" }).getByRole("radio", { name: "Dark" }).click();
  await page.screenshot({ path: "test-results/phase6-customize.png" });
  await dialog.getByRole("button", { name: "Done" }).click();

  const html = page.locator("html");
  await expect(html).toHaveAttribute("data-accent", "custom");
  await expect(html).toHaveAttribute("data-ambience", "dusk");
  await expect
    .poll(async () => (await (await page.request.get("/api/me/preferences")).json()).preferences?.appearance?.dock)
    .toBe("left");

  // Kept across a reload, applied before the app loads.
  await page.reload();
  await expect(html).toHaveAttribute("data-accent", "custom");
  await expect(html).toHaveAttribute("data-theme", "dark");

  // And on another device, after signing in.
  const context = await browser.newContext({ permissions: ["camera", "microphone"] });
  const other = await context.newPage();
  await other.goto("/sign-in");
  await other.getByLabel("Email").fill(email);
  await other.getByLabel("Password").fill("correct-horse-battery");
  await other.getByRole("button", { name: "Sign in", exact: true }).click();
  await expect(other.locator("html")).toHaveAttribute("data-dock", "left");
  await expect(other.locator("html")).toHaveAttribute("data-accent", "custom");

  await other.getByRole("button", { name: "New meeting" }).click();
  await joinFromPreJoin(other);
  await expect(dock(other)).toHaveAttribute("data-position", "left");
  await expect(dock(other).getByRole("button").first()).toHaveAccessibleName(/video/);
  const bar = await dock(other).boundingBox();
  expect(bar!.height).toBeGreaterThan(bar!.width);
  await other.screenshot({ path: "test-results/phase6-dock-left.png" });

  for (const position of ["Top", "Right"]) {
    await moreMenu(other, "Customize");
    const custom = other.getByRole("dialog", { name: "Customize Lumio" });
    await custom.getByRole("radiogroup", { name: "Dock position" }).getByText(position).click();
    await custom.getByRole("button", { name: "Done" }).click();
    await expect(dock(other)).toHaveAttribute("data-position", position.toLowerCase());
    await other.screenshot({ path: `test-results/phase6-dock-${position.toLowerCase()}.png` });
  }
  await context.close();
});

test("the connection doctor explains a bad connection and fixes it in one click", async ({ page, browser }) => {
  test.setTimeout(240_000);
  // Real packet loss cannot be made on a test machine, so the browser's own statistics are made to report it.
  await page.addInitScript(() => {
    const original = RTCRtpSender.prototype.getStats;
    RTCRtpSender.prototype.getStats = async function () {
      const report = await original.call(this);
      if (!(window as { lossy?: boolean }).lossy) {
        return report;
      }
      const entries = new Map(report as unknown as Map<string, unknown>);
      entries.set("test-loss", { type: "remote-inbound-rtp", fractionLost: 0.3, roundTripTime: 0.05 });
      return entries as unknown as RTCStatsReport;
    };
  });
  const code = await hostNewMeeting(page, "Sara Ahmed");
  await joinFromPreJoin(page);
  const guest = await joinAsGuest(browser, code, "Hina Noor");

  await page.getByRole("button", { name: /^Connection/ }).click();
  const doctor = page.getByRole("dialog", { name: "Connection doctor" });
  await expect(doctor).toContainText("Your connection looks healthy.");
  await doctor.getByRole("button", { name: "Done" }).click();

  await page.evaluate(() => ((window as { lossy?: boolean }).lossy = true));
  const notice = page.getByRole("status").filter({ hasText: "Your upload is struggling" });
  await expect(notice).toBeVisible({ timeout: 30_000 });
  await notice.getByRole("button", { name: "See fixes" }).click();
  await expect(doctor).toContainText("Others may hear you break up");

  await doctor.getByRole("button", { name: "Send smaller video" }).click();
  const changes = doctor.getByRole("region", { name: "Changes in force" });
  await expect(changes.getByRole("button", { name: "Send full video again" })).toBeVisible();
  // The camera really is smaller now.
  await expect.poll(() => tile(page, "You").locator("video").evaluate((video: HTMLVideoElement) => video.videoHeight)).toBe(360);
  await page.screenshot({ path: "test-results/phase6-doctor.png" });
  await doctor.getByRole("button", { name: "Turn my camera off" }).click();
  await expect(tile(guest, "Sara Ahmed").locator("video")).toHaveCount(0);

  await changes.getByRole("button", { name: "Turn my camera on" }).click();
  await changes.getByRole("button", { name: "Send full video again" }).click();
  await expect(changes).toHaveCount(0);
  await expect.poll(() => tile(page, "You").locator("video").evaluate((video: HTMLVideoElement) => video.videoHeight)).toBe(720);
  await guest.context().close();
});

test("on a phone the dock stays at the bottom and commands are in the menu @mobile", async ({ page, isMobile }) => {
  test.skip(!isMobile, "mobile project only");
  test.setTimeout(120_000);
  await page.addInitScript(() => localStorage.setItem("lumio.preferences", JSON.stringify({ appearance: { dock: "left" } })));
  await hostNewMeeting(page, "Sara Ahmed");
  await joinFromPreJoin(page);
  await expect(dock(page)).toHaveAttribute("data-position", "bottom");
  await moreMenu(page, "All commands");
  const search = page.getByRole("combobox", { name: "Search commands" });
  await search.fill("save moment");
  await page.getByRole("option", { name: /Save moment/ }).click();
  await expect(page.getByRole("status").filter({ hasText: "Moment saved" })).toBeVisible();
  await moreMenu(page, "Outcomes");
  await expect(page.getByRole("complementary", { name: "Outcomes" }).getByTestId("moment")).toBeVisible();
  await page.screenshot({ path: "test-results/phase6-mobile-outcomes.png" });
});
