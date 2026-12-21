import { fileURLToPath } from "node:url";
import { expect, test, type Page } from "@playwright/test";
import { aiEnabled, composer, hostNewMeeting, joinFromPreJoin, moreMenu, newAccount } from "./helpers";

/**
 * The assistant against the real speech-to-text service and language model. A small model on a CPU answers
 * slowly, hence the long waits, and its wording varies, so the checks are about what happens, not exact text.
 */

const SPEECH = fileURLToPath(new URL("./fixtures/speech.wav", import.meta.url));
const MODEL_WAIT = 8 * 60_000;

async function say(page: Page, text: string): Promise<void> {
  await composer(page).fill(text);
  await composer(page).press("Enter");
}

test("the assistant suggests, catches people up and summarizes, and keeps only what is confirmed", async ({
  page,
  browser,
  playwright,
  baseURL,
}) => {
  test.skip(!aiEnabled || process.env.STT_PROVIDER !== "openai-compatible", "speech-to-text is not configured");
  test.skip(process.env.LLM_PROVIDER !== "openai-compatible", "no language model is configured");
  test.setTimeout(35 * 60_000);

  const code = await hostNewMeeting(page, "Sara Ahmed");
  await joinFromPreJoin(page);

  // A guest whose microphone "says" the fixture, over and over.
  const speaking = await playwright.chromium.launch({
    args: [
      "--use-fake-ui-for-media-stream",
      "--use-fake-device-for-media-stream",
      `--use-file-for-fake-audio-capture=${SPEECH}`,
      "--autoplay-policy=no-user-gesture-required",
    ],
  });
  try {
    const guestContext = await speaking.newContext({ baseURL: baseURL ?? "", permissions: ["camera", "microphone"] });
    const guest = await guestContext.newPage();
    await guest.goto(`/m/${code}`);
    await guest.getByLabel("Your name").fill("Hina Noor");
    await guest.getByRole("button", { name: "Camera on" }).click();
    await joinFromPreJoin(guest);

    await moreMenu(page, /^Chat/);
    await say(page, "We have agreed: the launch moves to Friday the 12th.");
    await say(page, "Hina Noor will write the release notes by Wednesday.");

    // Everyone is told before anything is read.
    await moreMenu(page, "Turn on AI assistant");
    const told = guest.getByRole("dialog", { name: "This meeting is being transcribed" });
    await expect(told).toContainText("An AI assistant reads what is said and written");
    await told.getByRole("button", { name: "Got it" }).click();
    await expect(guest.getByRole("status").filter({ hasText: "AI assistant on" })).toBeVisible();
    await expect(page.getByRole("dialog")).toHaveCount(0);

    await moreMenu(page, "Start recording");
    await guest.getByRole("dialog").getByRole("button", { name: "Got it" }).click();
    await expect(page.getByRole("region", { name: "Captions" })).toContainText(/launch|budget|morning/i, { timeout: 90_000 });
    await page.waitForTimeout(8000);
    await page.locator("[data-testid=stage]").click({ position: { x: 5, y: 5 } });
    await page.keyboard.press("m");
    await expect(page.getByRole("status").filter({ hasText: "Moment saved" })).toBeVisible();
    await page.waitForTimeout(5000);
    await moreMenu(page, "Stop recording");

    // Proposals appear without anyone asking, and nothing is kept yet.
    await moreMenu(page, "Outcomes");
    const outcomes = page.getByRole("complementary", { name: "Outcomes" });
    const suggestion = outcomes.getByTestId("suggestion").first();
    await expect(suggestion).toBeVisible({ timeout: MODEL_WAIT });
    await expect(outcomes.getByTestId("outcome")).toHaveCount(0);
    await page.screenshot({ path: "test-results/phase6-suggestions.png" });

    await suggestion.getByRole("button", { name: "Edit" }).click();
    const form = outcomes.getByRole("form", { name: "Edit suggestion" });
    await form.getByRole("textbox", { name: /What/ }).fill("The launch is on Friday the 12th (checked)");
    await form.getByRole("button", { name: "Save and confirm" }).click();
    await expect(outcomes.getByTestId("outcome")).toContainText("(checked)");
    await moreMenu(guest, "Outcomes");
    await expect(guest.getByRole("complementary", { name: "Outcomes" }).getByTestId("outcome")).toContainText("(checked)");

    // Someone arriving late is offered a private summary of what they missed.
    const { page: late } = await newAccount(browser, "Omar Khan");
    await late.goto(`/m/${code}`);
    await expect(late.getByText("An AI assistant reads what is said and written.")).toBeVisible();
    await expect(late.getByText("Network check passed")).toBeVisible({ timeout: 20_000 });
    await late.getByRole("button", { name: "Join meeting" }).click();
    // The notice opens over the call as they arrive; the offer comes once it has been answered.
    await late.getByRole("dialog").getByRole("button", { name: "Got it" }).click();
    const offer = late.getByRole("status").filter({ hasText: "You joined after the start." });
    await offer.getByRole("button", { name: "Catch me up" }).click();
    const panel = late.getByRole("complementary", { name: "Catch me up" });
    await expect(panel.getByRole("radio", { name: "Before you joined" })).toHaveAttribute("aria-checked", "true");
    await panel.getByRole("button", { name: "Catch me up", exact: true }).click();
    const points = panel.getByRole("list", { name: "Catch-up" }).getByRole("listitem");
    await expect(points.first()).toBeVisible({ timeout: MODEL_WAIT });
    await expect(points.first()).toContainText(/^\d+:\d\d/);
    await late.screenshot({ path: "test-results/phase6-catch-up.png" });
    // Private: nobody else is shown it.
    await expect(page.getByRole("list", { name: "Catch-up" })).toHaveCount(0);
    await late.getByRole("button", { name: "Leave" }).click();

    await moreMenu(page, "End meeting for everyone");
    await page.getByRole("link", { name: "Open meeting page" }).click();
    await expect(page.getByTestId("recap-outcome")).toContainText("(checked)");
    const moment = page.getByTestId("recap-moment");
    await expect(moment).toBeVisible();
    // The moment leads into the recording and shows what was being said.
    await expect(moment.getByRole("button", { name: /^Play from/ })).toBeVisible({ timeout: 120_000 });
    // One clock for the whole page: lines from before the recording and from inside it stay in order.
    const stamps = (await page.getByTestId("transcript-line").allInnerTexts()).map((text) => {
      const [, minutes, seconds] = /(\d+):(\d\d)/.exec(text) ?? [];
      return Number(minutes) * 60 + Number(seconds);
    });
    expect(stamps.length).toBeGreaterThan(1);
    expect(stamps).toEqual([...stamps].sort((a, b) => a - b));

    await page.getByRole("button", { name: "Write summary" }).click();
    await expect(page.getByTestId("summary-overview")).toBeVisible({ timeout: MODEL_WAIT });
    await expect(page.getByTestId("summary-point").first()).toBeVisible();
    await moment.getByRole("button", { name: /^Play from/ }).click();
    await expect
      .poll(() => page.getByLabel("Meeting recording").evaluate((video: HTMLVideoElement) => video.currentTime))
      .toBeGreaterThan(0);
    await page.screenshot({ path: "test-results/phase6-recap.png", fullPage: true });
  } finally {
    await speaking.close();
  }
});
