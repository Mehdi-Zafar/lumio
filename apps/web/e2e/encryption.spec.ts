import { createHash } from "node:crypto";
import { expect, test, type Page } from "@playwright/test";
import { aiEnabled, composer, expectVideoFlowing, joinFromPreJoin, messages, moreMenu, newMediaPage, openPeople, signUp, tile } from "./helpers";

/** End-to-end encrypted meetings: the key travels in the link, and video only plays for people who have it. */

async function joinByLink(page: Page, link: string, name: string): Promise<void> {
  await page.goto(link);
  await page.getByLabel("Your name").fill(name);
  await expect(page.getByText("The key came with your link.")).toBeVisible();
  await joinFromPreJoin(page);
}

test("an encrypted meeting carries video and a huddle, and turns away a wrong key", async ({ page, browser }) => {
  test.setTimeout(240_000);
  /** Everything the host's browser sends to the API, to check the key is never in it. */
  const sent: string[] = [];
  page.on("request", (request) => sent.push(`${request.url()} ${request.postData() ?? ""}`));

  await signUp(page, "Sara Ahmed");
  await page.getByRole("button", { name: "Encrypted meeting" }).click();
  await expect(page).toHaveURL(/\/m\/[a-z]{3}-[a-z]{4}-[a-z]{3}#key=[A-Za-z0-9_-]{43}$/);
  const link = page.url();
  const [address, key] = link.split("#key=") as [string, string];
  await expect(page.getByText("End-to-end encrypted")).toBeVisible();
  await joinFromPreJoin(page);
  await expect(page.getByRole("button", { name: "Encrypted. What this covers" })).toBeVisible();

  const guest = await newMediaPage(browser);
  await joinByLink(guest, link, "Hina Noor");
  await expectVideoFlowing(page, "Hina Noor");
  await expectVideoFlowing(guest, "Sara Ahmed");
  await expect(page.getByRole("alert").filter({ hasText: "cannot be decrypted" })).toHaveCount(0);

  // What needs the server to read the meeting is off, and says why.
  await page.getByRole("button", { name: "More", exact: true }).click();
  for (const item of ["Start recording", ...(aiEnabled ? ["Start transcription", "Turn on AI assistant"] : [])]) {
    const entry = page.getByRole("menuitem", { name: new RegExp(item) });
    await expect(entry).toHaveAttribute("data-disabled");
    await expect(entry).toContainText("Not available in encrypted meetings");
  }
  // With AI switched off on the server, those entries are not there at all.
  if (!aiEnabled) {
    await expect(page.getByRole("menuitem", { name: /transcription|AI assistant|Captions|Catch me up/ })).toHaveCount(0);
  }
  await page.screenshot({ path: "test-results/phase6-encrypted-menu.png" });
  await page.keyboard.press("Escape");

  // Chat is not encrypted, but still works.
  await moreMenu(guest, /^Chat/);
  await composer(guest).fill("Hello from the guest");
  await composer(guest).press("Enter");
  await moreMenu(page, /^Chat/);
  await expect(messages(page)).toContainText("Hello from the guest");

  // A huddle is a second room, encrypted with the same key.
  const people = await openPeople(page);
  await people.getByRole("button", { name: "Start a side huddle with Hina Noor" }).click();
  await guest.getByRole("dialog", { name: "Sara Ahmed invites you to a huddle" }).getByRole("button", { name: "Join huddle" }).click();
  await expect(page.getByRole("region", { name: "Side huddle" })).toContainText("Hina Noor");
  await page.waitForTimeout(3000);
  await expect(page.getByRole("alert").filter({ hasText: "cannot be decrypted" })).toHaveCount(0);
  await guest.getByRole("button", { name: "Leave huddle" }).click();

  // Someone with the address but no key, or the wrong one, is stopped before joining.
  const stranger = await newMediaPage(browser);
  await stranger.goto(address);
  await stranger.getByLabel("Your name").fill("No Key");
  await expect(stranger.getByText("Network check passed")).toBeVisible({ timeout: 20_000 });
  await stranger.getByRole("button", { name: "Join meeting" }).click();
  await expect(stranger.getByText("Paste the invite link or the key to join.")).toBeVisible();
  await stranger.getByLabel("Meeting key or full invite link").fill("A".repeat(43));
  await stranger.getByRole("button", { name: "Join meeting" }).click();
  await expect(stranger.getByText("That is not this meeting's key.")).toBeVisible();
  await expect(stranger.getByRole("navigation", { name: "Call controls" })).toHaveCount(0);
  // Pasting the whole link works.
  await stranger.getByLabel("Meeting key or full invite link").fill(link);
  await stranger.getByRole("button", { name: "Join meeting" }).click();
  await expect(stranger.getByRole("navigation", { name: "Call controls" })).toBeVisible();
  await expectVideoFlowing(stranger, "Sara Ahmed");

  expect(sent.some((request) => request.includes("/api/meetings"))).toBe(true);
  expect(sent.filter((request) => request.includes(key))).toEqual([]);
  await guest.context().close();
  await stranger.context().close();
});

test("video really is encrypted: a different key shows nothing but the warning", async ({ page, browser }) => {
  test.setTimeout(150_000);
  await signUp(page, "Sara Ahmed");
  await page.getByRole("button", { name: "Encrypted meeting" }).click();
  await expect(page).toHaveURL(/#key=/);
  const link = page.url();
  await joinFromPreJoin(page);

  // The check before joining is skipped by making the server accept the wrong key's value for this browser only.
  const wrong = "B".repeat(43);
  const intruder = await newMediaPage(browser);
  const address = link.split("#")[0]!;
  const code = address.split("/m/")[1]!;
  const check = createHash("sha256").update(`lumio-e2ee-check:v1:${wrong}`).digest("base64url");
  await intruder.route(`**/api/meetings/${code}`, async (route) => {
    const response = await route.fetch();
    const body = await response.json();
    body.settings.encryptionCheck = check;
    await route.fulfill({ response, json: body });
  });
  await intruder.goto(`${address}#key=${wrong}`);
  await intruder.getByLabel("Your name").fill("Intruder");
  await joinFromPreJoin(intruder);

  await expect(intruder.getByRole("alert").filter({ hasText: "cannot be decrypted" })).toBeVisible({ timeout: 30_000 });
  const video = tile(intruder, "Sara Ahmed").locator("video");
  const frames = () =>
    video.count().then((count) => (count ? video.evaluate((element: HTMLVideoElement) => element.getVideoPlaybackQuality().totalVideoFrames) : 0));
  const before = await frames();
  await intruder.waitForTimeout(3000);
  expect((await frames()) - before).toBeLessThan(5);
  await intruder.context().close();
});
