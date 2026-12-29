import { registerAccount, sendMessageViaApi, storageStateFor } from "../support/api";
import { expect, test } from "../support/fixtures";
import { MessagesPage } from "../support/pages";

const viewports = {
  phone: { width: 390, height: 844 },
  desktop: { width: 1280, height: 800 },
};

for (const [name, viewport] of Object.entries(viewports)) {
  test.describe(`Live direct messages (${name})`, () => {
    test.use({ viewport });

    test("typing, delivery and the read receipt arrive in real time", async ({ newContext, page, account }) => {
      const partner = await registerAccount("live");
      // Start the conversation so both sides can open the thread by handle.
      await sendMessageViaApi(account, partner, `hi ${partner.username}`);

      const partnerContext = await newContext({ storageState: storageStateFor(partner), viewport });
      try {
        const partnerPage = await partnerContext.newPage();
        const mine = new MessagesPage(page);
        const theirs = new MessagesPage(partnerPage);

        await page.goto(`/messages/${partner.handler}`);
        await expect(mine.input).toBeEnabled();
        await partnerPage.goto(`/messages/${account.handler}`);
        await expect(theirs.input).toBeEnabled();

        // Typing indicator (re-sent until our realtime stream is connected).
        await expect(async () => {
          await theirs.input.fill("");
          await theirs.input.pressSequentially("typing", { delay: 20 });
          await expect(mine.typingIndicator(partner.username)).toBeVisible({ timeout: 2_000 });
        }).toPass({ timeout: 20_000, intervals: [2_100] });

        const reply = `live reply ${Date.now()}`;
        await theirs.input.fill("");
        await theirs.send(reply);
        // Delivered without a reload; the open thread marks it read…
        await expect(mine.threadMessage(reply)).toBeVisible();
        // …and the sender sees the read receipt live.
        await expect(theirs.readReceipt).toBeVisible();
      } finally {
        await partnerContext.close();
      }
    });
  });
}
