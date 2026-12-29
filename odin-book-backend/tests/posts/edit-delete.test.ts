import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import cloudinary from "../../src/config/cloudinary.js";
import logger from "../../src/lib/logger.js";
import { waitForPendingDestroys } from "../../src/lib/media.js";
import {
  api,
  authHeader,
  createTestUser,
  disableCloudinary,
  enableCloudinary,
  ownPublicId,
  post,
  prisma,
} from "./support.js";

describe("PATCH /api/post/:id", () => {
  it("sets editedAt and notifies only newly added mentions; removed mentions are retracted", async () => {
    const [author, bob, carol] = await Promise.all([
      createTestUser({ handler: "author_e" }),
      createTestUser({ handler: "bob_e" }),
      createTestUser({ handler: "carol_e" }),
    ]);
    const created = await post(author, { content: "hi @bob_e" });
    expect(await prisma.notification.count({ where: { userId: bob.id, type: "MENTION" } })).toBe(1);

    const res = await api()
      .patch(`/api/post/${created.id}`)
      .set(authHeader(author.token))
      .send({ content: "hi @bob_e and @carol_e" });
    expect(res.status).toBe(200);
    expect(res.body.editedAt).not.toBeNull();
    expect(await prisma.notification.count({ where: { userId: bob.id, type: "MENTION" } })).toBe(1);
    expect(await prisma.notification.count({ where: { userId: carol.id, type: "MENTION" } })).toBe(1);

    await api()
      .patch(`/api/post/${created.id}`)
      .set(authHeader(author.token))
      .send({ content: "hi @carol_e" })
      .expect(200);
    expect(await prisma.notification.count({ where: { userId: bob.id } })).toBe(0);
    expect(await prisma.notification.count({ where: { userId: carol.id } })).toBe(1);
  });

  it("does not bump editedAt when content is unchanged", async () => {
    const user = await createTestUser();
    const created = await post(user, { content: "same" });
    const res = await api().patch(`/api/post/${created.id}`).set(authHeader(user.token)).send({ content: " same " });
    expect(res.status).toBe(200);
    expect(res.body.editedAt).toBeNull();
  });

  it("updates hashtags through the trigger", async () => {
    const user = await createTestUser();
    const created = await post(user, { content: "#before" });
    await api().patch(`/api/post/${created.id}`).set(authHeader(user.token)).send({ content: "#after" }).expect(200);
    const tags = await prisma.postHashtag.findMany({ where: { postId: created.id } });
    expect(tags.map((t) => t.tag)).toEqual(["after"]);
  });

  it("rejects non-authors, deleted posts, empty content and multipart", async () => {
    const [author, other] = await Promise.all([createTestUser(), createTestUser()]);
    const created = await post(author, { content: "mine" });
    await api().patch(`/api/post/${created.id}`).set(authHeader(other.token)).send({ content: "x" }).expect(404);
    await api().patch(`/api/post/${created.id}`).set(authHeader(author.token)).send({ content: " " }).expect(400);
    await api().patch(`/api/post/${created.id}`).set(authHeader(author.token)).field("content", "x").expect(415);
    await api().delete(`/api/post/${created.id}`).set(authHeader(author.token)).expect(204);
    await api().patch(`/api/post/${created.id}`).set(authHeader(author.token)).send({ content: "x" }).expect(404);
  });
});

