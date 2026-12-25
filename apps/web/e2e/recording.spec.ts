import { fileURLToPath } from "node:url";
import type { Recap } from "@lumio/shared";
import { expect, test, type Page } from "@playwright/test";
import { aiEnabled, composer, hostNewMeeting, joinFromPreJoin, messages, moreMenu, newAccount } from "./helpers";

/** "Today we will review the product launch plan. … The marketing budget was approved on Tuesday." */
const SPEECH = fileURLToPath(new URL("./fixtures/speech.wav", import.meta.url));
const SPOKEN = /product launch|marketing budget|good morning/i;

const playback = (page: Page) =>
  page.getByLabel("Meeting recording").evaluate((video: HTMLVideoElement) => ({
    time: video.currentTime,
    duration: video.duration,
    width: video.videoWidth,
    paused: video.paused,
  }));

// Needs LiveKit, Egress and object storage, but no AI.
test("a recording plays back on the meeting page", async ({ page }) => {
  test.setTimeout(240_000);
  await hostNewMeeting(page, "Sara Ahmed");
  await joinFromPreJoin(page);
  await moreMenu(page, "Start recording");
  await expect(page.getByRole("status").filter({ hasText: "Recording" })).toBeVisible({ timeout: 60_000 });
  // The notice comes before the picture: the recorder needs up to 20 s to start, and stopping earlier saves nothing.
  await page.waitForTimeout(35_000);
  await moreMenu(page, "Stop recording");
  await expect(page.getByRole("status").filter({ hasText: "Recording" })).toHaveCount(0);
  await moreMenu(page, "End meeting for everyone");
  await page.getByRole("link", { name: "Open meeting page" }).click();
  const video = page.getByLabel("Meeting recording");
  await expect(video).toBeVisible({ timeout: 120_000 });
  await expect.poll(async () => (await playback(page)).width, { timeout: 30_000 }).toBeGreaterThan(0);
  await video.evaluate((element: HTMLVideoElement) => element.play());
  await expect.poll(async () => (await playback(page)).time, { timeout: 15_000 }).toBeGreaterThan(1);
});

