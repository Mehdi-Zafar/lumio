import { expect, test, type Page } from "@playwright/test";
import {
  composer,
  expectVideoFlowing,
  hostNewMeeting,
  joinAsGuest,
  joinFromPreJoin,
  meetingSettings,
  messages,
  moreMenu,
  newAccount,
  openDmWith,
  setSwitch,
  signUp,
  tile,
} from "./helpers";

const incoming = (page: Page) => page.getByTestId("incoming-call");

async function placeCall(page: Page, name: string): Promise<void> {
  await page.getByRole("button", { name: `Call ${name}` }).click();
  await expect(page.getByRole("navigation", { name: "Call controls" })).toBeVisible();
  await expect(page.getByTestId("outgoing-call")).toContainText(`Calling ${name.split(" ")[0]}`);
}

test.describe("phase 3: ringing calls", () => {
  test.setTimeout(240_000);

  test("a DM call rings, is accepted, and both sides hold the call", async ({ page, browser }) => {
    await signUp(page, "Sara Ahmed");
    const bilal = await newAccount(browser, "Bilal Khan");
    await openDmWith(page, bilal.email, "Bilal Khan");
    const dm = page.url();
    // Bilal is somewhere else in the app (not in chat): the ring reaches every screen.
    await bilal.page.goto("/");

    await placeCall(page, "Bilal Khan");
    const card = incoming(bilal.page);
    await expect(card).toContainText("Sara Ahmed");
    await expect(card).toContainText("is calling you");
    await card.getByRole("button", { name: "Accept" }).click();

    await expect(bilal.page.getByRole("navigation", { name: "Call controls" })).toBeVisible();
    await expect(tile(page, "Bilal Khan")).toBeVisible();
    await expect(page.getByTestId("outgoing-call")).toHaveCount(0);
    await expectVideoFlowing(page, "Bilal Khan");
    await expectVideoFlowing(bilal.page, "Sara Ahmed");

    // Hanging up ends the call; the DM shows it with its length once the room closes.
    await bilal.page.getByRole("button", { name: "Leave" }).click();
    await page.getByRole("button", { name: "Leave" }).click();
    await page.goto(dm);
    await expect(messages(page).getByTestId("call-card").last()).toHaveAttribute("data-status", "ended", { timeout: 60_000 });
    await expect(messages(page).getByTestId("call-card").last()).toContainText("Call ended");
  });

  test("declined and unanswered calls show as missed on both sides", async ({ page, browser }) => {
    await signUp(page, "Hina Noor");
    const daniyal = await newAccount(browser, "Daniyal Raza");
    await openDmWith(page, daniyal.email, "Daniyal Raza");
    const dm = page.url();
    await daniyal.page.goto("/chat");

    // Declined.
    await placeCall(page, "Daniyal Raza");
    await incoming(daniyal.page).getByRole("button", { name: "Decline" }).click();
    await expect(page.getByTestId("outgoing-call")).toContainText("Daniyal Raza declined");
    await page.getByTestId("outgoing-call").getByRole("button", { name: "Leave" }).click();
    await expect(page.getByRole("heading", { name: "You left the meeting" })).toBeVisible();

    // Not answered: rings for 30 seconds, then both sides see it as missed.
    await page.goto(dm);
    await placeCall(page, "Daniyal Raza");
    await expect(incoming(daniyal.page)).toBeVisible();
    await expect(incoming(daniyal.page)).toHaveCount(0, { timeout: 45_000 });
    await expect(daniyal.page.getByText("Missed call from Hina Noor")).toBeVisible();
    await expect(page.getByTestId("outgoing-call")).toContainText("No answer");
    await expect(daniyal.page.getByRole("button", { name: /Notifications, \d+ unread/ })).toBeVisible();
    await daniyal.page.getByRole("link", { name: /Hina Noor/ }).click();
    await expect(messages(daniyal.page).getByTestId("call-card").last()).toContainText("Missed call");
  });

  test("a channel call rings everyone: one accepts, one declines", async ({ page, browser }) => {
    await signUp(page, "Sara Ahmed");
    const bilal = await newAccount(browser, "Bilal Khan");
    const hina = await newAccount(browser, "Hina Noor");
    await page.goto("/chat/contacts");
    for (const [index, email] of [bilal.email, hina.email].entries()) {
      await page.getByLabel("Add a contact by email").fill(email);
      await page.getByRole("button", { name: "Add contact" }).click();
      // The form clears when the request returns; typing the next address before then would lose it.
      await expect(page.getByTestId("contact")).toHaveCount(index + 1);
    }
    const name = `standup-${Date.now()}`;
    await page.getByRole("button", { name: "New channel" }).click();
    const dialog = page.getByRole("dialog", { name: "New channel" });
    await dialog.getByLabel("Name").fill(name);
    await dialog.getByRole("checkbox", { name: /Bilal Khan/ }).click();
    await dialog.getByRole("checkbox", { name: /Hina Noor/ }).click();
    await dialog.getByRole("button", { name: "Create channel" }).click();
    await expect(page.getByRole("heading", { level: 1, name })).toBeVisible();
    await bilal.page.goto("/chat");
    await hina.page.goto("/chat");

    await page.getByRole("button", { name: "Start a call with the channel" }).click();
    await expect(page.getByTestId("outgoing-call")).toContainText("Calling Bilal and Hina");
    await expect(incoming(bilal.page)).toContainText(`is calling #${name}`);
    await expect(incoming(hina.page)).toContainText(`is calling #${name}`);

    await incoming(hina.page).getByRole("button", { name: "Decline" }).click();
    await expect(page.getByText("Hina Noor declined")).toBeVisible();
    await incoming(bilal.page).getByRole("button", { name: "Accept" }).click();
    await expect(tile(page, "Bilal Khan")).toBeVisible();
    await expectVideoFlowing(page, "Bilal Khan");

    // The channel shows the call in progress with a Join button, so Hina can still join.
    await hina.page.getByRole("link", { name: `#${name}` }).click();
    const card = messages(hina.page).getByTestId("call-card").last();
    await expect(card).toContainText("Call in progress");
    await card.getByRole("link", { name: "Join" }).click();
    await expect(tile(page, "Hina Noor")).toBeVisible();
  });

  test("meeting chat works in the call, can be limited to hosts, and stays after the call", async ({ page, browser }) => {
    await hostNewMeeting(page, "Sara Ahmed");
    await joinFromPreJoin(page);
    const code = page.url().split("/m/")[1] ?? "";
    const guest = await joinAsGuest(browser, code, "Quick Guest");

    await moreMenu(page, "Chat");
    const hostChat = page.getByRole("complementary", { name: "Chat" });
    await hostChat.getByRole("combobox", { name: "Message everyone" }).fill("Welcome, agenda is in the doc");
    await hostChat.getByRole("combobox", { name: "Message everyone" }).press("Enter");

    // The guest gets a toast and an unread count, then opens the chat from the toast.
    await expect(guest.getByText("Sara Ahmed: Welcome, agenda is in the doc")).toBeVisible();
    await guest.getByRole("button", { name: "Open chat" }).click();
    const guestChat = guest.getByRole("complementary", { name: "Chat" });
    await expect(guestChat.getByText("Welcome, agenda is in the doc")).toBeVisible();
    await guestChat.getByRole("combobox", { name: "Message everyone" }).fill("Thanks!");
    await guestChat.getByRole("combobox", { name: "Message everyone" }).press("Enter");
    await expect(hostChat.getByText("Thanks!")).toBeVisible();
    await expect(hostChat.getByText("Guest", { exact: true })).toBeVisible();

    // Host limits chat: the guest's composer is replaced right away; the server refuses posts too.
    const dialog = await meetingSettings(page);
    await setSwitch(page, "Let participants chat", false);
    await dialog.getByRole("button", { name: "Done" }).click();
    await expect(guestChat.getByText("The host has limited chat to hosts and co-hosts.")).toBeVisible();
    await expect(composer(guest, "Message everyone")).toHaveCount(0);

    // After the call the host finds the chat in the workspace, and it survives a reload.
    await page.getByRole("button", { name: "Leave" }).click();
    await page.getByRole("link", { name: "Open meeting chat" }).click();
    await page.reload();
    await expect(messages(page).getByText("Welcome, agenda is in the doc")).toBeVisible();
    await expect(messages(page).getByText("Thanks!")).toBeVisible();
    await guest.context().close();
  });
});
