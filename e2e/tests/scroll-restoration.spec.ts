import { createPostViaApi } from "../support/api";
import { expect, test } from "../support/fixtures";

test.describe("Scroll restoration", () => {
  test("back returns to where the list was left; new pages start at the top", async ({ page, account }) => {
    const stamp = Date.now();
    for (let i = 0; i < 14; i += 1) await createPostViaApi(account, `e2e scroll ${stamp} #${i}`);

    await page.goto(`/${account.handler}`);
    await expect(page.getByText(`e2e scroll ${stamp} #0`)).toBeVisible();
    await page.mouse.wheel(0, 700);
    await expect.poll(() => page.evaluate(() => window.scrollY)).toBeGreaterThan(400);
    const listY = await page.evaluate(() => window.scrollY);

    const target = page.getByText(`e2e scroll ${stamp} #3`);
    await target.scrollIntoViewIfNeeded();
    const scrolledY = await page.evaluate(() => window.scrollY);
    await target.click();
    await page.waitForURL(/\/status\//);
    await expect.poll(() => page.evaluate(() => window.scrollY)).toBe(0);

    await page.goBack();
    await page.waitForURL(new RegExp(`/${account.handler}$`));
    await expect
      .poll(() => page.evaluate(() => Math.round(window.scrollY)))
      .toBeGreaterThanOrEqual(Math.min(listY, scrolledY) - 2);
    await expect(target).toBeInViewport();
  });
});