// Needs the whole stack: LiveKit, Egress, object storage, speech-to-text and the agent (see PROGRESS.md).
test("a recorded and transcribed meeting plays back with its transcript", async ({ page, browser, playwright, baseURL }) => {
  test.skip(!aiEnabled || process.env.STT_PROVIDER !== "openai-compatible", "speech-to-text is not configured");
  test.setTimeout(300_000);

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
    // Only the microphone matters here; one video stream fewer leaves CPU for the recorder.
    await guest.getByRole("button", { name: "Camera on" }).click();
    await joinFromPreJoin(guest);

    await moreMenu(page, "Start transcription");
    const transcribed = guest.getByRole("dialog", { name: "This meeting is being transcribed" });
    await expect(transcribed).toBeVisible();
    await transcribed.getByRole("button", { name: "Got it" }).click();

    await moreMenu(page, "Start recording");
    const both = guest.getByRole("dialog", { name: "This meeting is being recorded and transcribed" });
    await expect(both).toBeVisible();
    await both.getByRole("button", { name: "Got it" }).click();
    await expect(guest.getByRole("status").filter({ hasText: "Recording" })).toBeVisible();
    // The person who started it is not asked to agree to it.
    await expect(page.getByRole("dialog")).toHaveCount(0);

    // Someone joining late is told before and after they join.
    const { page: late } = await newAccount(browser, "Omar Khan");
    await late.goto(`/m/${code}`);
    await expect(late.getByText("This meeting is being recorded and transcribed. If you join, you will be included.")).toBeVisible();
    await expect(late.getByText("Network check passed")).toBeVisible({ timeout: 20_000 });
    await late.getByRole("button", { name: "Join meeting" }).click();
    const notice = late.getByRole("dialog", { name: "This meeting is being recorded and transcribed" });
    await expect(notice).toBeVisible();
    await notice.getByRole("button", { name: "Got it" }).click();

    // The agent is not a participant anyone sees.
    await expect(page.getByTestId("participant-tile")).toHaveCount(3);
    // Leaving again spares the test machine one video call; they were there, so the page is theirs too.
    await late.getByRole("button", { name: "Leave" }).click();

    const captions = page.getByRole("region", { name: "Captions" });
    await expect(captions).toContainText(SPOKEN, { timeout: 90_000 });
    await expect(captions).toContainText("Hina Noor");
    await page.screenshot({ path: "test-results/call-recording-captions.png" });
    await moreMenu(page, /^Chat/);
    await composer(page).fill("The slides are in the shared folder");
    await composer(page).press("Enter");
    await expect(messages(page)).toContainText("shared folder");
    // Enough footage, and a second round of speech, to play back.
    await page.waitForTimeout(35_000);

    await moreMenu(page, "Stop recording");
    await expect(page.getByRole("status").filter({ hasText: "Recording" })).toHaveCount(0);

    await moreMenu(page, "End meeting for everyone");
    await page.getByRole("link", { name: "Open meeting page" }).click();
    await expect(page).toHaveURL(/\/recap\//);

    // The recorder writes and uploads the file after it stops; the page fills itself in.
    const video = page.getByLabel("Meeting recording");
    await expect(video).toBeVisible({ timeout: 120_000 });
    await expect.poll(async () => (await playback(page)).width, { timeout: 30_000 }).toBeGreaterThan(0);
    expect((await playback(page)).duration).toBeGreaterThan(10);
    await video.evaluate((element: HTMLVideoElement) => element.play());
    await expect.poll(async () => (await playback(page)).time, { timeout: 15_000 }).toBeGreaterThan(1);

    const lines = page.getByTestId("transcript-line");
    await expect(lines.filter({ hasText: /product launch/i }).first()).toBeVisible({ timeout: 30_000 });
    await expect(lines.filter({ hasText: /marketing budget/i }).first()).toBeVisible();
    await expect(lines.first()).toContainText("Hina Noor");
    await expect(page.getByRole("list", { name: "Who was there" })).toContainText("Omar Khan");

    // Choosing a line plays the recording from that moment, and the line is marked. The line is stamped with
    // the time into the meeting; where that falls in the video depends on when the recording started.
    const index = await lines.evaluateAll((rows) => rows.map((row) => row.querySelector("button") !== null).lastIndexOf(true));
    const chosen = lines.nth(index);
    const sessionId = page.url().split("/recap/")[1] ?? "";
    const recap = (await (await page.request.get(`/api/sessions/${sessionId}`)).json()) as Recap;
    const spokenAt = new Date(recap.transcript[index]?.startedAt ?? 0).getTime();
    const since = (from: string | null | undefined) => Math.max(0, (spokenAt - new Date(from ?? 0).getTime()) / 1000);
    const stamp = (await chosen.locator("span.font-mono").innerText()).split(":").map(Number);
    expect(Math.abs(stamp.reduce((total, part) => total * 60 + part, 0) - since(recap.session.startedAt))).toBeLessThan(2);
    const position = since(recap.recordings[0]?.startedAt);
    await chosen.getByRole("button").click();
    await expect.poll(async () => Math.abs((await playback(page)).time - position)).toBeLessThan(4);
    await expect.poll(async () => (await playback(page)).paused).toBe(false);
    await expect(page.locator('[data-testid="transcript-line"][aria-current="true"]')).toHaveCount(1);
    await page.screenshot({ path: "test-results/recap-desktop.png", fullPage: true });

    const chatMessage = page.getByTestId("recap-message").filter({ hasText: "shared folder" });
    await expect(chatMessage).toBeVisible();
    await page.getByLabel("Search this meeting").fill("folder");
    await expect(chatMessage.locator("p").first()).toBeVisible();
    await expect(page.getByText("No lines match your search.")).toBeVisible();

    await page.getByLabel("Search this meeting").fill("");
    const total = await lines.count();
    await page.getByLabel("Search this meeting").fill("budget");
    await expect(lines.locator("mark").first()).toHaveText(/budget/i);
    expect(await lines.count()).toBeLessThan(total);
    await page.getByLabel("Search this meeting").fill("zebra");
    await expect(page.getByText("No lines match your search.")).toBeVisible();
    await page.getByLabel("Search this meeting").fill("");

    await page.setViewportSize({ width: 390, height: 844 });
    // On a phone the transcript comes straight after the video, before the chat.
    const top = async (name: string) => (await page.getByRole("heading", { name, exact: true }).boundingBox())?.y ?? 0;
    expect(await top("Transcript")).toBeLessThan(await top("Chat"));
    await page.screenshot({ path: "test-results/recap-phone.png", fullPage: true });
    await page.setViewportSize({ width: 1280, height: 720 });
    const address = new URL(page.url()).pathname;

    // Someone who was there can open the page and play it; someone who was not cannot.
    await late.goto(address);
    await expect(late.getByLabel("Meeting recording")).toBeVisible();
    await expect.poll(() => late.getByLabel("Meeting recording").evaluate((v: HTMLVideoElement) => v.videoWidth)).toBeGreaterThan(0);
    await expect(late.getByRole("button", { name: "Delete recording" })).toHaveCount(0);

    const { page: outsider } = await newAccount(browser, "Zed Outsider");
    await outsider.goto(address);
    await expect(outsider.getByRole("heading", { name: "This page is not available" })).toBeVisible();

    // The host can remove both.
    await page.getByRole("button", { name: "Delete transcript" }).click();
    await page.getByRole("dialog").getByRole("button", { name: "Delete transcript" }).click();
    await expect(page.getByText("There is no transcript for this meeting.")).toBeVisible();
    await page.getByRole("button", { name: "Delete recording" }).click();
    await page.getByRole("dialog").getByRole("button", { name: "Delete recording" }).click();
    await expect(page.getByText("This meeting was not recorded.")).toBeVisible();
  } finally {
    await speaking.close();
  }
});
