import { registerAccount, sendMessageViaApi } from "../support/api";
import { expect, test } from "../support/fixtures";

test.describe("Messages", () => {
  test("a user can reply in an existing DM conversation", async ({
    page,
    account,
    messagesPage,
  }) => {
    // A dedicated partner who opens the conversation, so the thread is deterministic
    // (no dependency on seed data or suggestions).
    const partner = await registerAccount("dm");
    const opener = `hello from ${partner.handler}`;
    await sendMessageViaApi(partner, account, opener);

    await messagesPage.goto();
    await expect(page.getByText(opener)).toBeVisible();

    const content = `e2e hello ${Date.now()}`;
    await messagesPage.send(content);
    await expect(page.getByText(content)).toBeVisible();
  });
});
