import { expect, test, type Browser, type Page, type Request } from "@playwright/test";
import { hostNewMeeting, joinAsGuest, joinAsMember, joinFromPreJoin, moreMenu, openPeople, tile, isOwnHost } from "./helpers";

/** Phase 5: every feature, used by three people at once. */

const HOST = "Sara Ahmed";
const HINA = "Hina Noor";
const OMAR = "Omar Farooq";

async function threePeople(page: Page, browser: Browser) {
  const code = await hostNewMeeting(page, HOST);
  await joinFromPreJoin(page);
  const hina = await joinAsGuest(browser, code, HINA);
  const omar = await joinAsGuest(browser, code, OMAR);
  await expect(tile(page, HINA)).toBeVisible();
  await expect(tile(page, OMAR)).toBeVisible();
  return { code, hina, omar, everyone: [page, hina, omar] };
}

async function closeGuests(...pages: Page[]) {
  for (const page of pages) {
    await page.context().close();
  }
}

async function openPanel(page: Page, item: string, label = item) {
  const panel = page.getByRole("complementary", { name: label });
  if (!(await panel.isVisible())) {
    await moreMenu(page, item);
  }
  await expect(panel).toBeVisible();
  return panel;
}

/** Pixels on the whiteboard that differ from its background: above zero once a shape is there. */
async function inkOnBoard(page: Page): Promise<number> {
  return page
    .getByTestId("whiteboard")
    .locator("canvas")
    .first()
    .evaluate((canvas: HTMLCanvasElement) => {
      const context = canvas.getContext("2d");
      if (!context || canvas.width === 0) {
        return 0;
      }
      const data = context.getImageData(0, 0, canvas.width, canvas.height).data;
      let different = 0;
      for (let index = 0; index < data.length; index += 4) {
        if (Math.abs((data[index] ?? 0) - (data[0] ?? 0)) > 30 || Math.abs((data[index + 3] ?? 0) - (data[3] ?? 0)) > 30) {
          different += 1;
        }
      }
      return different;
    });
}

/** Draws a rectangle, given as fractions of the board's size. */
async function drawRectangle(page: Page, from: [number, number], to: [number, number]) {
  const board = page.getByTestId("whiteboard");
  const box = await board.boundingBox();
  if (!box) {
    throw new Error("whiteboard has no size");
  }
  const at = ([x, y]: [number, number]) => [box.x + box.width * x, box.y + box.height * y] as const;
  await page.mouse.click(...at(from));
  await page.keyboard.press("r");
  await page.mouse.move(...at(from));
  await page.mouse.down();
  await page.mouse.move(...at(to), { steps: 8 });
  await page.mouse.up();
  // Deselect, so only the shape itself is left on screen.
  await page.keyboard.press("Escape");
}

