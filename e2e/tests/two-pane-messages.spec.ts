import type { Locator, Page } from "@playwright/test";
import { registerAccount, sendMessageViaApi, storageStateFor, type TestAccount } from "../support/api";
import { expect, test } from "../support/fixtures";
import { AppNav, MessagesPage } from "../support/pages";

const conversationsRequests = (page: Page) => {
  const seen: string[] = [];
  page.on("request", (request) => {
    // In-app reads go through POST /api/read, with the path in the body.
    const target = `${request.url()} ${request.postData() ?? ""}`;
    if (request.method() !== "OPTIONS" && target.includes("/messages/conversations")) seen.push(target);
  });
  return seen;
};

const scrollable = (locator: Locator) =>
  locator.evaluate((element) => {
    let node: Element | null = element;
    while (node && !/auto|scroll/.test(getComputedStyle(node).overflowY)) node = node.parentElement;
    return node ? { overflows: node.scrollHeight > node.clientHeight, top: node.scrollTop } : null;
  });

test.describe("Two-pane Messages (1280 px)", () => {
  let me: TestAccount;
  let first: TestAccount;
  let second: TestAccount;

  // Dedicated accounts: these tests are about unread counts and the order of the list.
  test.beforeEach(async ({ page }) => {
    [me, first, second] = await Promise.all([registerAccount("me"), registerAccount("one"), registerAccount("two")]);
    await sendMessageViaApi(first, me, "from the first");
    await sendMessageViaApi(second, me, "from the second");
    const { localStorage } = storageStateFor(me).origins[0];
    await page.addInitScript(
      (items) => items.forEach((i) => window.localStorage.setItem(i.name, i.value)),
      localStorage,
    );
  });

  test("the list stays next to the thread, clears its badge and follows live messages", async ({ page }) => {
    const messages = new MessagesPage(page);
    const nav = new AppNav(page);
    await messages.goto();
    await expect(page.getByRole("heading", { name: "Your conversations" })).toBeVisible();
    await expect(page.getByRole("complementary")).toHaveCount(0);
    const rows = messages.list.getByRole("link");
    await expect(rows).toHaveCount(2);
    await expect(rows.first()).toContainText(second.username);
    await nav.expectUnread("Messages", 2);

    const firstRow = messages.conversationWith(first.username);
    await expect(firstRow).toContainText("1 unread message");
    await messages.open(first.username);
    await expect(messages.threadMessage("from the first")).toBeVisible();
    await expect(firstRow).toHaveAttribute("aria-current", "page");
    await expect(firstRow).not.toContainText("unread");
    await nav.expectUnread("Messages", 1);
    await expect(messages.backButton).toHaveCount(0);
    await expect(page.getByRole("heading", { level: 1 })).toHaveText(["Messages"]);

    // Sending moves the conversation to the top; a live message moves the other one back up.
    await messages.send("an answer");
    await expect(rows.first()).toContainText("You: an answer");
    await expect(async () => {
      await sendMessageViaApi(second, me, "live news");
      await expect(rows.first()).toContainText("live news", { timeout: 2_000 });
    }).toPass({ timeout: 20_000 });
    await expect(rows.first()).toContainText(second.username);
    await expect(messages.threadMessage("live news")).toHaveCount(0);

    // A live message in the open thread is read at once: no badge stays in the list.
    await sendMessageViaApi(first, me, "one more");
    await expect(messages.threadMessage("one more")).toBeVisible();
    await expect(rows.first()).toContainText("one more");
    await expect(firstRow).not.toContainText("unread");
  });

  test("keyboard focus goes through the list, then the thread; both panes scroll on their own", async ({ page }) => {
    for (let i = 0; i < 25; i += 1) await sendMessageViaApi(first, me, `line ${i}`);
    await page.setViewportSize({ width: 1280, height: 200 });
    const messages = new MessagesPage(page);
    await page.goto(`/messages/${first.handler}`);
    await expect(messages.threadMessage("line 24")).toBeInViewport();

    const threadPane = messages.threadMessage("line 24");
    expect(await scrollable(threadPane)).toMatchObject({ overflows: true });
    const listBefore = await scrollable(messages.list);
    expect(listBefore?.top).toBe(0);
    await messages.list.hover();
    await page.mouse.wheel(0, 60);
    await expect.poll(async () => (await scrollable(messages.list))?.top).toBeGreaterThan(0);
    await expect(threadPane).toBeInViewport();
    expect(await page.evaluate(() => window.scrollY)).toBe(0);

    await messages.list.getByRole("link").last().focus();
    await page.keyboard.press("Tab");
    // Next stop: the partner's profile link in the thread header.
    await expect(page.getByRole("main").locator(`a[href="/${first.handler}"]`).first()).toBeFocused();
  });

  test("phones get one pane, and no request for the list behind it", async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    const requests = conversationsRequests(page);
    const messages = new MessagesPage(page);
    await page.goto(`/messages/${first.handler}`);
    await expect(messages.threadMessage("from the first")).toBeVisible();
    await expect(messages.list).toHaveCount(0);
    await expect(messages.backButton).toBeVisible();
    await new AppNav(page).expectUnread("Messages", 1);
    expect(requests).toEqual([]);

    // On a wide screen the same URL asks for the list once, before the app has started.
    await page.setViewportSize({ width: 1280, height: 800 });
    await new AppNav(page).expectUnread("Messages", 1);
    await expect(messages.list).toBeVisible();
    requests.length = 0;
    await page.reload();
    await expect(messages.list.getByRole("link")).toHaveCount(2);
    expect(requests).toHaveLength(1);
    expect(requests[0]).not.toContain("/api/read");
  });
});
