import { expect, test } from "@playwright/test";
import { composer, newAccount, signUp } from "./helpers";

test.describe("channel settings", () => {
  test.setTimeout(150_000);

  test("the person who runs a channel renames it, removes someone and archives it", async ({ page, browser }) => {
    await signUp(page, "Olive Owner");
    const member = await newAccount(browser, "Milo Member");
    const name = `ops-${Date.now().toString(36)}`;

    await page.goto("/chat");
    await page.getByRole("button", { name: "New channel" }).click();
    await page.getByRole("dialog", { name: "New channel" }).getByLabel("Name").fill(name);
    await page.getByRole("button", { name: "Create channel" }).click();
    await expect(page.getByRole("heading", { level: 1, name })).toBeVisible();

    await page.getByRole("button", { name: "Channel options" }).click();
    await page.getByRole("menuitem", { name: "Add people" }).click();
    await page.getByLabel("Or add by email").fill(member.email);
    await page.getByRole("button", { name: "Add", exact: true }).click();

    await member.page.goto("/chat");
    await member.page.getByRole("link", { name: new RegExp(`#${name}`) }).click();
    await expect(composer(member.page, `Message #${name}`)).toBeVisible();
    await member.page.getByRole("button", { name: "Channel options" }).click();
    await expect(member.page.getByRole("menuitem", { name: "Channel settings" })).toHaveCount(0);
    await member.page.keyboard.press("Escape");

    await page.getByRole("button", { name: "Channel options" }).click();
    await page.getByRole("menuitem", { name: "Channel settings" }).click();
    const dialog = page.getByRole("dialog", { name: "Channel settings" });
    await dialog.getByLabel("Channel name").fill(`${name}-renamed`);
    await dialog.getByRole("button", { name: "Save" }).click();
    await expect(member.page.getByRole("heading", { level: 1, name: `${name}-renamed` })).toBeVisible();

    await page.getByRole("button", { name: "Channel options" }).click();
    await page.getByRole("menuitem", { name: "Channel settings" }).click();
    await dialog.getByRole("button", { name: "Archive" }).click();
    await expect(member.page.getByText("This channel is archived.")).toBeVisible();

    await page.getByRole("button", { name: "Channel options" }).click();
    await page.getByRole("menuitem", { name: "Channel settings" }).click();
    await dialog.getByRole("button", { name: "Remove Milo Member" }).click();
    await expect(member.page.getByRole("link", { name: new RegExp(`#${name}`) })).toHaveCount(0);
  });
});
