import { expect, test, type Page } from "@playwright/test";

async function cssVar(page: Page, name: string): Promise<string> {
  return page.evaluate((variable) => {
    const value = getComputedStyle(document.documentElement).getPropertyValue(variable).trim();
    const probe = document.createElement("span");
    probe.style.color = value;
    document.body.appendChild(probe);
    const rgb = getComputedStyle(probe).color;
    probe.remove();
    return rgb;
  }, name);
}

const rgb = (hex: string) => {
  const n = Number.parseInt(hex.slice(1), 16);
  return `rgb(${(n >> 16) & 255}, ${(n >> 8) & 255}, ${n & 255})`;
};

test.describe("theming", () => {
  test("System is the default and follows the OS live", async ({ page }) => {
    await page.emulateMedia({ colorScheme: "dark" });
    await page.goto("/styleguide");
    await expect(page.locator("html")).toHaveAttribute("data-theme", "dark");
    await expect(page.getByRole("radio", { name: "System" })).toHaveAttribute("aria-checked", "true");
    expect(await cssVar(page, "--bg")).toBe(rgb("#0E1116"));

    await page.emulateMedia({ colorScheme: "light" });
    await expect(page.locator("html")).toHaveAttribute("data-theme", "light");
    expect(await cssVar(page, "--bg")).toBe(rgb("#F4F6F9"));
  });

  test("dark and light tokens match DESIGN.md in the browser", async ({ page }) => {
    await page.goto("/styleguide");
    await page.getByRole("radio", { name: "Dark" }).click();
    expect(await cssVar(page, "--surface")).toBe(rgb("#171B22"));
    expect(await cssVar(page, "--accent-text")).toBe(rgb("#FFB547"));
    expect(await cssVar(page, "--teal")).toBe(rgb("#3DD6C6"));

    await page.getByRole("radio", { name: "Light" }).click();
    expect(await cssVar(page, "--surface")).toBe(rgb("#FFFFFF"));
    expect(await cssVar(page, "--accent-text")).toBe(rgb("#8A5200"));
    expect(await cssVar(page, "--teal")).toBe(rgb("#0B6F66"));
  });

  test("a stored theme applies before the app mounts (no flash)", async ({ page }) => {
    await page.emulateMedia({ colorScheme: "light" });
    await page.addInitScript(() => localStorage.setItem("lumio.theme", "dark"));
    // Record the theme at the very first DOMContentLoaded, before React renders anything.
    await page.addInitScript(() => {
      document.addEventListener("DOMContentLoaded", () => {
        (window as unknown as { firstTheme?: string }).firstTheme = document.documentElement.dataset.theme;
      });
    });
    await page.goto("/");
    const firstTheme = await page.evaluate(() => (window as unknown as { firstTheme?: string }).firstTheme);
    expect(firstTheme).toBe("dark");
    await expect(page.getByRole("radio", { name: "Dark" })).toHaveAttribute("aria-checked", "true");
  });
});
