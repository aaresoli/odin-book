import { registerAccount, storageStateFor, withApi } from "../support/api";
import { expect, test } from "../support/fixtures";
import { HomePage, LoginPage, SettingsPage } from "../support/pages";

test.describe("Password change", () => {
  test("changing the password keeps this session and signs out every other one", async ({
    browser,
  }) => {
    // A dedicated account: the change revokes every existing token for it.
    const account = await registerAccount("pwd");
    const newPassword = "e2e-Changed-456";
    const first = await browser.newContext({ storageState: storageStateFor(account) });
    const second = await browser.newContext({ storageState: storageStateFor(account) });
    try {
      const page = await first.newPage();
      const otherPage = await second.newPage();
      const otherHome = new HomePage(otherPage);
      await otherHome.goto();
      await otherHome.expectLoaded();

      const settings = new SettingsPage(page);
      await settings.goto();
      await settings.changePassword(account.password, newPassword);
      await expect(page.getByText("Password changed")).toBeVisible();

      // This tab got a fresh token and stays signed in.
      const home = new HomePage(page);
      await home.goto();
      await home.expectLoaded();

      // The other session's token is revoked: its next request bounces it to /login.
      await otherPage.reload();
      await otherPage.waitForURL(/\/login/);

      // The old token is dead server-side too, and the new password works.
      await withApi(account, async (api) => {
        expect((await api.get("/api/auth/me")).status()).toBe(401);
      });
      const login = new LoginPage(otherPage);
      await login.signIn(account.email, newPassword);
      await otherHome.expectLoaded();
    } finally {
      await first.close();
      await second.close();
    }
  });
});
