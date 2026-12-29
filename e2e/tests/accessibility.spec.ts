import { expectAccessible } from "../support/a11y";
import {
  createPostViaApi,
  followViaApi,
  likeViaApi,
  registerAccount,
  sendMessageViaApi,
  storageStateFor,
  type TestAccount,
} from "../support/api";
import { emptyState, expect, test as base } from "../support/fixtures";
import { HomePage, NotificationsPage, PostPage, ProfilePage, SettingsPage } from "../support/pages";

type Scene = { me: TestAccount; friend: TestAccount; postId: string; postText: string };

/** One account per worker with a post, a reply, a like, a follower and a conversation, so no page is empty. */
const test = base.extend<object, { scene: Scene }>({
  scene: [
    // eslint-disable-next-line no-empty-pattern
    async ({}, use) => {
      const [me, friend] = await Promise.all([registerAccount("axe"), registerAccount("axf")]);
      const postText = `Accessible post by @${me.handler}`;
      const { id: postId } = await createPostViaApi(me, `${postText} #a11y https://example.com`);
      await followViaApi(friend, me);
      await followViaApi(me, friend);
      await likeViaApi(friend, postId);
      await createPostViaApi(friend, "A reply to check", postId);
      await sendMessageViaApi(friend, me, "A message to check");
      await use({ me, friend, postId, postText });
    },
    { scope: "worker" },
  ],
  storageState: async ({ scene }, use) => use(storageStateFor(scene.me)),
  // Half-finished fades would be measured as low contrast.
  contextOptions: { reducedMotion: "reduce" },
});

test.describe("Accessibility (WCAG 2.2 A/AA)", () => {
  test.describe("signed out", () => {
    test.use({ storageState: emptyState });

    test("login", async ({ page, loginPage }) => {
      await loginPage.goto();
      await expect(page.getByRole("button", { name: /^sign in$/i })).toBeVisible();
      await expectAccessible(page);
    });

    test("signup", async ({ page }) => {
      await page.goto("/sign-up");
      await expect(page).toHaveURL(/\/sign-up$/);
      await expect(page.getByLabel("Email")).toBeVisible();
      await expectAccessible(page);
    });
  });

  test("home", async ({ page, scene, homePage }) => {
    await homePage.goto();
    await expect(page.getByText(scene.postText).first()).toBeVisible();
    await expectAccessible(page);
  });

  test("thread", async ({ page, scene, postPage }) => {
    await postPage.goto(scene.me.handler, scene.postId);
    await expect(page.getByText("A reply to check")).toBeVisible();
    await expectAccessible(page);
  });

  test("composer dialog", async ({ page, homePage }) => {
    await homePage.goto();
    await homePage.expectLoaded();
    const composer = await homePage.openComposerDialog();
    await composer.textbox.fill("Checking the composer");
    await expectAccessible(page);
  });

  test("messages", async ({ page, scene, messagesPage }) => {
    await messagesPage.goto();
    await expect(messagesPage.conversationWith(scene.friend.username)).toBeVisible();
    await expectAccessible(page);
    await messagesPage.open(scene.friend.username);
    await expect(messagesPage.input).toBeEnabled();
    await expect(messagesPage.message("A message to check")).toBeVisible();
    await expectAccessible(page);
  });

  test("notifications", async ({ page, scene }) => {
    const notifications = new NotificationsPage(page);
    await notifications.goto();
    await expect(notifications.list.getByText(scene.friend.username).first()).toBeVisible();
    await expectAccessible(page);
  });

  test("profile", async ({ page, scene }) => {
    await new ProfilePage(page).goto(scene.friend.handler);
    await expect(page.getByText(`@${scene.friend.handler}`).first()).toBeVisible();
    await expectAccessible(page);
    await new ProfilePage(page).goto(scene.me.handler);
    await expect(page.getByText(scene.postText)).toBeVisible();
    await expectAccessible(page);
  });

  test("explore", async ({ page }) => {
    await page.goto("/explore");
    await expect(page.getByRole("main").getByRole("link").first()).toBeVisible();
    await expectAccessible(page);
  });

  test("settings", async ({ page }) => {
    await new SettingsPage(page).goto();
    await expectAccessible(page);
  });

  test.describe("on a phone", () => {
    test.use({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true });

    test("home", async ({ page, scene }) => {
      await new HomePage(page).goto();
      await expect(page.getByText(scene.postText).first()).toBeVisible();
      await expectAccessible(page);
    });

    test("thread", async ({ page, scene }) => {
      await new PostPage(page).goto(scene.me.handler, scene.postId);
      await expect(page.getByText("A reply to check")).toBeVisible();
      await expectAccessible(page);
    });
  });
});
