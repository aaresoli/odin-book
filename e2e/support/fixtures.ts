import {
  test as base,
  expect,
  type BrowserContext,
  type BrowserContextOptions,
  type ConsoleMessage,
} from "@playwright/test";
import { registerAccount, storageStateFor, type TestAccount } from "./api";
import { HomePage, LoginPage, MessagesPage, PostPage } from "./pages";

type TestFixtures = {
  loginPage: LoginPage;
  homePage: HomePage;
  postPage: PostPage;
  messagesPage: MessagesPage;
  /** Fails the test if the page reported any Content-Security-Policy violation. */
  cspGuard: void;
  /**
   * Opens an extra browser context (e.g. a second user) with the same CSP guard; contexts are
   * closed automatically after the test.
   */
  newContext: (options?: BrowserContextOptions) => Promise<BrowserContext>;
};

const isCspViolation = (msg: ConsoleMessage) => msg.type() === "error" && /Content Security Policy/i.test(msg.text());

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
        if (isCspViolation(msg)) violations.push(msg.text());
      });
      await use();
      expect(violations, "Content-Security-Policy violations").toEqual([]);
    },
    { auto: true },
  ],
  newContext: async ({ browser }, use) => {
    const contexts: BrowserContext[] = [];
    const violations: string[] = [];
    await use(async (options) => {
      const context = await browser.newContext(options);
      context.on("console", (msg) => {
        if (isCspViolation(msg)) violations.push(msg.text());
      });
      contexts.push(context);
      return context;
    });
    await Promise.all(contexts.map((context) => context.close().catch(() => undefined)));
    expect(violations, "Content-Security-Policy violations (extra contexts)").toEqual([]);
  },
});

export const emptyState = { cookies: [], origins: [] };

export { expect };
