import { createPostViaApi } from "../support/api";
import { expect, test } from "../support/fixtures";
import { HashtagPage } from "../support/pages";

test.describe("Hashtags", () => {
  test("a hashtag in a post links to its tag feed", async ({ page, account, postPage }) => {
    const tag = `E2eTag${Date.now().toString(36)}`;
    const content = `checking hashtag links #${tag} today`;
    const { id } = await createPostViaApi(account, content);

    await postPage.goto(account.handler, id);
    await postPage.focalPost.getByRole("link", { name: `#${tag}` }).click();

    // Tags are case-insensitive: the feed lives at the lowercase tag.
    await page.waitForURL(`**/tag/${tag.toLowerCase()}`);
    await expect(new HashtagPage(page).heading(tag.toLowerCase())).toBeVisible();
    const card = page.getByRole("article").filter({ hasText: "checking hashtag links" });
    await expect(card).toHaveCount(1);

    // …and the card leads back to the post.
    await postPage.permalink(card, account.handler, id).first().click();
    await page.waitForURL(`**/${account.handler}/status/${id}`);
    await expect(postPage.focalPost).toContainText(content);
  });
});
