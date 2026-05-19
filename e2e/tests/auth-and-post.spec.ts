import { expect, test } from "@playwright/test";

test.describe("Sign in -> post -> like -> reply", () => {
  test("happy path with the demo account", async ({ page }) => {
    await page.goto("/login");
    await page.getByLabel("Email").fill("demo@example.com");
    await page.getByLabel("Password").fill("123456789");
    await page.getByRole("button", { name: /^sign in$/i }).click();

    await page.waitForURL("**/home");
    await expect(page.getByText("For you")).toBeVisible();

    const content = `Playwright e2e ${Date.now()}`;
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
    await article.getByRole("button", { name: /^like/i }).click();

    await page.getByPlaceholder("Post your reply").fill(`reply ${Date.now()}`);
    await page.getByRole("button", { name: /^post$/i }).last().click();
  });
});
