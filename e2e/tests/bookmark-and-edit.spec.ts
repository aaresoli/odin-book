import { expect, test } from "@playwright/test";

test.describe("Bookmark and edit", () => {
  test("demo user can bookmark and edit a post", async ({ page }) => {
    await page.goto("/login");
    await page.getByLabel("Email").fill("demo@example.com");
    await page.getByLabel("Password").fill("123456789");
    await page.getByRole("button", { name: /^sign in$/i }).click();

    await page.waitForURL("**/home");

    const content = `e2e bookmark edit ${Date.now()}`;
    const composer = page.getByLabel("Post content").locator("xpath=ancestor::form");
    await composer.getByPlaceholder("What is happening?!").fill(content);
    const createResponsePromise = page.waitForResponse(
      (response) =>
        response.url().endsWith("/api/post") &&
        response.request().method() === "POST",
    );
    await composer.getByRole("button", { name: /^post$/i }).click();
    const createdPost = (await (await createResponsePromise).json()) as {
      id: string;
    };

    await page.goto(`/demo/status/${createdPost.id}`);
    await expect(page.getByText(content).first()).toBeVisible();

    const article = page.getByRole("article").first();
    await article.getByRole("button", { name: /^bookmark/i }).click();

    await page.goto("/bookmarks");
    await expect(page.getByText(content)).toBeVisible();

    await page.goto(`/demo/status/${createdPost.id}`);
    const postArticle = page.getByRole("article").first();
    await postArticle.getByRole("button", { name: "Post options" }).click();
    await page.getByRole("button", { name: "Edit" }).click();

    const updated = `${content} — edited`;
    await page.getByLabel("Edit post content").fill(updated);
    await page.getByRole("button", { name: /^save$/i }).click();

    await expect(page.getByText(updated).first()).toBeVisible();
  });
});
