import { describe, expect, it } from "vitest";
import { api, authHeader, block, createTestUser, post, prisma } from "./support.js";

const KINDS = [
  { path: "like", legacy: "likes", flag: "liked", count: "likeCount", notification: "LIKE" },
  { path: "repost", legacy: "reposts", flag: "reposted", count: "repostCount", notification: "REPOST" },
  { path: "bookmark", legacy: "bookmarks", flag: "bookmarked", count: "bookmarkCount", notification: null },
] as const;

describe.each(KINDS)("$path", ({ path, legacy, flag, count, notification }) => {
  it("PUT/DELETE are idempotent and return the resulting state", async () => {
    const [author, fan] = await Promise.all([createTestUser(), createTestUser()]);
    const target = await post(author, { content: "target" });
    const url = `/api/post/${target.id}/${path}`;

    for (let i = 0; i < 2; i += 1) {
      const res = await api().put(url).set(authHeader(fan.token));
      expect(res.status).toBe(200);
      expect(res.body).toEqual({ [flag]: true, [count]: 1 });
    }
    const viewed = await api().get(`/api/post/${target.id}`).set(authHeader(fan.token));
    expect(viewed.body.viewer[flag]).toBe(true);
    expect(await prisma.notification.count()).toBe(notification ? 1 : 0);

    for (let i = 0; i < 2; i += 1) {
      const res = await api().delete(url).set(authHeader(fan.token));
      expect(res.status).toBe(200);
      expect(res.body).toEqual({ [flag]: false, [count]: 0 });
    }
    expect(await prisma.notification.count()).toBe(0);
  });

  it("parallel requests never 500 and leave exact state", async () => {
    const [author, fan] = await Promise.all([createTestUser(), createTestUser()]);
    const target = await post(author, { content: "race" });
    const url = `/api/post/${target.id}/${path}`;

    const puts = await Promise.all(Array.from({ length: 8 }, () => api().put(url).set(authHeader(fan.token))));
    expect(puts.map((r) => r.status)).toEqual(Array(8).fill(200));
    const row = await prisma.post.findUniqueOrThrow({ where: { id: target.id } });
    expect(row[count]).toBe(1);
    expect(await prisma.notification.count()).toBe(notification ? 1 : 0);

    const mixed = await Promise.all(
      Array.from({ length: 8 }, (_, i) =>
        (i % 3 === 0 ? api().post(`/api/post/${target.id}/${legacy}`) : i % 2 ? api().delete(url) : api().put(url)).set(
          authHeader(fan.token),
        ),
      ),
    );
    expect(mixed.every((r) => r.status === 200)).toBe(true);
    const after = await prisma.post.findUniqueOrThrow({ where: { id: target.id } });
    const rows =
      path === "like"
        ? await prisma.like.count({ where: { postId: target.id } })
        : path === "repost"
          ? await prisma.repost.count({ where: { postId: target.id } })
          : await prisma.bookmark.count({ where: { postId: target.id } });
    expect(after[count]).toBe(rows);
  });

  it("legacy POST toggle flips state and returns the new shape", async () => {
    const [author, fan] = await Promise.all([createTestUser(), createTestUser()]);
    const target = await post(author, { content: "toggle" });
    const on = await api().post(`/api/post/${target.id}/${legacy}`).set(authHeader(fan.token));
    expect(on.body).toEqual({ [flag]: true, [count]: 1 });
    const off = await api().post(`/api/post/${target.id}/${legacy}`).set(authHeader(fan.token));
    expect(off.body).toEqual({ [flag]: false, [count]: 0 });
  });

  it("is denied in both block directions and 404s for missing or malformed posts", async () => {
    const [alice, bob, carol] = await Promise.all([createTestUser(), createTestUser(), createTestUser()]);
    const alicePost = await post(alice, { content: "alice" });
    const carolPost = await post(carol, { content: "carol" });
    await block(alice.id, bob.id);
    await block(bob.id, carol.id);

    for (const id of [alicePost.id, carolPost.id, crypto.randomUUID(), "nope"]) {
      const put = await api().put(`/api/post/${id}/${path}`).set(authHeader(bob.token));
      expect(put.status, id).toBe(404);
      const legacyRes = await api().post(`/api/post/${id}/${legacy}`).set(authHeader(bob.token));
      expect(legacyRes.status, id).toBe(404);
    }
    expect(await prisma.notification.count()).toBe(0);
    // Undo stays possible even when the post became hidden.
    const del = await api().delete(`/api/post/${alicePost.id}/${path}`).set(authHeader(bob.token));
    expect(del.status).toBe(200);
  });
});

describe("POST /api/post/:id/report", () => {
  it("is idempotent, validated and refuses own/missing/hidden posts", async () => {
    const [author, reporter] = await Promise.all([createTestUser(), createTestUser()]);
    const target = await post(author, { content: "bad" });
    const url = `/api/post/${target.id}/report`;

    const results = await Promise.all(
      Array.from({ length: 3 }, () => api().post(url).set(authHeader(reporter.token)).send({ reason: "spam" })),
    );
    expect(results.map((r) => r.status)).toEqual([201, 201, 201]);
    expect(results[0].body).toEqual({ success: true });
    expect(await prisma.report.count()).toBe(1);

    await api().post(url).set(authHeader(reporter.token)).send({}).expect(201);
    await api()
      .post(url)
      .set(authHeader(reporter.token))
      .send({ reason: "x".repeat(281) })
      .expect(400);
    await api()
      .post(url)
      .set(authHeader(reporter.token))
      .send({ reason: { nested: true } })
      .expect(400);
    await api().post(url).set(authHeader(author.token)).send({}).expect(400);
    await api().post(`/api/post/${crypto.randomUUID()}/report`).set(authHeader(reporter.token)).send({}).expect(404);

    await block(author.id, reporter.id);
    const other = await post(author, { content: "hidden" });
    await api().post(`/api/post/${other.id}/report`).set(authHeader(reporter.token)).send({}).expect(404);
  });
});
