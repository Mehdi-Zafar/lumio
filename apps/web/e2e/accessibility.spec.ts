import AxeBuilder from "@axe-core/playwright";
import { expect, test, type Page } from "@playwright/test";
import { composer, hostNewMeeting, joinAsGuest, joinFromPreJoin, messages, moreMenu, newAccount, openDmWith, signUp, tile } from "./helpers";

/** WCAG 2.2 AA, as far as a program can check it, on every kind of screen in both themes. */

const RULES = ["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "wcag22aa"];

/** Collects problems instead of stopping at the first, so one run lists them all. */
function auditor() {
  const problems: string[] = [];
  async function audit(page: Page, screen: string): Promise<void> {
    for (const theme of ["light", "dark"] as const) {
      await page.emulateMedia({ colorScheme: theme, reducedMotion: "reduce" });
      await expect(page.locator("html")).toHaveAttribute("data-theme", theme);
      // Colors fade between themes; a color caught halfway has the wrong contrast.
      await page.evaluate(async () => {
        await new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve)));
        const finite = document.getAnimations().filter((animation) => animation.effect?.getComputedTiming().iterations !== Infinity);
        await Promise.allSettled(finite.map((animation) => animation.finished));
      });
      // Only colors differ between the themes, so the second pass checks just those.
      const builder = new AxeBuilder({ page });
      const { violations } = await (theme === "light" ? builder.withTags(RULES) : builder.withRules(["color-contrast"])).analyze();
      for (const { id, nodes } of violations) {
        for (const node of nodes) {
          problems.push(`${screen} (${theme}) ${id}: ${node.target.join(" ")}\n    ${(node.failureSummary ?? "").split("\n").slice(1, 3).join(" ").trim()}`);
        }
      }
    }
  }
  return { audit, finish: () => expect(problems.join("\n"), `${problems.length} accessibility problems`).toBe("") };
}

test("signed-out screens are accessible", async ({ page }) => {
  test.setTimeout(120_000);
  const { audit, finish } = auditor();
  for (const path of ["/", "/sign-in", "/sign-up"]) {
    await page.goto(path);
    await expect(page.getByRole("heading").first()).toBeVisible();
    await audit(page, path);
  }
  await page.goto("/m/abc-defg-hij");
  await expect(page.getByRole("heading").first()).toBeVisible();
  await audit(page, "unknown meeting");
  finish();
});

test("home, chat and dialogs are accessible", async ({ page, browser }) => {
  test.setTimeout(150_000);
  const { audit, finish } = auditor();
  const { page: other, email } = await newAccount(browser, "Omar Khan");
  await signUp(page, "Sara Ahmed");
  await audit(page, "home");
  for (const [button, dialog] of [
    ["Schedule", "Schedule a meeting"],
    ["Customize", "Customize Lumio"],
  ] as const) {
    await page.getByRole("button", { name: button }).click();
    await expect(page.getByRole("dialog", { name: dialog })).toBeVisible();
    await audit(page, dialog);
    await page.keyboard.press("Escape");
    await expect(page.getByRole("dialog")).toHaveCount(0);
  }
  await openDmWith(page, email, "Omar Khan");
  await composer(page).fill("Hello **Omar**, see `notes.md`");
  await composer(page).press("Enter");
  await expect(messages(page)).toContainText("Hello Omar");
  await audit(page, "conversation");
  await page.goto("/chat/contacts");
  await expect(page.getByRole("button", { name: "Message Omar Khan" })).toBeVisible();
  await audit(page, "contacts");
  await page.goto("/chat/search");
  await audit(page, "search");
  await other.context().close();
  finish();
});

test("pre-join, the call, its settings and the meeting page are accessible", async ({ page, browser }) => {
  test.setTimeout(240_000);
  const { audit, finish } = auditor();
  const code = await hostNewMeeting(page, "Sara Ahmed");
  await expect(page.getByText("Network check passed")).toBeVisible({ timeout: 20_000 });
  await audit(page, "pre-join");
  await joinFromPreJoin(page);
  const guest = await joinAsGuest(browser, code, "Hina Noor");
  await expect(tile(page, "Hina Noor")).toBeVisible();
  await audit(page, "call");
  await guest.context().close();
  await page.keyboard.press("Control+k");
  await expect(page.getByRole("option").first()).toBeVisible();
  await audit(page, "command palette");
  await page.keyboard.press("Escape");
  await moreMenu(page, "Meeting settings");
  await expect(page.getByRole("dialog", { name: "Meeting settings" })).toBeVisible();
  await audit(page, "meeting settings");
  await page.keyboard.press("Escape");
  await moreMenu(page, "End meeting for everyone");
  await page.getByRole("link", { name: "Open meeting page" }).click();
  await expect(page).toHaveURL(/\/recap\//);
  await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
  await audit(page, "meeting page");
  finish();
});

test("the panels of a call are accessible", async ({ page }) => {
  test.setTimeout(240_000);
  const { audit, finish } = auditor();
  await hostNewMeeting(page, "Sara Ahmed");
  await joinFromPreJoin(page);
  for (const panel of ["Chat", "People", "Notes", "Polls & Q&A", "Agenda", "Outcomes"]) {
    await page.keyboard.press("Control+k");
    const search = page.getByRole("combobox", { name: "Search commands" });
    await search.fill(`open ${panel}`);
    await search.press("Enter");
    await expect(page.getByRole("complementary", { name: panel })).toBeVisible();
    await audit(page, `${panel} panel`);
  }
  finish();
});
