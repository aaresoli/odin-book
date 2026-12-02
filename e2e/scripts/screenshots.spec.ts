import { fileURLToPath } from "node:url";
import { expect, test, type Browser, type Page } from "@playwright/test";
import { newApiContext, storageStateFor, type TestAccount } from "../support/api";
import { HomePage, MessagesPage, NotificationsPage, PostPage } from "../support/pages";

/**
 * README screenshots. Run with `npm run screenshots` (see screenshots.config.ts); every
 * capture uses the deterministic showcase seed (odin-book-backend/scripts/seed.ts).
 */
const OUT_DIR = fileURLToPath(new URL("../../docs/screenshots/", import.meta.url));
const DESKTOP = { width: 1440, height: 900 };
const MOBILE = { width: 390, height: 844 };

/** Seeded accounts: the read-only demo account and a persona that "types" in the DM shot. */
const DEMO = { email: "demo@example.com", password: "123456789" };
const MAYA = { email: "maya_codes@example.com", password: "password123", handler: "maya_codes" };
const SHOWCASE_POST = "Shipped a proper focus ring";
const DEMO_HANDLE = "demo";
const DEMO_POST = "Hello Odin Book!";

async function login(credentials: { email: string; password: string }): Promise<TestAccount> {
  const api = await newApiContext();
  try {
    const res = await api.post("/api/auth/login", { data: credentials });
    expect(res.status(), "login failed: is the API running against the seeded demo database?").toBe(200);
    const { token, user } = (await res.json()) as { token: string; user: TestAccount };
    return { ...user, password: credentials.password, token };
  } finally {
    await api.dispose();
  }
}

async function findPostId(account: TestAccount, handler: string, prefix: string): Promise<string> {
  const api = await newApiContext(account.token);
  try {
    const res = await api.get(`/api/post/user/${handler}`, { params: { tab: "posts", limit: 50 } });
    const { posts } = (await res.json()) as { posts: { id: string; content: string | null; repostedBy: unknown }[] };
    const post = posts.find((p) => !p.repostedBy && p.content?.startsWith(prefix));
    if (!post) throw new Error(`Seeded post "${prefix}…" not found: re-seed the database`);
    return post.id;
  } finally {
    await api.dispose();
  }
}

/** Waits until fonts and every image in the viewport have loaded, then lets layout settle. */
async function settle(page: Page) {
  await page.evaluate(() => document.fonts.ready);
  await page.waitForFunction(() =>
    Array.from(document.images)
      .filter((img) => {
        const rect = img.getBoundingClientRect();
        return rect.bottom > 0 && rect.top < window.innerHeight && rect.width > 0;
      })
      .every((img) => img.complete && img.naturalWidth > 0),
  );
  await page.waitForTimeout(400);
}

async function capture(page: Page, name: string) {
  await settle(page);
  await page.screenshot({ path: `${OUT_DIR}${name}.png`, animations: "disabled", caret: "hide" });
}

async function newPage(browser: Browser, account: TestAccount, mobile = false) {
  const context = await browser.newContext({
    storageState: storageStateFor(account),
    viewport: mobile ? MOBILE : DESKTOP,
    deviceScaleFactor: mobile ? 2 : 1,
    isMobile: mobile,
    hasTouch: mobile,
    reducedMotion: "reduce",
    colorScheme: "dark",
  });
  return context.newPage();
}

test.describe.configure({ mode: "serial" });

let demo: TestAccount;
let maya: TestAccount;
let showcasePostId: string;
let demoPostId: string;

test.beforeAll(async () => {
  demo = await login(DEMO);
  maya = await login(MAYA);
  showcasePostId = await findPostId(demo, MAYA.handler, SHOWCASE_POST);
  demoPostId = await findPostId(demo, DEMO_HANDLE, DEMO_POST);
});

test("desktop: home feed", async ({ browser }) => {
  const page = await newPage(browser, demo);
  const home = new HomePage(page);
  await home.goto();
  await home.expectLoaded();
  await expect(page.getByText(SHOWCASE_POST)).toBeVisible();
  await capture(page, "home");
});

test("desktop: own post with analytics and replies", async ({ browser }) => {
  const page = await newPage(browser, demo);
  const thread = new PostPage(page);
  await thread.goto(DEMO_HANDLE, demoPostId);
  await expect(thread.focalPost).toContainText(DEMO_POST);
  await expect(page.getByText("Search for #postgres")).toBeVisible();
  await capture(page, "thread");
});

test("desktop: profile", async ({ browser }) => {
  const page = await newPage(browser, demo);
  await page.goto(`/${MAYA.handler}`);
  await expect(page.getByRole("heading", { name: "Maya Chen" }).first()).toBeVisible();
  await capture(page, "profile");
});

test("desktop: messages with typing indicator and read receipt", async ({ browser }) => {
  const page = await newPage(browser, demo);
  const messages = new MessagesPage(page);
  await page.goto(`/messages/${MAYA.handler}`);
  await expect(messages.readReceipt).toBeVisible();
  // The realtime stream connects after the first render; keep "typing" alive until it shows.
  const api = await newApiContext(maya.token);
  try {
    await expect(async () => {
      const res = await api.post(`/api/messages/${demo.id}/typing`);
      expect(res.status()).toBe(204);
      await expect(messages.typingIndicator("Maya Chen")).toBeVisible({ timeout: 1_500 });
    }).toPass({ timeout: 20_000, intervals: [2_100] });
  } finally {
    await api.dispose();
  }
  await capture(page, "messages");
});

test("desktop: notifications", async ({ browser }) => {
  const page = await newPage(browser, demo);
  const notifications = new NotificationsPage(page);
  await notifications.goto();
  await expect(notifications.list.getByRole("listitem").first()).toBeVisible();
  await capture(page, "notifications");
});

test("desktop: quote composer", async ({ browser }) => {
  const page = await newPage(browser, demo);
  const thread = new PostPage(page);
  await thread.goto(MAYA.handler, showcasePostId);
  await expect(thread.focalPost).toContainText(SHOWCASE_POST);
  const composer = await thread.openQuoteComposer();
  await composer.textbox.fill("Tabbed through the whole app with a keyboard today. Not lost once. #a11y");
  await capture(page, "composer");
});

test("mobile: home feed and thread", async ({ browser }) => {
  const page = await newPage(browser, demo, true);
  const home = new HomePage(page);
  await home.goto();
  await home.expectLoaded();
  await capture(page, "mobile-home");

  const thread = new PostPage(page);
  await thread.goto(MAYA.handler, showcasePostId);
  await expect(thread.focalPost).toContainText(SHOWCASE_POST);
  await capture(page, "mobile-thread");
});
