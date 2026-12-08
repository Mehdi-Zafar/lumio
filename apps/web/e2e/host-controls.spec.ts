import { expect, test } from "@playwright/test";
import {
  hostAction,
  hostNewMeeting,
  joinAsGuest,
  joinAsMember,
  joinFromPreJoin,
  meetingSettings,
  moreMenu,
  newMediaPage,
  openPeople,
  setSwitch,
  tile,
} from "./helpers";

test.describe("phase 2: host controls", () => {
  test.setTimeout(180_000);

  test("host mutes, makes a co-host, and removes someone who cannot rejoin", async ({ page, browser }) => {
    const code = await hostNewMeeting(page, "Sara Ahmed");
    await joinFromPreJoin(page);
    const omar = await joinAsMember(browser, code, "Omar Farooq");
    const hina = await joinAsGuest(browser, code, "Hina Noor");
    await expect(tile(page, "Omar Farooq")).toBeVisible();
    await expect(tile(page, "Hina Noor")).toBeVisible();

    // Mute: enforced on the other side, and explained.
    await hostAction(page, "Omar Farooq", "Mute microphone");
    await expect(tile(page, "Omar Farooq")).toHaveAttribute("aria-label", /muted/);
    await expect(omar.getByRole("status").getByText("A host muted you")).toBeVisible();
    await expect(omar.getByRole("button", { name: "Unmute" })).toBeVisible();

    // Co-host: role chip for everyone, and host tools for Omar.
    await hostAction(page, "Omar Farooq", "Make co-host");
    const omarPanel = await openPeople(omar);
    await expect(omarPanel.getByTestId("person-row").filter({ hasText: "Omar Farooq" }).getByText("Co-host")).toBeVisible();
    await omar.getByRole("button", { name: "More", exact: true }).click();
    await expect(omar.getByRole("menuitem", { name: "Meeting settings" })).toBeVisible();
    await expect(omar.getByRole("menuitem", { name: "End meeting for everyone" })).toHaveCount(0);
    await omar.keyboard.press("Escape");
    // The co-host can moderate the guest too.
    await expect(omarPanel.getByRole("button", { name: "Actions for Hina Noor" })).toBeVisible();

    // Remove: the guest sees why and cannot come back.
    await hostAction(page, "Hina Noor", "Remove from meeting");
    await expect(hina.getByRole("heading", { name: "You were removed from the meeting" })).toBeVisible();
    await expect(tile(page, "Hina Noor")).toHaveCount(0);
    await hina.goto(`/m/${code}`);
    await hina.getByRole("button", { name: "Join meeting" }).click();
    await expect(hina.getByText("You were removed from this meeting and cannot rejoin it.")).toBeVisible();

    await omar.context().close();
    await hina.context().close();
  });

  test("waiting room admit and deny, passcode, and lock", async ({ page, browser }) => {
    const code = await hostNewMeeting(page, "Sara Ahmed");
    await joinFromPreJoin(page);
    await meetingSettings(page);
    await setSwitch(page, "Waiting room", true);
    const dialog = page.getByRole("dialog", { name: "Meeting settings" });
    await dialog.getByLabel("Passcode").fill("4321");
    await dialog.getByRole("button", { name: "Save passcode" }).click();
    await expect(dialog.getByText("A passcode is set.")).toBeVisible();
    await page.keyboard.press("Escape");

    // A guest needs the passcode, then waits for the host.
    const hina = await newMediaPage(browser);
    await hina.goto(`/m/${code}`);
    await hina.getByLabel("Your name").fill("Hina Noor");
    await hina.getByLabel("Meeting passcode").fill("0000");
    await expect(hina.getByText("Network check passed")).toBeVisible({ timeout: 20_000 });
    await hina.getByRole("button", { name: "Join meeting" }).click();
    await expect(hina.getByText("That passcode is not right.")).toBeVisible();
    await hina.getByLabel("Meeting passcode").fill("4321");
    await hina.getByRole("button", { name: "Join meeting" }).click();
    await expect(hina.getByRole("heading", { name: "Waiting for the host to let you in" })).toBeVisible();

    // The host is told, and admits from the People panel.
    await expect(page.getByText("Hina Noor is waiting to join")).toBeVisible();
    const panel = await openPeople(page);
    await panel.getByRole("button", { name: "Admit Hina Noor" }).click();
    await expect(hina.getByRole("navigation", { name: "Call controls" })).toBeVisible();
    await expect(tile(page, "Hina Noor")).toBeVisible();

    // A second guest is denied.
    const bilal = await newMediaPage(browser);
    await bilal.goto(`/m/${code}`);
    await bilal.getByLabel("Your name").fill("Bilal Khan");
    await bilal.getByLabel("Meeting passcode").fill("4321");
    await expect(bilal.getByText("Network check passed")).toBeVisible({ timeout: 20_000 });
    await bilal.getByRole("button", { name: "Join meeting" }).click();
    await expect(bilal.getByRole("heading", { name: "Waiting for the host to let you in" })).toBeVisible();
    await panel.getByRole("button", { name: "Deny Bilal Khan" }).click();
    await expect(bilal.getByText("The host did not let you in.")).toBeVisible();

    // Locked: nobody new gets in, not even to the waiting room.
    await meetingSettings(page);
    await setSwitch(page, "Lock meeting", true);
    await page.keyboard.press("Escape");
    const late = await newMediaPage(browser);
    await late.goto(`/m/${code}`);
    await late.getByLabel("Your name").fill("Late Comer");
    await late.getByLabel("Meeting passcode").fill("4321");
    await expect(late.getByText("Network check passed")).toBeVisible({ timeout: 20_000 });
    await late.getByRole("button", { name: "Join meeting" }).click();
    await expect(late.getByText("This meeting is locked. Ask the host to unlock it.")).toBeVisible();

    for (const other of [hina, bilal, late]) {
      await other.context().close();
    }
  });

  test("with unmuting off, a participant stays muted until the host lets them speak", async ({ page, browser }) => {
    const code = await hostNewMeeting(page, "Sara Ahmed");
    await joinFromPreJoin(page);
    const hina = await joinAsGuest(browser, code, "Hina Noor");
    await expect(tile(page, "Hina Noor")).not.toHaveAttribute("aria-label", /muted/);

    await meetingSettings(page);
    await setSwitch(page, "Let participants unmute", false);
    await page.keyboard.press("Escape");

    // The server revokes the microphone permission, which mutes the published track.
    await expect(tile(page, "Hina Noor")).toHaveAttribute("aria-label", /muted/);
    await hina.getByRole("button", { name: "Unmute" }).click();
    await expect(hina.getByText("The host has turned off unmuting. Raise your hand to ask to speak.")).toBeVisible();
    await expect(tile(page, "Hina Noor")).toHaveAttribute("aria-label", /muted/);

    // Raising a hand puts Hina in the queue; the host lets her speak.
    await hina.getByRole("button", { name: "Raise hand" }).click();
    await expect(tile(page, "Hina Noor")).toHaveAttribute("aria-label", /hand raised, number 1/);
    await hostAction(page, "Hina Noor", "Let them unmute");
    await expect(async () => {
      await hina.getByRole("button", { name: "Unmute" }).click();
      await expect(tile(page, "Hina Noor")).not.toHaveAttribute("aria-label", /muted/, { timeout: 2000 });
    }).toPass({ timeout: 15_000 });

    // The host can also end the meeting for everyone.
    await moreMenu(page, "End meeting for everyone");
    await expect(hina.getByRole("heading", { name: /meeting (has )?ended/i })).toBeVisible();
    await hina.context().close();
  });
});
