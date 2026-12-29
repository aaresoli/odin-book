import { registerAccount, sendMessageViaApi } from "../support/api";
import { expect, test } from "../support/fixtures";
import { AppNav, HomePage, MessagesPage } from "../support/pages";

test.use({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true });

test.describe("Mobile viewport", () => {
  test("home, the bottom tab bar and the full-screen composer work on a phone", async ({ page }) => {
    const home = new HomePage(page);
    const nav = new AppNav(page);
    await home.goto();
    await home.expectLoaded();

    // Bottom tab bar instead of the sidebar, and no horizontal scrolling.
    await expect(nav.link("Home")).toBeVisible();
    await expect(nav.link("Messages")).toBeVisible();
    const overflow = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
    expect(overflow).toBeLessThanOrEqual(0);

    // From Explore, the floating button opens the composer full screen.
    await nav.link("Explore").click();
    await page.waitForURL("**/explore");
    await nav.newPostButton().click();
    const dialog = nav.composerDialog();
    await expect(dialog.getByLabel("Post content")).toBeVisible();
    const box = await dialog.boundingBox();
    expect(box?.width).toBe(390);
    await page.keyboard.press("Escape");
    await expect(dialog).toBeHidden();

    await nav.link("Messages").click();
    await new MessagesPage(page).goto();
    await expect(page).toHaveURL(/\/messages$/);
  });

  test("a confirmation dialog fits the screen with equal margins", async ({ page }) => {
    const nav = new AppNav(page);
    await page.goto("/explore");
    await nav.newPostButton().click();
    const dialog = nav.composerDialog();
    await dialog.getByLabel("Post content").fill("unfinished");
    await page.keyboard.press("Escape");
    const confirm = page.getByRole("alertdialog", { name: "Discard post?" });
    await expect(confirm).toBeVisible();
    // Polled: the dialog scales up while it opens.
    await expect
      .poll(async () => {
        const box = await confirm.boundingBox();
        return box && { left: Math.round(box.x), right: Math.round(390 - box.x - box.width) };
      })
      .toEqual({ left: 12, right: 12 });
  });

  test("a conversation opens from the inbox and goes back to it", async ({ account, page }) => {
    const partner = await registerAccount("mobiledm");
    await sendMessageViaApi(partner, account, `hi from ${partner.handler}`);
    const messages = new MessagesPage(page);
    await messages.goto();
    await expect(messages.input).toBeHidden();
    await messages.open(partner.username);
    await expect(messages.input).toBeVisible();
    await page.getByLabel("Back to messages").click();
    await expect(page).toHaveURL(/\/messages$/);
    await expect(messages.conversationWith(partner.username)).toBeVisible();
  });
});
