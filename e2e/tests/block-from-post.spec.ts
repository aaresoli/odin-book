import { createPostViaApi, registerAccount } from "../support/api";
import { expect, test } from "../support/fixtures";

test.describe("Block from a post's menu", () => {
  test("removes the author's posts from the feed and keeps focus on the page", async ({ page, homePage, postPage }) => {
    const other = await registerAccount("bpm");
    const content = `feed post by the account about to be blocked ${Date.now()}`;
    await createPostViaApi(other, content);

    await homePage.goto();
    const card = page.getByRole("article").filter({ hasText: content });
    await expect(card).toBeVisible();

    await postPage.blockAuthor(other.handler, card);
    await expect(page.getByText(`Blocked @${other.handler}`)).toBeVisible();
    await expect(card).toBeHidden();
    await expect(page.getByRole("main")).toBeFocused();
    expect(new URL(page.url()).pathname).toBe("/home");
  });

  test("leaves the post's own page", async ({ page, homePage, postPage }) => {
    const other = await registerAccount("bpp");
    const content = `thread by the account about to be blocked ${Date.now()}`;
    const { id } = await createPostViaApi(other, content);

    await homePage.goto();
    await postPage.permalink(page.getByRole("main"), other.handler, id).first().click();
    await page.waitForURL(`**/${other.handler}/status/${id}`);
    await expect(postPage.focalPost).toContainText(content);

    await postPage.blockAuthor(other.handler);
    await page.waitForURL("**/home");
    await expect(page.getByText(`Blocked @${other.handler}`)).toBeVisible();
    await expect(page.getByText(content)).toBeHidden();
    await expect(page.getByRole("main")).toBeFocused();
    // The only toast is the confirmation: the page being left doesn't report its post as missing.
    await expect(page.locator("[data-sonner-toast]")).toHaveCount(1);
  });
});