describe("DELETE /api/post/:id (soft delete)", () => {
  let destroy: ReturnType<typeof vi.spyOn>;
  beforeEach(() => {
    enableCloudinary();
    destroy = vi.spyOn(cloudinary.uploader, "destroy").mockResolvedValue({ result: "ok" });
  });
  afterEach(() => {
    destroy.mockRestore();
    disableCloudinary();
  });

  it("hides the post everywhere, keeps others' replies, marks quotes unavailable", async () => {
    const [alice, bob] = await Promise.all([createTestUser(), createTestUser()]);
    const original = await post(alice, { content: "to be deleted #gone" });
    const reply = await post(bob, { content: "a reply", parentId: original.id });
    const quote = await post(bob, { content: "quoting", quotedPostId: original.id });
    await api().put(`/api/post/${original.id}/like`).set(authHeader(bob.token)).expect(200);
    expect(await prisma.notification.count({ where: { userId: alice.id } })).toBe(3);

    const res = await api().delete(`/api/post/${original.id}`).set(authHeader(alice.token));
    expect(res.status).toBe(204);

    await api().get(`/api/post/${original.id}`).set(authHeader(bob.token)).expect(404);
    await api().get(`/api/post/${original.id}/replies`).set(authHeader(bob.token)).expect(404);
    const survivingReply = await api().get(`/api/post/${reply.id}`).set(authHeader(bob.token));
    expect(survivingReply.status).toBe(200);
    expect(survivingReply.body.parentId).toBe(original.id);

    const quoted = await api().get(`/api/post/${quote.id}`).set(authHeader(bob.token));
    expect(quoted.body.quotedPost).toBeNull();
    expect(quoted.body.quoteUnavailable).toBe(true);
    expect(quoted.body.quotedPostId).toBe(original.id);

    const feed = await api().get("/api/post").set(authHeader(bob.token));
    expect(feed.body.posts.map((p: { id: string }) => p.id)).not.toContain(original.id);
    const tag = await api().get("/api/post/tag/gone").set(authHeader(bob.token));
    expect(tag.body.posts).toHaveLength(0);

    // Notifications about the deleted post are gone; the reply's own notification is not.
    const remaining = await prisma.notification.findMany({ where: { userId: alice.id } });
    expect(remaining.map((n) => n.type).sort()).toEqual(["QUOTE", "REPLY"]);

    await api().delete(`/api/post/${original.id}`).set(authHeader(alice.token)).expect(404);
  });

  it("decrements the parent's reply counter when a reply is deleted", async () => {
    const [alice, bob] = await Promise.all([createTestUser(), createTestUser()]);
    const parent = await post(alice, { content: "parent" });
    const reply = await post(bob, { content: "reply", parentId: parent.id });
    await api().delete(`/api/post/${reply.id}`).set(authHeader(bob.token)).expect(204);
    const res = await api().get(`/api/post/${parent.id}`).set(authHeader(alice.token));
    expect(res.body._count.replies).toBe(0);
    const replies = await api().get(`/api/post/${parent.id}/replies`).set(authHeader(alice.token));
    expect(replies.body.posts).toHaveLength(0);
  });

  it("only the author can delete; others' replies cannot be deleted by the parent author", async () => {
    const [alice, bob] = await Promise.all([createTestUser(), createTestUser()]);
    const parent = await post(alice, { content: "parent" });
    const reply = await post(bob, { content: "reply", parentId: parent.id });
    await api().delete(`/api/post/${reply.id}`).set(authHeader(alice.token)).expect(404);
    await api().delete(`/api/post/not-a-uuid`).set(authHeader(alice.token)).expect(404);
    expect((await prisma.post.findUniqueOrThrow({ where: { id: reply.id } })).deletedAt).toBeNull();
  });

  it("destroys only the author's own uploaded assets after commit", async () => {
    const user = await createTestUser();
    const publicId = ownPublicId(user.id);
    const created = await post(user, {
      media: [{ publicId, type: "IMAGE" }],
      gif: { url: "https://media.giphy.com/media/x/giphy.gif" },
    });
    // A legacy row with a foreign id must never reach Cloudinary (SEC-01).
    await prisma.media.create({
      data: { postId: created.id, url: "https://x", type: "IMAGE", urlPublicId: "social_media_profile/victim" },
    });
    await api().delete(`/api/post/${created.id}`).set(authHeader(user.token)).expect(204);
    expect(destroy).toHaveBeenCalledTimes(1);
    expect(destroy.mock.calls[0][0]).toBe(publicId);
  });

  it("answers without waiting for Cloudinary, and shutdown can wait for the destroy", async () => {
    let finish: () => void = () => undefined;
    destroy.mockReturnValue(new Promise((resolve) => (finish = () => resolve({ result: "ok" }))));
    const user = await createTestUser();
    const created = await post(user, { media: [{ publicId: ownPublicId(user.id), type: "IMAGE" }] });
    await api().delete(`/api/post/${created.id}`).set(authHeader(user.token)).timeout(5_000).expect(204);
    expect(destroy).toHaveBeenCalledTimes(1);

    let settled = false;
    const waiting = waitForPendingDestroys().then(() => (settled = true));
    await new Promise((r) => setTimeout(r, 20));
    expect(settled).toBe(false);
    finish();
    await waiting;
  });

  it("logs a failed destroy instead of failing the request", async () => {
    const warn = vi.spyOn(logger, "warn");
    destroy.mockRejectedValue(new Error("cloudinary down"));
    const user = await createTestUser();
    const created = await post(user, { media: [{ publicId: ownPublicId(user.id), type: "IMAGE" }] });
    await api().delete(`/api/post/${created.id}`).set(authHeader(user.token)).expect(204);
    await waitForPendingDestroys();
    expect(warn).toHaveBeenCalledWith(expect.anything(), "Cloudinary destroy failed");
    warn.mockRestore();
  });

  it("keeps the legacy DELETE /:id/delete alias", async () => {
    const user = await createTestUser();
    const created = await post(user, { content: "legacy" });
    const res = await api().delete(`/api/post/${created.id}/delete`).set(authHeader(user.token));
    expect(res.status).toBe(200);
    expect(res.body).toEqual({ success: true });
    expect((await prisma.post.findUniqueOrThrow({ where: { id: created.id } })).deletedAt).not.toBeNull();
  });
});
