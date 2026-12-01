import { createPostViaApi } from "../support/api";
import { expect, test } from "../support/fixtures";

test.describe("Bookmark and edit", () => {
  test("a user can bookmark and edit their post", async ({
    page,
    account,
    postPage,
  }) => {
    const content = `e2e bookmark edit ${Date.now()}`;
    const { id } = await createPostViaApi(account, content);

    await postPage.goto(account.handler, id);
    await expect(postPage.focalPost.getByText(content)).toBeVisible();

    const bookmark = postPage.bookmarkButton();
    await bookmark.click();
    await expect(bookmark).toHaveAttribute("aria-pressed", "true");

    await page.goto("/bookmarks");
    await expect(page.getByText(content)).toBeVisible();

    await postPage.goto(account.handler, id);
    const updated = `${content} — edited`;
    await postPage.edit(updated);
    await expect(page.getByText(updated).first()).toBeVisible();
  });
});
