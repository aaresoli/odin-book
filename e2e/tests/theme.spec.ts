import type { Page } from "@playwright/test";
import { expect, test } from "../support/fixtures";
import { SettingsPage } from "../support/pages";

const DARK = "rgb(0, 0, 0)";
const LIGHT = "rgb(255, 255, 255)";

const background = (page: Page) => page.evaluate(() => getComputedStyle(document.body).backgroundColor);
/** The browser UI colour: the first theme-color whose media query matches. */
const themeColor = (page: Page) =>
  page.evaluate(
    () =>
      [...document.querySelectorAll<HTMLMetaElement>('meta[name="theme-color"]')].find(
        (meta) => !meta.media || matchMedia(meta.media).matches,
      )?.content,
  );

// The auto `cspGuard` fixture also fails these tests on any Content-Security-Policy violation.
test.describe("Theme", () => {
  test("System follows the device, live", async ({ page, homePage }) => {
    await page.emulateMedia({ colorScheme: "dark" });
    await homePage.goto();
    await homePage.expectLoaded();
    expect(await background(page)).toBe(DARK);
    expect(await themeColor(page)).toBe("#000000");
    await page.emulateMedia({ colorScheme: "light" });
    await expect.poll(() => background(page)).toBe(LIGHT);
    expect(await themeColor(page)).toBe("#ffffff");
    await expect(page.locator("html")).not.toHaveAttribute("data-theme");
  });

  test("a choice beats the device, survives a reload without a flash, and reaches other tabs", async ({
    page,
    context,
  }) => {
    await page.emulateMedia({ colorScheme: "dark" });
    const settings = new SettingsPage(page);
    await settings.goto();
    const otherTab = await context.newPage();
    await otherTab.emulateMedia({ colorScheme: "dark" });
    await new SettingsPage(otherTab).goto();

    await settings.chooseTheme("Light");
    await expect.poll(() => background(page)).toBe(LIGHT);
    await expect(settings.theme("Light")).toBeChecked();
    await expect.poll(() => background(otherTab)).toBe(LIGHT);
    await expect(new SettingsPage(otherTab).theme("Light")).toBeChecked();
    await otherTab.close();

    // The theme has to be there when <body> starts: nothing can have been painted before that.
    await page.addInitScript(() => {
      const seen: { theme?: string; paints: number }[] = [];
      Object.assign(window, { seenAtBody: seen });
      new MutationObserver((_, observer) => {
        if (!document.body) return;
        observer.disconnect();
        seen.push({
          theme: document.documentElement.dataset.theme,
          paints: performance.getEntriesByType("paint").length,
        });
      }).observe(document, { childList: true, subtree: true });
    });
    await page.reload();
    await expect(settings.theme("Light")).toBeChecked();
    expect(await page.evaluate(() => (window as unknown as { seenAtBody: unknown }).seenAtBody)).toEqual([
      { theme: "light", paints: 0 },
    ]);
    expect(await background(page)).toBe(LIGHT);
    expect(await themeColor(page)).toBe("#ffffff");

    await settings.chooseTheme("System");
    await expect.poll(() => background(page)).toBe(DARK);
    expect(await themeColor(page)).toBe("#000000");
  });
});
