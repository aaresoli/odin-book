import {
  createPostViaApi,
  followViaApi,
  likeViaApi,
  registerAccount,
  storageStateFor,
  withApi,
} from "../support/api";
import { expect, test } from "../support/fixtures";
import { AppNav, HomePage, NotificationsPage } from "../support/pages";

test.describe("Notifications", () => {
  test("the unread badge updates live and clears once notifications are viewed", async ({
    browser,
  }) => {
    // A dedicated recipient, so the unread count is exact.
    const [me, fan] = await Promise.all([registerAccount("ntf"), registerAccount("fan")]);
    const { id } = await createPostViaApi(me, `notify me ${Date.now()}`);
    await followViaApi(fan, me);

    const context = await browser.newContext({ storageState: storageStateFor(me) });
    try {
      const page = await context.newPage();
      const nav = new AppNav(page);
      const home = new HomePage(page);
      await home.goto();
      await home.expectLoaded();
      await nav.expectUnread("Notifications", 1);

      // A like arrives over the realtime stream while the page is open.
      await likeViaApi(fan, id);
      await nav.expectUnread("Notifications", 2);

      const notifications = new NotificationsPage(page);
      await nav.link("Notifications").click();
      await expect(notifications.list.getByText(fan.username)).toHaveCount(2);
      // Viewing the page reads everything.
      await nav.expectUnread("Notifications", 0);
      await expect(notifications.markAllRead).toBeDisabled();

      await page.reload();
      await nav.expectUnread("Notifications", 0);
      await withApi(me, async (api) => {
        const res = await api.get("/api/user/notifications/unread-count");
        expect(await res.json()).toEqual({ count: 0 });
      });
    } finally {
      await context.close();
    }
  });
});
