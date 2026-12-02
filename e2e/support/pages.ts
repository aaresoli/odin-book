import { expect, type Locator, type Page } from "@playwright/test";

/**
 * Page objects. Every UI selector the specs use lives here, so copy/markup changes
 * only need updating in one place. Prefer role/label selectors over text or CSS.
 */

export class LoginPage {
  constructor(private readonly page: Page) {}

  async goto() {
    await this.page.goto("/login");
  }

  async signIn(email: string, password: string) {
    await this.page.getByLabel("Email").fill(email);
    await this.page.getByLabel("Password").fill(password);
    await this.page.getByRole("button", { name: /^sign in$/i }).click();
  }
}

export class HomePage {
  constructor(private readonly page: Page) {}

  async goto() {
    await this.page.goto("/home");
  }

  /** The "For you" feed tab is the most stable sign that the authenticated shell rendered. */
  async expectLoaded() {
    await this.page.waitForURL("**/home");
    await expect(this.page.getByText("For you").first()).toBeVisible();
  }

  composer() {
    return new Composer(this.page.getByLabel("Post content").first().locator("xpath=ancestor::form"));
  }

  /** Opens the global composer dialog with the `n` shortcut. */
  async openComposerDialog() {
    await this.page.keyboard.press("n");
    const dialog = this.page.getByRole("dialog");
    await expect(dialog).toBeVisible();
    return new Composer(dialog.getByLabel("Post content").locator("xpath=ancestor::form"));
  }
}

export class Composer {
  constructor(readonly form: Locator) {}

  get textbox() {
    return this.form.getByLabel("Post content");
  }

  /** Fills and submits; resolves with the created post's id (from the API response). */
  async publish(content: string): Promise<string> {
    const page = this.form.page();
    await this.textbox.fill(content);
    const created = page.waitForResponse(
      (res) =>
        new URL(res.url()).pathname === "/api/post" &&
        res.request().method() === "POST",
    );
    await this.form.getByRole("button", { name: /^(post|reply)$/i }).click();
    const response = await created;
    expect(response.status()).toBe(201);
    return ((await response.json()) as { id: string }).id;
  }
}

export class PostPage {
  constructor(private readonly page: Page) {}

  async goto(handler: string, postId: string) {
    await this.page.goto(`/${handler}/status/${postId}`);
  }

  /** The focal post: the first article on a thread page without a parent (articles are labelled by author). */
  get focalPost() {
    return this.page.getByRole("article").first();
  }

  likeButton(post: Locator = this.focalPost) {
    return post.getByRole("button", { name: /^like/i });
  }

  bookmarkButton(post: Locator = this.focalPost) {
    return post.getByRole("button", { name: /^bookmark/i });
  }

  repostButton(post: Locator = this.focalPost) {
    return post.getByRole("button", { name: /^repost(ed)?,/i });
  }

  /** Repost menu → Quote: opens the composer dialog with this post attached. */
  async openQuoteComposer(post: Locator = this.focalPost) {
    await this.repostButton(post).click();
    await this.page.getByRole("menuitem", { name: "Quote" }).click();
    const dialog = this.page.getByRole("dialog", { name: "Quote post" });
    await expect(dialog).toBeVisible();
    return new Composer(dialog.getByLabel("Post content").locator("xpath=ancestor::form"));
  }

  replyComposer() {
    return new Composer(
      this.page.getByPlaceholder("Post your reply").locator("xpath=ancestor::form"),
    );
  }

  async edit(newContent: string) {
    await this.focalPost.getByRole("button", { name: "More options" }).click();
    await this.page.getByRole("menuitem", { name: "Edit post" }).click();
    await this.page.getByLabel("Edit post content").fill(newContent);
    await this.page.getByRole("button", { name: /^save$/i }).click();
  }
}

export class MessagesPage {
  constructor(private readonly page: Page) {}

  /** The inbox (`/messages`); a conversation opens at `/messages/:handle`. */
  async goto() {
    await this.page.goto("/messages");
    await expect(this.page.getByRole("heading", { level: 1, name: "Messages" })).toBeVisible();
  }

  get input() {
    return this.page.getByLabel("Message text");
  }

  /** Entry in the conversation list (a link whose name includes the partner's name). */
  conversationWith(name: string) {
    return this.page.locator('a[href^="/messages/"]').filter({ hasText: name });
  }

  async open(name: string) {
    await this.conversationWith(name).click();
    await this.page.waitForURL(/\/messages\/[^/]+$/);
  }

  /** A message text; it can appear both in the thread and as the list preview. */
  message(text: string) {
    return this.page.getByText(text).first();
  }

  /** "Seen" / "Sent" under the last outgoing message. */
  get readReceipt() {
    return this.page.getByText(/\bSeen$/);
  }

  get sentReceipt() {
    return this.page.getByText(/\bSent$/);
  }

  typingIndicator(name: string) {
    return this.page.getByRole("status").filter({ hasText: `${name} is typing…` });
  }

  async send(content: string) {
    await expect(this.input).toBeEnabled({ timeout: 15_000 });
    await this.input.fill(content);
    await this.page.getByRole("button", { name: /send message/i }).click();
  }
}

export class NotificationsPage {
  constructor(private readonly page: Page) {}

  async goto() {
    await this.page.goto("/notifications");
    await expect(this.page.getByRole("heading", { level: 1, name: "Notifications" })).toBeVisible();
  }

  get list() {
    return this.page.getByRole("list", { name: "All notifications" });
  }

  get markAllRead() {
    return this.page.getByRole("button", { name: "Mark all as read" });
  }
}
