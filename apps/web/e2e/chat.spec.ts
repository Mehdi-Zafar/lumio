import { expect, test } from "@playwright/test";
import { composer, messages, newAccount, openDmWith, signUp } from "./helpers";

// A real 2x2 PNG, so the browser can decode the uploaded image.
const PNG = Buffer.from(
  "89504e470d0a1a0a0000000d4948445200000002000000020802000000fdd49a730000001749444154789c63f8bfd5fdff567706db6bc76caf1d030036f207a98e3d4df60000000049454e44ae426082",
  "hex",
);

test.describe("phase 3: chat", () => {
  test.setTimeout(180_000);

  test("a DM with mentions, code, threads, reactions, files, typing and presence survives a reload", async ({ page, browser }) => {
    await signUp(page, "Sara Ahmed");
    const bilal = await newAccount(browser, "Bilal Khan");
    await openDmWith(page, bilal.email, "Bilal Khan");

    // Bilal has the app open, so Sara sees him online.
    await bilal.page.goto("/chat");
    await expect(page.getByTestId("conversation-header").getByText("Online", { exact: true })).toBeVisible();

    // Mention picked from the list, then a code block (Shift+Enter makes new lines).
    const box = composer(page, "Message Bilal Khan");
    await box.click();
    await page.keyboard.type("Hi @Bil");
    await expect(page.getByRole("option", { name: /Bilal Khan/ })).toBeVisible();
    await page.keyboard.press("Enter");
    await page.keyboard.type("can you check this?");
    await page.keyboard.press("Shift+Enter");
    await page.keyboard.type("```");
    await page.keyboard.press("Shift+Enter");
    await page.keyboard.type("const answer = 42;");
    await page.keyboard.press("Shift+Enter");
    await page.keyboard.type("```");
    await page.keyboard.press("Enter");
    await expect(messages(page).getByTestId("message")).toHaveCount(1);

    // Bilal: unread badge and a mention notification, live.
    const dmLink = bilal.page.getByRole("link", { name: "Sara Ahmed, 1 unread" });
    await expect(dmLink).toBeVisible();
    await expect(bilal.page.getByRole("button", { name: "Notifications, 1 unread" })).toBeVisible();
    await dmLink.click();
    const first = messages(bilal.page).getByTestId("message").first();
    await expect(first.getByTestId("mention")).toHaveText("@Bilal Khan");
    await expect(first.locator("pre code")).toHaveText("const answer = 42;");
    await expect(bilal.page.getByRole("link", { name: "Sara Ahmed", exact: true })).toBeVisible();

    // Typing indicator.
    await composer(bilal.page, "Message Sara Ahmed").pressSequentially("On i");
    await expect(page.getByText("Bilal is typing…")).toBeVisible();
    await composer(bilal.page, "Message Sara Ahmed").fill("");

    // Thread reply and reaction.
    await first.hover();
    await first.getByRole("button", { name: "Reply in thread" }).click();
    const thread = bilal.page.getByRole("complementary", { name: "Thread" });
    await thread.getByRole("combobox", { name: "Reply in thread" }).fill("On it");
    await thread.getByRole("combobox", { name: "Reply in thread" }).press("Enter");
    await expect(thread.getByRole("log", { name: "Thread replies" }).getByText("On it")).toBeVisible();
    await expect(page.getByRole("button", { name: "1 reply" })).toBeVisible();

    await first.hover();
    await first.getByRole("button", { name: "Add reaction" }).click();
    await bilal.page.getByRole("button", { name: "React 👍" }).click();
    await expect(page.getByRole("button", { name: "👍 1, from Bilal Khan" })).toBeVisible();

    // A file: uploaded, sent, and shown inline as an image on the other side.
    await page.getByTestId("file-input").setInputFiles({ name: "plan.png", mimeType: "image/png", buffer: PNG });
    await expect(page.getByRole("list", { name: "Attachments" }).getByText("plan.png")).toBeVisible();
    await expect(page.getByRole("button", { name: "Send message" })).toBeEnabled();
    await page.getByRole("button", { name: "Send message" }).click();
    const image = messages(bilal.page).getByRole("img", { name: "plan.png" });
    await expect(image).toBeVisible();
    await expect.poll(() => image.evaluate((element: HTMLImageElement) => element.naturalWidth)).toBe(2);

    // Everything is still there after a reload.
    await bilal.page.reload();
    await expect(messages(bilal.page).getByTestId("mention").first()).toHaveText("@Bilal Khan");
    await expect(messages(bilal.page).getByRole("img", { name: "plan.png" })).toBeVisible();
    await expect(messages(bilal.page).getByRole("button", { name: "1 reply" })).toBeVisible();
    await expect(messages(bilal.page).getByRole("button", { name: "👍 1, from You" })).toBeVisible();

    // Search finds the message and opens it highlighted.
    await bilal.page.getByRole("searchbox").fill("answer");
    await bilal.page.getByRole("searchbox").press("Enter");
    const result = bilal.page.getByTestId("search-result").first();
    await expect(result).toContainText("const answer = 42");
    await result.click();
    await expect(bilal.page.locator("li.ring-accent")).toContainText("can you check this?");

    // Closing Bilal's app shows him offline to Sara.
    await bilal.page.context().close();
    await expect(page.getByTestId("conversation-header").getByText("Offline", { exact: true })).toBeVisible({ timeout: 20_000 });
  });

  test("channels: create with a member, who sees it and its unread state live", async ({ page, browser }) => {
    await signUp(page, "Hina Noor");
    const daniyal = await newAccount(browser, "Daniyal Raza");
    await page.goto("/chat/contacts");
    await page.getByLabel("Add a contact by email").fill(daniyal.email);
    await page.getByRole("button", { name: "Add contact" }).click();
    await expect(page.getByTestId("contact")).toHaveCount(1);
    await daniyal.page.goto("/chat");

    const name = `launch-${Date.now()}`;
    await page.getByRole("button", { name: "New channel" }).click();
    const dialog = page.getByRole("dialog", { name: "New channel" });
    await dialog.getByLabel("Name").fill(name);
    await dialog.getByLabel("Topic (optional)").fill("Everything about the launch");
    await dialog.getByRole("checkbox", { name: /Daniyal Raza/ }).click();
    await dialog.getByRole("button", { name: "Create channel" }).click();
    await expect(page.getByRole("heading", { level: 1, name })).toBeVisible();

    // Added without reloading.
    await expect(daniyal.page.getByRole("link", { name: `#${name}` })).toBeVisible();
    await composer(page, `Message #${name}`).fill("Kick-off at **10am**");
    await composer(page, `Message #${name}`).press("Enter");
    const unread = daniyal.page.locator(`[data-testid="conversation-link"][data-unread]`).filter({ hasText: name });
    await expect(unread).toBeVisible();
    await unread.click();
    await expect(messages(daniyal.page).locator("strong")).toHaveText("10am");
    await expect(daniyal.page.locator(`[data-testid="conversation-link"][data-unread]`).filter({ hasText: name })).toHaveCount(0);
  });

  test("typing straight after picking a mention stays where it was typed, on a slow machine too", async ({ page, browser }) => {
    // Animation frames stretched out, as when the machine is busy.
    await page.addInitScript(() => {
      window.requestAnimationFrame = (callback) => window.setTimeout(() => callback(performance.now()), 600);
    });
    await signUp(page, "Sara Ahmed");
    const bilal = await newAccount(browser, "Bilal Khan");
    await openDmWith(page, bilal.email, "Bilal Khan");

    const box = composer(page, "Message Bilal Khan");
    await box.click();
    await page.keyboard.type("Hi @Bil");
    await expect(page.getByRole("option", { name: /Bilal Khan/ })).toBeVisible();
    await page.keyboard.press("Enter");
    await page.keyboard.type("can you check this?", { delay: 100 });
    await expect(box).toHaveValue("Hi @Bilal Khan can you check this?");
  });

  test("a message sent while the recipient is still subscribing shows as unread", async ({ page, browser }) => {
    await signUp(page, "Sara Ahmed");
    const bilal = await newAccount(browser, "Bilal Khan");
    await openDmWith(page, bilal.email, "Bilal Khan");

    // Bilal's subscriptions to conversations reach the server late, as they can when it is busy.
    await bilal.page.routeWebSocket(/\/ws$/, (socket) => {
      const server = socket.connectToServer();
      socket.onMessage((message) => {
        const text = String(message);
        if (text.includes('"subscribe"') && text.includes("conv:")) {
          setTimeout(() => server.send(message), 3000);
        } else {
          server.send(message);
        }
      });
    });
    await bilal.page.goto("/chat");
    await expect(bilal.page.getByRole("link", { name: "Sara Ahmed", exact: true })).toBeVisible();

    const box = composer(page, "Message Bilal Khan");
    await box.fill("Are you there?");
    await box.press("Enter");
    await expect(bilal.page.getByRole("link", { name: "Sara Ahmed, 1 unread" })).toBeVisible();
  });
});
