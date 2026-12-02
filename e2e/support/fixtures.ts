import { test as base, expect } from "@playwright/test";
import { registerAccount, storageStateFor, type TestAccount } from "./api";
import { HomePage, LoginPage, MessagesPage, PostPage } from "./pages";

type TestFixtures = {
  loginPage: LoginPage;
  homePage: HomePage;
  postPage: PostPage;
  messagesPage: MessagesPage;
  /** Fails the test if the page reported any Content-Security-Policy violation. */
  cspGuard: void;
};

type WorkerFixtures = {
  /** A fresh user registered through the API, shared by the tests of one worker. */
  account: TestAccount;
};

/**
 * Default `test`: the browser context starts logged in as `account` (JWT written to
 * localStorage through `storageState`), so no spec logs in through the UI except the
 * dedicated login test, which uses `test.use({ storageState: emptyState })`.
 */
export const test = base.extend<TestFixtures, WorkerFixtures>({
  account: [
    // Playwright reads fixture dependencies from the destructuring pattern; `{}` means "none".
    // eslint-disable-next-line no-empty-pattern
    async ({}, use, workerInfo) => {
      await use(await registerAccount(`w${workerInfo.workerIndex}`));
    },
    { scope: "worker" },
  ],
  storageState: async ({ account }, use) => {
    await use(storageStateFor(account));
  },
  loginPage: async ({ page }, use) => use(new LoginPage(page)),
  homePage: async ({ page }, use) => use(new HomePage(page)),
  postPage: async ({ page }, use) => use(new PostPage(page)),
  messagesPage: async ({ page }, use) => use(new MessagesPage(page)),
  cspGuard: [
    async ({ page }, use) => {
      const violations: string[] = [];
      page.on("console", (msg) => {
        if (msg.type() === "error" && /Content Security Policy/i.test(msg.text())) {
          violations.push(msg.text());
        }
      });
      await use();
      expect(violations, "Content-Security-Policy violations").toEqual([]);
    },
    { auto: true },
  ],
});

export const emptyState = { cookies: [], origins: [] };

export { expect };
