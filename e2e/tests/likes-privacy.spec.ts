import { createPostViaApi, likeViaApi, registerAccount, storageStateFor, withApi } from "../support/api";
import { expect, test } from "../support/fixtures";
import { ProfilePage } from "../support/pages";

test.describe("Likes privacy", () => {
  test("only the owner can see their likes", async ({ browser, page, account }) => {
    const author = await registerAccount("lka");
    const content = `post liked privately ${Date.now()}`;
    const { id } = await createPostViaApi(author, content);
    await likeViaApi(account, id);

    // The owner sees the Likes tab and the liked post.
    const own = new ProfilePage(page);
    await own.goto(account.handler, "likes");
    await expect(own.tab("Likes")).toHaveAttribute("aria-selected", "true");
    await expect(page.getByText(content)).toBeVisible();

    // Anyone else: no tab, and the URL falls back to the profile's posts.
    const visitor = await browser.newContext({ storageState: storageStateFor(author) });
    try {
      const visitorPage = await visitor.newPage();
      const theirs = new ProfilePage(visitorPage);
      await theirs.goto(account.handler, "likes");
      await visitorPage.waitForURL((url) => url.pathname === `/${account.handler}`);
      await expect(theirs.tab("Posts")).toBeVisible();
      await expect(theirs.tab("Likes")).toHaveCount(0);
    } finally {
      await visitor.close();
    }

    await withApi(author, async (api) => {
      const res = await api.get(`/api/post/user/${account.handler}`, { params: { tab: "likes" } });
      expect(res.status()).toBe(403);
      expect(((await res.json()) as { code: string }).code).toBe("likes_private");
    });
  });
});