test.describe("phase 5: doing things together", () => {
  test.setTimeout(240_000);

  test("polls and questions", async ({ page, browser }) => {
    const { hina, omar, everyone } = await threePeople(page, browser);

    const hostPanel = await openPanel(page, "Polls and Q&A", "Polls & Q&A");
    await hostPanel.getByRole("button", { name: "New poll" }).click();
    await hostPanel.getByRole("textbox", { name: "Question" }).fill("Where should we meet?");
    await hostPanel.getByLabel("Option 1").fill("Library");
    await hostPanel.getByLabel("Option 2").fill("Cafe");
    await hostPanel.getByRole("button", { name: "Start poll" }).click();

    // Guests are told about it and can open it from the notice.
    await hina.getByRole("button", { name: "Vote", exact: true }).click();
    const hinaPanel = hina.getByRole("complementary", { name: "Polls & Q&A" });
    const omarPanel = await openPanel(omar, "Polls and Q&A", "Polls & Q&A");
    await expect(hinaPanel.getByRole("button", { name: "New poll" })).toHaveCount(0);

    for (const [panel, choice] of [
      [hinaPanel, "Library"],
      [omarPanel, "Cafe"],
      [hostPanel, "Library"],
    ] as const) {
      const poll = panel.getByTestId("poll");
      await poll.getByRole("radio", { name: choice }).check();
      await poll.getByRole("button", { name: "Vote", exact: true }).click();
      await expect(poll.getByTestId("poll-result").first()).toBeVisible();
    }
    for (const panel of [hostPanel, hinaPanel, omarPanel]) {
      await expect(panel.getByTestId("poll")).toContainText("3 votes");
      await expect(panel.getByTestId("poll-result").filter({ hasText: "Library" })).toContainText("2");
      await expect(panel.getByTestId("poll-result").filter({ hasText: "Cafe" })).toContainText("1");
    }
    await hostPanel.getByRole("button", { name: "Close poll", exact: true }).click();
    await expect(hinaPanel.getByTestId("poll")).toContainText("closed");
    await expect(hinaPanel.getByRole("button", { name: "Change vote" })).toHaveCount(0);

    // Questions: one asks, the others upvote, the host marks it answered.
    for (const panel of [hostPanel, hinaPanel, omarPanel]) {
      await panel.getByRole("tab", { name: /^Q&A/ }).click();
    }
    await omarPanel.getByLabel("Ask a question").fill("When do we ship?");
    await omarPanel.getByRole("button", { name: "Ask", exact: true }).click();
    await hinaPanel.getByRole("button", { name: "Upvote: When do we ship? (0)" }).click();
    await hostPanel.getByRole("button", { name: "Upvote: When do we ship? (1)" }).click();
    for (const panel of [hostPanel, hinaPanel, omarPanel]) {
      await expect(panel.getByRole("button", { name: "Upvote: When do we ship? (2)" })).toBeVisible();
    }
    await expect(hinaPanel.getByTestId("question")).toContainText(OMAR);
    await hostPanel.getByRole("button", { name: "Mark answered" }).click();
    for (const panel of [hinaPanel, omarPanel]) {
      await expect(panel.getByTestId("question")).toContainText("Answered");
    }
    await everyone[0]!.screenshot({ path: "test-results/phase5-questions.png" });
    await closeGuests(hina, omar);
  });

  test("agenda and shared notes", async ({ page, browser }) => {
    const { hina, omar, everyone } = await threePeople(page, browser);

    const agenda = await openPanel(page, "Agenda");
    for (const [title, minutes] of [
      ["Intro", "1"],
      ["Plans", "5"],
    ] as const) {
      await agenda.getByLabel("Agenda item").fill(title);
      await agenda.getByLabel("Minutes").fill(minutes);
      await agenda.getByRole("button", { name: "Add item" }).click();
      await expect(agenda.getByTestId("agenda-item").filter({ hasText: title })).toBeVisible();
    }
    await agenda.getByRole("button", { name: "Start Intro" }).click();
    for (const person of everyone) {
      await expect(person.getByTestId("agenda-pill")).toContainText("Intro");
      await expect(person.getByTestId("agenda-pill")).toContainText("left");
    }
    // A guest sees the agenda but cannot run it.
    await hina.getByTestId("agenda-pill").click();
    const guestAgenda = hina.getByRole("complementary", { name: "Agenda" });
    await expect(guestAgenda.getByTestId("agenda-item")).toHaveCount(2);
    await expect(guestAgenda.getByRole("button", { name: "Start Plans" })).toHaveCount(0);

    // Everyone writes at once, in the meeting notes and under an agenda item.
    const notes = [];
    for (const person of everyone) {
      const panel = await openPanel(person, "Notes");
      await expect(panel.getByRole("textbox", { name: "Meeting notes" })).toBeVisible();
      notes.push(panel);
    }
    const [hostNotes, hinaNotes, omarNotes] = notes as [typeof agenda, typeof agenda, typeof agenda];
    await hostNotes.getByRole("textbox", { name: "Meeting notes" }).pressSequentially("Budget is agreed. ");
    await expect(hinaNotes.getByRole("textbox", { name: "Meeting notes" })).toContainText("Budget is agreed.");
    await hinaNotes.getByRole("textbox", { name: "Meeting notes" }).press("End");
    await Promise.all([
      hinaNotes.getByRole("textbox", { name: "Meeting notes" }).pressSequentially("Hina books the room. "),
      omarNotes.getByRole("textbox", { name: "Notes for Plans" }).pressSequentially("Launch in spring"),
    ]);
    for (const panel of notes) {
      await expect(panel.getByRole("textbox", { name: "Meeting notes" })).toContainText("Budget is agreed.");
      await expect(panel.getByRole("textbox", { name: "Meeting notes" })).toContainText("Hina books the room.");
      await expect(panel.getByRole("textbox", { name: "Notes for Plans" })).toContainText("Launch in spring");
    }
    // Each person sees where the others are typing.
    await expect(hostNotes.locator(".lumio-caret-label").filter({ hasText: HINA })).toBeVisible();
    await page.screenshot({ path: "test-results/phase5-notes.png" });

    // Running over is shown to everyone.
    for (const person of everyone) {
      await expect(person.getByTestId("agenda-pill")).toContainText("over", { timeout: 75_000 });
    }
    const hostAgenda = await openPanel(page, "Agenda");
    await hostAgenda.getByRole("button", { name: "Start Plans" }).click();
    for (const person of everyone) {
      await expect(person.getByTestId("agenda-pill")).toContainText("Plans");
    }
    await page.screenshot({ path: "test-results/phase5-agenda.png" });
    await closeGuests(hina, omar);
  });

  test("whiteboard", async ({ page, browser }) => {
    const { hina, omar, everyone } = await threePeople(page, browser);
    const thirdParty: Request[] = [];
    for (const person of everyone) {
      person.on("request", (request) => {
        const url = new URL(request.url());
        if (url.protocol.startsWith("http") && !isOwnHost(url.hostname)) {
          thirdParty.push(request);
        }
      });
    }

    await moreMenu(page, "Whiteboard");
    await expect(page.getByTestId("whiteboard")).toBeVisible({ timeout: 30_000 });
    for (const person of [hina, omar]) {
      await person.getByRole("button", { name: "Open", exact: true }).click();
      await expect(person.getByTestId("whiteboard")).toBeVisible({ timeout: 30_000 });
    }
    for (const person of everyone) {
      await expect.poll(() => inkOnBoard(person)).toBe(0);
    }

    await drawRectangle(page, [0.3, 0.35], [0.45, 0.55]);
    for (const person of everyone) {
      await expect.poll(() => inkOnBoard(person)).toBeGreaterThan(100);
    }
    const withOne = await inkOnBoard(omar);
    await drawRectangle(hina, [0.55, 0.35], [0.7, 0.55]);
    for (const person of [page, omar]) {
      await expect.poll(() => inkOnBoard(person)).toBeGreaterThan(withOne * 1.5);
    }

    // Text uses fonts served by this app, never another site's.
    const font = omar.waitForResponse((response) => response.url().includes("/excalidraw/fonts/") && response.ok(), { timeout: 20_000 });
    await omar.getByTestId("whiteboard").locator("canvas").first().click({ position: { x: 40, y: 40 }, force: true });
    await omar.keyboard.press("t");
    await omar.getByTestId("whiteboard").locator("canvas").first().click({ position: { x: 500, y: 300 }, force: true });
    await omar.keyboard.type("Plan");
    await omar.keyboard.press("Escape");
    await font;
    await expect(page.getByTestId("whiteboard").locator(".sidebar-trigger")).toHaveCount(1);
    await expect(page.getByTestId("whiteboard").locator(".sidebar-trigger")).toBeHidden();

    // The board is still there after closing it and coming back.
    await omar.getByRole("button", { name: "Close whiteboard" }).click();
    await expect(omar.getByTestId("whiteboard")).toHaveCount(0);
    await moreMenu(omar, "Whiteboard");
    await expect.poll(() => inkOnBoard(omar), { timeout: 30_000 }).toBeGreaterThan(withOne * 1.5);
    await page.screenshot({ path: "test-results/phase5-whiteboard.png" });
    // An installed server's security policy stops some before they are sent; those are reported here as well.
    const sent = thirdParty.filter((request) => request.failure()?.errorText !== "csp");
    expect(sent.map((request) => `${request.url()} ${request.failure()?.errorText ?? "sent"}`)).toEqual([]);
    await closeGuests(hina, omar);
  });

  test("breakout rooms", async ({ page, browser }) => {
    const { hina, omar, everyone } = await threePeople(page, browser);

    await moreMenu(page, "Breakout rooms");
    const dialog = page.getByRole("dialog", { name: "Breakout rooms" });
    await dialog.getByLabel(HINA).selectOption({ label: "Room 1" });
    await dialog.getByLabel(OMAR).selectOption({ label: "Room 1" });
    await dialog.getByRole("button", { name: "Open rooms" }).click();
    await expect(dialog.getByRole("list", { name: "Open rooms" })).toContainText(HINA);
    await page.keyboard.press("Escape");

    for (const person of [hina, omar]) {
      await person.getByRole("dialog", { name: "Join Room 1" }).getByRole("button", { name: "Join room" }).click();
      await expect(person.getByRole("region", { name: "Breakout room" })).toContainText("Room 1");
    }
    // The two of them are together, without the host, and their video flows.
    await expect(tile(hina, OMAR)).toBeVisible();
    await expect(tile(hina, HOST)).toHaveCount(0);
    await expect
      .poll(() => tile(hina, OMAR).locator("video").evaluate((video: HTMLVideoElement) => video.videoWidth), { timeout: 20_000 })
      .toBeGreaterThan(0);
    await expect(tile(page, HINA)).toHaveAttribute("aria-label", /in a breakout room/);
    const people = await openPeople(page);
    await expect(people).toContainText("Room 1");
    await hina.screenshot({ path: "test-results/phase5-breakout.png" });

    // The host visits, then comes back.
    await moreMenu(page, "Breakout rooms");
    await dialog.getByRole("button", { name: "Join Room 1" }).click();
    await expect(page.getByRole("region", { name: "Breakout room" })).toContainText("Room 1");
    await expect(tile(page, HINA)).toBeVisible();
    await expect(tile(page, OMAR)).toBeVisible();
    await expect(tile(hina, HOST)).toBeVisible();
    await page.getByRole("button", { name: "Return to main room" }).click();
    await expect(page.getByRole("region", { name: "Breakout room" })).toHaveCount(0);
    await expect(tile(hina, HOST)).toHaveCount(0);

    await moreMenu(page, "Breakout rooms");
    await dialog.getByRole("button", { name: "Close all rooms" }).click();
    for (const person of [hina, omar]) {
      await expect(person.getByRole("region", { name: "Breakout room" })).toHaveCount(0);
    }
    // Everyone is back, with microphone and camera on again.
    for (const person of everyone) {
      await expect(person.getByTestId("participant-tile")).toHaveCount(3);
      await expect(person.getByRole("button", { name: "Mute", exact: true })).toBeVisible();
      await expect(person.getByRole("button", { name: "Stop video" })).toBeVisible();
    }
    await expect(tile(page, HINA)).not.toHaveAttribute("aria-label", /breakout|muted/);
    await expect
      .poll(() => tile(page, HINA).locator("video").evaluate((video: HTMLVideoElement) => video.videoWidth), { timeout: 20_000 })
      .toBeGreaterThan(0);
    await closeGuests(hina, omar);
  });

  test("side huddle", async ({ page, browser }) => {
    const { hina, omar } = await threePeople(page, browser);

    const people = await openPeople(page);
    await people.getByRole("button", { name: `Start a side huddle with ${HINA}` }).click();
    await hina.getByRole("dialog", { name: `${HOST} invites you to a huddle` }).getByRole("button", { name: "Join huddle" }).click();
    await expect(page.getByRole("region", { name: "Side huddle" })).toContainText(HINA);
    await expect(hina.getByRole("region", { name: "Side huddle" })).toContainText(HOST);

    // The third person sees that they stepped aside, and receives no microphone from them in the meeting.
    for (const name of [HOST, HINA]) {
      await expect(tile(omar, name)).toHaveAttribute("aria-label", /muted.*in a huddle/);
    }

    await people.getByRole("button", { name: `Invite ${OMAR} to the huddle` }).click();
    await omar.getByRole("dialog", { name: `${HOST} invites you to a huddle` }).getByRole("button", { name: "Join huddle" }).click();
    await expect(omar.getByRole("region", { name: "Side huddle" })).toContainText(HINA);
    await expect(omar.getByRole("region", { name: "Side huddle" })).toContainText(HOST);
    await expect(page.getByRole("region", { name: "Side huddle" })).toContainText(OMAR);
    await page.screenshot({ path: "test-results/phase5-huddle.png" });

    await omar.getByRole("button", { name: "Leave huddle" }).click();
    await expect(omar.getByRole("region", { name: "Side huddle" })).toHaveCount(0);
    await expect(omar.getByRole("button", { name: "Mute", exact: true })).toBeVisible();
    await expect(tile(page, OMAR)).not.toHaveAttribute("aria-label", /muted|huddle/);
    await expect(page.getByRole("region", { name: "Side huddle" })).not.toContainText(OMAR);

    // When the last other person leaves, the huddle is over.
    await hina.getByRole("button", { name: "Leave huddle" }).click();
    await expect(page.getByRole("region", { name: "Side huddle" })).toHaveCount(0);
    await expect(page.getByRole("button", { name: "Mute", exact: true })).toBeVisible();
    for (const name of [HOST, HINA]) {
      await expect(tile(omar, name)).not.toHaveAttribute("aria-label", /muted|huddle/);
    }
    await closeGuests(hina, omar);
  });

  test("the meeting page keeps the agenda, notes, whiteboard, polls and questions", async ({ page, browser }) => {
    const code = await hostNewMeeting(page, HOST);
    await joinFromPreJoin(page);
    const hina = await joinAsMember(browser, code, HINA);
    const omar = await joinAsGuest(browser, code, OMAR);
    await expect(tile(page, OMAR)).toBeVisible();

    const agenda = await openPanel(page, "Agenda");
    await agenda.getByLabel("Agenda item").fill("Retro");
    await agenda.getByRole("button", { name: "Add item" }).click();
    await agenda.getByRole("button", { name: "Start Retro" }).click();

    const notes = await openPanel(hina, "Notes");
    await notes.getByRole("textbox", { name: "Notes for Retro" }).pressSequentially("Ship smaller changes");

    const activities = await openPanel(omar, "Polls and Q&A", "Polls & Q&A");
    await activities.getByRole("tab", { name: /^Q&A/ }).click();
    await activities.getByLabel("Ask a question").fill("Who takes notes next time?");
    await activities.getByRole("button", { name: "Ask", exact: true }).click();
    await expect(activities.getByTestId("question")).toBeVisible();

    const polls = await openPanel(page, "Polls and Q&A", "Polls & Q&A");
    await polls.getByRole("button", { name: "New poll" }).click();
    await polls.getByRole("textbox", { name: "Question" }).fill("Keep Fridays free?");
    await polls.getByLabel("Option 1").fill("Yes");
    await polls.getByLabel("Option 2").fill("No");
    await polls.getByRole("button", { name: "Start poll" }).click();
    await polls.getByTestId("poll").getByRole("radio", { name: "Yes" }).check();
    await polls.getByTestId("poll").getByRole("button", { name: "Vote", exact: true }).click();
    await expect(polls.getByTestId("poll-result").first()).toBeVisible();

    await moreMenu(page, "Whiteboard");
    await expect(page.getByTestId("whiteboard")).toBeVisible({ timeout: 30_000 });
    await drawRectangle(page, [0.3, 0.35], [0.5, 0.55]);
    await expect.poll(() => inkOnBoard(page)).toBeGreaterThan(100);

    await moreMenu(page, "End meeting for everyone");
    await page.getByRole("link", { name: "Open meeting page" }).click();
    await expect(page).toHaveURL(/\/recap\//);
    await expect(page.getByTestId("recap-agenda-item")).toContainText("Retro");
    await expect(page.getByTestId("recap-note").filter({ hasText: "Retro" })).toContainText("Ship smaller changes", { timeout: 30_000 });
    await expect(page.getByTestId("recap-poll")).toContainText("Keep Fridays free?");
    await expect(page.getByTestId("recap-question")).toContainText("Who takes notes next time?");
    await expect.poll(() => inkOnBoard(page), { timeout: 30_000 }).toBeGreaterThan(100);
    await page.screenshot({ path: "test-results/phase5-recap.png", fullPage: true });

    await page.getByLabel("Search this meeting").fill("smaller");
    await expect(page.getByTestId("recap-note")).toHaveCount(1);
    await expect(page.getByTestId("recap-poll")).toHaveCount(0);
    await closeGuests(hina, omar);
  });
});
