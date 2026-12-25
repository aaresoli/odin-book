import { expect, test } from "@playwright/test";

test.describe("Messages", () => {
  test("demo user can send a DM", async ({ page }) => {
    await page.goto("/login");
    await page.getByLabel("Email").fill("demo@example.com");
    await page.getByLabel("Password").fill("123456789");
    await page.getByRole("button", { name: /^sign in$/i }).click();

    await page.waitForURL("**/home");
    await page.goto("/messages");

    await expect(page.locator("header").filter({ hasText: /^Messages$/ })).toBeVisible();

    const input = page.getByLabel("Message text");
    await expect(input).toBeEnabled({ timeout: 15_000 });
    const content = `e2e hello ${Date.now()}`;
    await input.fill(content);
    await page.getByRole("button", { name: /send message/i }).click();

    await expect(page.getByText(content)).toBeVisible();
  });

  test("mobile navigation opens a thread and returns to the list", async ({
    page,
  }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await page.goto("/login");
    await page.getByLabel("Email").fill("demo@example.com");
    await page.getByLabel("Password").fill("123456789");
    await page.getByRole("button", { name: /^sign in$/i }).click();

    await page.waitForURL("**/home");
    await page.goto("/messages");

    const list = page.getByRole("region", { name: "Conversation list" });
    await expect(list).toBeVisible();
    await expect(page.getByLabel("Message text")).toBeHidden();

    await page
      .getByRole("button", { name: /conversation with/i })
      .first()
      .click();
    await expect(page.getByLabel("Message text")).toBeVisible();
    await page.getByRole("button", { name: "Back to conversations" }).click();

    await expect(list).toBeVisible();
    await expect(page.getByLabel("Message text")).toBeHidden();
  });
});
