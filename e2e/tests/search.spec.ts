import { createPostViaApi } from "../support/api";
import { expect, test } from "../support/fixtures";
import { ExplorePage } from "../support/pages";

test.describe("Search", () => {
  test("finds matching posts in Explore, syncs URL query, and clears cleanly", async ({ page, account }) => {
    const token = `e2eq${Date.now().toString(36)}`;
    const matchText = `unique searchable post ${token} about Postgres`;
    const otherText = `unrelated post ${Date.now().toString(36)} about cooking`;
    await Promise.all([createPostViaApi(account, matchText), createPostViaApi(account, otherText)]);

    const explore = new ExplorePage(page);
    await explore.goto();
    await explore.searchInput.fill(token);

    await page.waitForURL(new RegExp(`[?&]q=${token}`));
    const articles = page.getByRole("article");
    await expect(articles.filter({ hasText: matchText })).toHaveCount(1);
    await expect(articles.filter({ hasText: otherText })).toHaveCount(0);

    await explore.clearButton.click();
    await page.waitForURL(/\/explore$/);
    await expect(page.getByRole("heading", { name: "Trends for you" })).toBeVisible();
  });
});
