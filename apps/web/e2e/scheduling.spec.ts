import { readFile } from "node:fs/promises";
import { expect, test } from "@playwright/test";
import { joinFromPreJoin, newAccount, signUp } from "./helpers";

/** A date input value a few days from now, in the browser's own time zone. */
function inDays(days: number): string {
  const date = new Date(Date.now() + days * 86_400_000);
  const pad = (value: number) => String(value).padStart(2, "0");
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;
}

test("a host schedules a repeating meeting, exports it, changes it and cancels it", async ({ page, browser }) => {
  await signUp(page, "Sara Ahmed");
  await page.getByRole("button", { name: "Schedule" }).click();
  const dialog = page.getByRole("dialog", { name: "Schedule a meeting" });
  await dialog.getByLabel("Title").fill("Design review");
  await dialog.getByLabel("Date").fill(inDays(3));
  await dialog.getByLabel("Start time").fill("10:30");
  await dialog.getByLabel("Repeats").selectOption("weekly");
  await dialog.getByRole("button", { name: "Schedule" }).click();

  const upcoming = page.getByTestId("upcoming-meeting").filter({ hasText: "Design review" });
  await expect(upcoming).toContainText("10:30");
  await expect(upcoming).toContainText("Weekly on");

  const download = page.waitForEvent("download");
  await upcoming.getByRole("link", { name: "Add Design review to your calendar" }).click();
  const file = await readFile(await (await download).path(), "utf8");
  expect(file).toContain("SUMMARY:Design review");
  expect(file).toContain("RRULE:FREQ=WEEKLY");
  expect(file).toMatch(/DTSTART;TZID=[^:]+:\d{8}T103000/);

  await upcoming.getByRole("button", { name: "Change Design review" }).click();
  const change = page.getByRole("dialog", { name: "Change meeting" });
  await change.getByLabel("Start time").fill("14:00");
  await change.getByRole("button", { name: "Save changes" }).click();
  await expect(upcoming).toContainText("2:00");
  await page.screenshot({ path: "test-results/home-scheduled.png", fullPage: true });

  // Someone with the link sees when it is before joining.
  await upcoming.getByRole("link", { name: "Start Design review" }).click();
  await expect(page.getByText(/Scheduled for/)).toBeVisible();
  const address = new URL(page.url()).pathname;
  await page.goto("/");

  await upcoming.getByRole("button", { name: "Cancel Design review" }).click();
  await page.getByRole("dialog").getByRole("button", { name: "Cancel meeting" }).click();
  await expect(upcoming).toHaveCount(0);

  const { page: other } = await newAccount(browser, "Omar Khan");
  await other.goto(address);
  await expect(other.getByRole("heading", { name: "This meeting was cancelled" })).toBeVisible();
});

test("the personal room keeps one link and starts afresh each time", async ({ page }) => {
  await signUp(page, "Sara Ahmed");
  const code = (await page.getByTestId("room-code").innerText()).trim();
  await page.getByRole("link", { name: "Open your personal room" }).click();
  await expect(page).toHaveURL(new RegExp(`/m/${code}$`));
  await joinFromPreJoin(page);
  await expect(page.getByRole("heading", { name: "Sara's room" })).toBeVisible();
  await page.getByRole("button", { name: "Leave" }).click();

  await page.goto("/");
  await expect(page.getByTestId("room-code")).toHaveText(code);
});
