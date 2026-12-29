import { expect, test } from "../support/fixtures";

// Smoke-visits the main authenticated routes. Mostly valuable against the nginx image,
// where the auto `cspGuard` fixture fails the test on any Content-Security-Policy violation.
const routes = ["/home", "/explore", "/notifications", "/messages", "/bookmarks"];

test.describe("Navigation smoke", () => {
  for (const route of routes) {
    test(`renders ${route}`, async ({ page }) => {
      const response = await page.goto(route);
      expect(response?.status()).toBe(200);
      await expect(page.getByRole("main").first()).toBeVisible();
      // Not "networkidle": the realtime SSE stream keeps a request open forever.
      await page.waitForLoadState("load");
      await expect(page.getByRole("main").first()).not.toBeEmpty();
    });
  }

  test("opens the default home feed from a signed-in root visit", async ({ page, homePage }) => {
    await page.goto("/?feed=following");
    await expect(page).toHaveURL(/\/home$/);
    await homePage.expectLoaded();
    await expect(page.getByRole("tab", { name: "For you", selected: true })).toBeVisible();
  });

  test("renders the profile page", async ({ page, account }) => {
    await page.goto(`/${account.handler}`);
    await expect(page.getByText(`@${account.handler}`).first()).toBeVisible();
  });

  test("opens the composer dialog", async ({ page, homePage }) => {
    await homePage.goto();
    await homePage.expectLoaded();
    await page.keyboard.press("n");
    const dialog = page.getByRole("dialog");
    await expect(dialog).toBeVisible();
    await expect(dialog.getByLabel("Post content")).toBeVisible();
  });

  test("downloads the emoji picker only when it is opened", async ({ page, homePage }) => {
    const emojiFiles: string[] = [];
    page.on("request", (request) => {
      if (/\/assets\/emoji-/.test(request.url())) emojiFiles.push(request.url());
    });
    await homePage.goto();
    await homePage.expectLoaded();
    expect(emojiFiles).toEqual([]);

    await page.keyboard.press("n");
    const dialog = page.getByRole("dialog").first();
    await dialog.getByRole("button", { name: "Add emoji" }).click();
    const picker = page.locator("em-emoji-picker");
    await picker.getByRole("button", { name: "\u{1F600}" }).first().click();
    await expect(dialog.getByLabel("Post content")).toHaveValue("\u{1F600}");
    expect(emojiFiles.length).toBeGreaterThan(0);
  });
});
