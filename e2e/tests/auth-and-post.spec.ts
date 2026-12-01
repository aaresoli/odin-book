import { emptyState, expect, test } from "../support/fixtures";

test.describe("Sign in -> post -> like -> reply", () => {
  // The only spec that logs in through the UI; everything else starts authenticated.
  test.use({ storageState: emptyState });

  test("a registered user signs in, posts, likes and replies", async ({
    page,
    account,
    loginPage,
    homePage,
    postPage,
  }) => {
    await loginPage.goto();
    await loginPage.signIn(account.email, account.password);
    await homePage.expectLoaded();

    const content = `Playwright e2e ${Date.now()}`;
    const postId = await homePage.composer().publish(content);

    await postPage.goto(account.handler, postId);
    await expect(postPage.focalPost.getByText(content)).toBeVisible();

    const like = postPage.likeButton();
    await expect(like).toHaveAttribute("aria-pressed", "false");
    await like.click();
    await expect(like).toHaveAttribute("aria-pressed", "true");
    await expect(like).toHaveAccessibleName(/\b1 like/i);

    const reply = `reply ${Date.now()}`;
    await postPage.replyComposer().publish(reply);
    await expect(page.getByText(reply).first()).toBeVisible();
  });
});
