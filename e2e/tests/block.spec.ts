import { createPostViaApi, registerAccount, withApi } from "../support/api";
import { expect, test } from "../support/fixtures";
import { ProfilePage } from "../support/pages";

test.describe("Block", () => {
  test("blocking hides the other user's posts and stops all interaction until unblocked", async ({
    page,
    account,
  }) => {
    const other = await registerAccount("blk");
    const content = `post by the account about to be blocked ${Date.now()}`;
    await createPostViaApi(other, content);

    const profile = new ProfilePage(page);
    await profile.goto(other.handler);
    await expect(page.getByText(content)).toBeVisible();

    await profile.block(other.handler);
    await expect(profile.blockedNotice(other.handler)).toBeVisible();
    await expect(page.getByText(content)).toBeHidden();

    // D8: a block stops interaction both ways (server-enforced).
    await withApi(other, async (api) => {
      expect((await api.put(`/api/user/${account.id}/follow`)).status()).toBe(403);
      const dm = await api.post(`/api/messages/${account.id}`, { data: { content: "hello?" } });
      expect(dm.status()).toBe(403);
    });

    await profile.unblockButton(other.handler).click();
    await expect(profile.blockedNotice(other.handler)).toBeHidden();
    await expect(page.getByText(content)).toBeVisible();
    await expect(profile.followButton(other.handler)).toBeVisible();
  });
});
