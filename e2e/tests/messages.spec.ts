import { registerAccount, sendMessageViaApi } from "../support/api";
import { expect, test } from "../support/fixtures";

test.describe("Messages", () => {
  test("a user can reply in an existing DM conversation", async ({
    account,
    messagesPage,
  }) => {
    // A dedicated partner who opens the conversation, so the thread is deterministic
    // (no dependency on seed data or suggestions).
    const partner = await registerAccount("dm");
    const opener = `hello from ${partner.handler}`;
    await sendMessageViaApi(partner, account, opener);

    await messagesPage.goto();
    await expect(messagesPage.conversationWith(partner.username)).toBeVisible();
    await expect(messagesPage.message(opener)).toBeVisible();
    await messagesPage.open(partner.username);
    await expect(messagesPage.message(opener)).toBeVisible();

    const content = `e2e hello ${Date.now()}`;
    await messagesPage.send(content);
    await expect(messagesPage.message(content)).toBeVisible();
  });
});
