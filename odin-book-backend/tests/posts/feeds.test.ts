import { describe, expect, it } from "vitest";
import {
  api,
  authHeader,
  block,
  createTestUser,
  follow,
  minutesAgo,
  mute,
  post,
  prisma,
  setCreatedAt,
  type TestUser,
} from "./support.js";

type Item = { id: string; feedItemId: string; eventAt: string; repostedBy: { id: string } | null };

const collect = async (user: TestUser, path: string, limit: number, key: "posts" | "users" = "posts") => {
  const items: Item[] = [];
  let cursor: string | null = null;
  for (let guard = 0; guard < 50; guard += 1) {
    const res: { status: number; body: Record<string, unknown> } = await api()
      .get(path)
      .query({ limit, ...(cursor ? { cursor } : {}) })
      .set(authHeader(user.token));
    expect(res.status).toBe(200);
    items.push(...(res.body[key] as Item[]));
    cursor = res.body.nextCursor as string | null;
    if (!cursor) break;
  }
  return items;
};

describe("GET /api/post?feedType=following (timeline with reposts)", () => {
  it("orders posts and reposts by event time with attribution and stable cursors", async () => {
    const [me, friend, stranger, hidden] = await Promise.all([
      createTestUser(),
      createTestUser(),
      createTestUser(),
      createTestUser(),
    ]);
    await follow(me.id, friend.id);
    const old = await post(stranger, { content: "old stranger post" });
    await setCreatedAt(old.id, minutesAgo(60 * 24 * 30));
    const mine = await post(me, { content: "mine" });
    await setCreatedAt(mine.id, minutesAgo(30));
    const friendPost = await post(friend, { content: "friend" });
    await setCreatedAt(friendPost.id, minutesAgo(20));
    const strangerPost = await post(stranger, { content: "not in my timeline" });
    const reply = await post(friend, { content: "reply", parentId: strangerPost.id });
    const hiddenPost = await post(hidden, { content: "hidden" });
    await mute(me.id, hidden.id);

    await api().put(`/api/post/${old.id}/repost`).set(authHeader(friend.token)).expect(200); // now
    await api().put(`/api/post/${hiddenPost.id}/repost`).set(authHeader(friend.token)).expect(200);
    await api().put(`/api/post/${mine.id}/repost`).set(authHeader(friend.token)).expect(200);

    const items = await collect(me, "/api/post?feedType=following", 2);
    const ids = items.map((i) => i.id);
    expect(ids).not.toContain(strangerPost.id);
    expect(ids).not.toContain(reply.id);
    expect(ids).not.toContain(hiddenPost.id);
    expect(new Set(items.map((i) => i.feedItemId)).size).toBe(items.length);

    // newest events first: two reposts (now), then friend (20m), mine (30m)
    expect(items).toHaveLength(4);
    expect(items[0].repostedBy?.id).toBe(friend.id);
    expect(items[1].repostedBy?.id).toBe(friend.id);
    expect(new Set([items[0].id, items[1].id])).toEqual(new Set([old.id, mine.id]));
    expect(items[2]).toMatchObject({ id: friendPost.id, repostedBy: null, feedItemId: `post:${friendPost.id}` });
    expect(items[3]).toMatchObject({ id: mine.id, repostedBy: null });
    const eventTimes = items.map((i) => Date.parse(i.eventAt));
    expect([...eventTimes].sort((a, b) => b - a)).toEqual(eventTimes);
    expect(items[0].feedItemId).toMatch(/^repost:/);

    const first = await api().get("/api/post?feedType=following").set(authHeader(me.token));
    expect(first.body.feedType).toBe("following");
  });
});

describe("GET /api/post (for-you)", () => {
  it("returns every visible top-level post exactly once across pages", async () => {
    const [me, other, blocked] = await Promise.all([createTestUser(), createTestUser(), createTestUser()]);
    const ids: string[] = [];
    for (let i = 0; i < 23; i += 1) {
      const p = await post(i % 2 ? me : other, { content: `post ${i}` });
      ids.push(p.id);
      if (i % 5 === 0) await api().put(`/api/post/${p.id}/like`).set(authHeader(me.token)).expect(200);
    }
    const blockedPost = await post(blocked, { content: "blocked" });
    await block(blocked.id, me.id);
    await post(other, { content: "reply", parentId: ids[0] });

    const items = await collect(me, "/api/post?feedType=for-you", 5);
    expect(items.map((i) => i.id).sort()).toEqual([...ids].sort());
    expect(items.map((i) => i.id)).not.toContain(blockedPost.id);
    expect(items.every((i) => i.repostedBy === null && i.feedItemId === `post:${i.id}`)).toBe(true);
  });

  it("validates query params", async () => {
    const me = await createTestUser();
    for (const query of ["limit=-5", "limit=1.5", "limit=51", "feedType=bogus", "cursor=%25%25", "cursor=eyJ4IjoxfQ"]) {
      const res = await api().get(`/api/post?${query}`).set(authHeader(me.token));
      expect(res.status, query).toBe(400);
    }
  });
});

describe("GET /api/post/bookmarks", () => {
  it("lists bookmarks (replies included) by bookmark time and hides blocked authors", async () => {
    const [me, alice, bob] = await Promise.all([createTestUser(), createTestUser(), createTestUser()]);
    const a = await post(alice, { content: "first apple" });
    const b = await post(bob, { content: "second banana" });
    const r = await post(alice, { content: "a reply apple", parentId: b.id });
    for (const id of [b.id, r.id, a.id]) {
      await api().put(`/api/post/${id}/bookmark`).set(authHeader(me.token)).expect(200);
    }
    const all = await collect(me, "/api/post/bookmarks", 2);
    expect(all.map((p) => p.id)).toEqual([a.id, r.id, b.id]);

    const filtered = await api().get("/api/post/bookmarks?query=apple").set(authHeader(me.token));
    expect(filtered.body.posts.map((p: Item) => p.id)).toEqual([a.id, r.id]);

    await block(bob.id, me.id);
    const after = await api().get("/api/post/bookmarks").set(authHeader(me.token));
    expect(after.body.posts.map((p: Item) => p.id)).toEqual([a.id, r.id]);
  });
});

describe("GET /api/post/tag/:tag", () => {
  it("matches the exact tag only, lowercased without #", async () => {
    const me = await createTestUser();
    const js = await post(me, { content: "I like #JS" });
    await post(me, { content: "I like #javascript and #js_tips" });
    const res = await api()
      .get(`/api/post/tag/${encodeURIComponent("#Js")}`)
      .set(authHeader(me.token));
    expect(res.status).toBe(200);
    expect(res.body.tag).toBe("js");
    expect(res.body.posts.map((p: Item) => p.id)).toEqual([js.id]);
    await api().get("/api/post/tag/%25%25").set(authHeader(me.token)).expect(400);
  });
});

describe("GET /api/post/search", () => {
  it("finds by content and author, paginates, and hides blocked authors", async () => {
    const [me, alice, blocked] = await Promise.all([
      createTestUser(),
      createTestUser({ handler: "needlewoman" }),
      createTestUser(),
    ]);
    const byContent = await post(me, { content: "a needle in a haystack" });
    const byAuthor = await post(alice, { content: "unrelated words" });
    await post(blocked, { content: "blocked needle" });
    await block(me.id, blocked.id);
    await post(me, { content: "nothing here" });

    const all = await collect(me, "/api/post/search?query=needle", 1);
    expect(all.map((p) => p.id).sort()).toEqual([byContent.id, byAuthor.id].sort());

    const pct = await api().get("/api/post/search").query({ query: "100%" }).set(authHeader(me.token));
    expect(pct.status).toBe(200);
    expect(pct.body.posts).toHaveLength(0);
  });

  it("validates the query and cursor", async () => {
    const me = await createTestUser();
    for (const query of [
      {},
      { query: "a" },
      { query: "x".repeat(101) },
      { query: "ok", limit: "-1" },
      { query: "ok", cursor: "eyJvIjo5OTk5fQ" },
    ]) {
      const res = await api().get("/api/post/search").query(query).set(authHeader(me.token));
      expect(res.status, JSON.stringify(query)).toBe(400);
    }
  });
});

describe("GET /api/post/trends", () => {
  it("ranks live tags by distinct authors, without #", async () => {
    const users = await Promise.all(Array.from({ length: 3 }, () => createTestUser()));
    for (let i = 0; i < 5; i += 1) await post(users[0], { content: `#spam #spam #spam ${i}` });
    for (const user of users) await post(user, { content: "#Popular topic" });
    await post(users[1], { content: "#duo" });
    await post(users[2], { content: "#duo" });
    const deleted = await post(users[1], { content: "#ghost" });
    await post(users[2], { content: "#ghost" });
    await api().delete(`/api/post/${deleted.id}`).set(authHeader(users[1].token)).expect(204);
    const old = await post(users[0], { content: "#ancient" });
    await setCreatedAt(old.id, minutesAgo(60 * 24 * 8));

    const res = await api().get("/api/post/trends").set(authHeader(users[0].token));
    expect(res.status).toBe(200);
    expect(res.body.topics.slice(0, 2)).toEqual([
      { tag: "popular", count: 3 },
      { tag: "duo", count: 2 },
    ]);
    const tags = res.body.topics.map((t: { tag: string }) => t.tag);
    expect(tags).toContain("spam");
    expect(tags.indexOf("spam")).toBeGreaterThan(1);
    expect(tags).not.toContain("ancient");
    expect(res.body.topics.find((t: { tag: string }) => t.tag === "ghost")).toEqual({ tag: "ghost", count: 1 });
    expect(tags.every((t: string) => !t.startsWith("#"))).toBe(true);
  });
});

describe("GET /api/post/user/:handler", () => {
  it("posts tab is a timeline with reposts; replies and media tabs filter", async () => {
    const [me, alice, bob] = await Promise.all([createTestUser(), createTestUser(), createTestUser()]);
    const bobPost = await post(bob, { content: "bob" });
    await setCreatedAt(bobPost.id, minutesAgo(60));
    const own = await post(alice, { content: "alice" });
    await setCreatedAt(own.id, minutesAgo(10));
    await api().put(`/api/post/${bobPost.id}/repost`).set(authHeader(alice.token)).expect(200);
    const reply = await post(alice, { content: "reply", parentId: bobPost.id });
    const gif = await post(alice, { gif: { url: "https://media.giphy.com/media/a/giphy.gif" } });

    const res = await api().get(`/api/post/user/${alice.handler.toUpperCase()}`).set(authHeader(me.token));
    expect(res.status).toBe(200);
    expect(res.body.tab).toBe("posts");
    expect(res.body.user).toMatchObject({ id: alice.id, _count: { posts: 2 } });
    expect(res.body.posts.map((p: Item) => [p.id, p.repostedBy?.id ?? null])).toEqual([
      [gif.id, null],
      [bobPost.id, alice.id],
      [own.id, null],
    ]);

    const replies = await api().get(`/api/post/user/${alice.handler}?tab=replies`).set(authHeader(me.token));
    expect(replies.body.posts.map((p: Item) => p.id)).toEqual([reply.id]);
    const media = await api().get(`/api/post/user/${alice.handler}?tab=media`).set(authHeader(me.token));
    expect(media.body.posts.map((p: Item) => p.id)).toEqual([gif.id]);

    // Muting the profile owner does not empty their profile.
    await mute(me.id, alice.id);
    const muted = await api().get(`/api/post/user/${alice.handler}`).set(authHeader(me.token));
    expect(muted.body.posts).toHaveLength(3);
    await api().get(`/api/post/user/${alice.handler}?tab=bogus`).set(authHeader(me.token)).expect(400);
    await api().get("/api/post/user/nobody_here").set(authHeader(me.token)).expect(404);
  });

  it("likes tab is private and ordered by like time", async () => {
    const [me, alice] = await Promise.all([createTestUser(), createTestUser()]);
    const p1 = await post(alice, { content: "1" });
    const p2 = await post(alice, { content: "2" });
    await api().put(`/api/post/${p2.id}/like`).set(authHeader(me.token)).expect(200);
    await api().put(`/api/post/${p1.id}/like`).set(authHeader(me.token)).expect(200);

    const own = await api().get(`/api/post/user/${me.handler}?tab=likes`).set(authHeader(me.token));
    expect(own.status).toBe(200);
    expect(own.body.posts.map((p: Item) => p.id)).toEqual([p1.id, p2.id]);

    const other = await api().get(`/api/post/user/${me.handler}?tab=likes`).set(authHeader(alice.token));
    expect(other.status).toBe(403);
    expect(other.body.code).toBe("likes_private");
  });

  it("returns no posts when there is a block either way", async () => {
    const [me, alice, carol] = await Promise.all([createTestUser(), createTestUser(), createTestUser()]);
    await post(alice, { content: "alice" });
    await post(carol, { content: "carol" });
    await block(me.id, alice.id);
    await block(carol.id, me.id);

    const blocking = await api().get(`/api/post/user/${alice.handler}`).set(authHeader(me.token));
    expect(blocking.status).toBe(200);
    expect(blocking.body.posts).toEqual([]);
    expect(blocking.body.user.relationship).toMatchObject({ blocking: true, blockedBy: false });

    const blockedBy = await api().get(`/api/post/user/${carol.handler}`).set(authHeader(me.token));
    expect(blockedBy.body.posts).toEqual([]);
    expect(blockedBy.body.user.relationship).toMatchObject({ blocking: false, blockedBy: true });
  });
});

describe("visibility of single posts and quotes", () => {
  it("404s for blocked/muted authors and sanitizes quotes of hidden authors", async () => {
    const [me, alice, bob] = await Promise.all([createTestUser(), createTestUser(), createTestUser()]);
    const alicePost = await post(alice, { content: "secret" });
    const quote = await post(bob, { content: "look", quotedPostId: alicePost.id });
    await block(alice.id, me.id);

    await api().get(`/api/post/${alicePost.id}`).set(authHeader(me.token)).expect(404);
    const q = await api().get(`/api/post/${quote.id}`).set(authHeader(me.token));
    expect(q.status).toBe(200);
    expect(q.body.quotedPost).toBeNull();
    expect(q.body.quoteUnavailable).toBe(true);
    expect(JSON.stringify(q.body)).not.toContain("secret");

    const visible = await api().get(`/api/post/${quote.id}`).set(authHeader(bob.token));
    expect(visible.body.quotedPost.content).toBe("secret");
    expect(visible.body.quoteUnavailable).toBe(false);

    await mute(me.id, bob.id);
    await api().get(`/api/post/${quote.id}`).set(authHeader(me.token)).expect(404);
  });
});

describe("GET /api/post/:id/likes/users and /reposts/users", () => {
  it("lists newest first, paginates and hides blocked users; bookmarks list is gone", async () => {
    const [author, a, b, c, viewer] = await Promise.all(Array.from({ length: 5 }, () => createTestUser()));
    const target = await post(author, { content: "popular" });
    for (const user of [a, b, c]) {
      await api().put(`/api/post/${target.id}/like`).set(authHeader(user.token)).expect(200);
      await api().put(`/api/post/${target.id}/repost`).set(authHeader(user.token)).expect(200);
    }
    await prisma.like.update({
      where: { userId_postId: { userId: a.id, postId: target.id } },
      data: { createdAt: minutesAgo(5) },
    });
    await block(viewer.id, b.id);

    const likers = await collect(viewer, `/api/post/${target.id}/likes/users`, 1, "users");
    expect(likers.map((u) => u.id)).toEqual([c.id, a.id]);
    const res = await api().get(`/api/post/${target.id}/likes/users`).set(authHeader(viewer.token));
    expect(res.body.users[0]).toHaveProperty("relationship");
    expect(res.body.users[0]._count).toEqual({ followers: 0, following: 0 });

    const reposters = await api().get(`/api/post/${target.id}/reposts/users`).set(authHeader(viewer.token));
    expect(reposters.body.users.map((u: { id: string }) => u.id)).toEqual([c.id, a.id]);

    await api().get(`/api/post/${target.id}/bookmarks/users`).set(authHeader(viewer.token)).expect(404);
    await block(author.id, viewer.id);
    await api().get(`/api/post/${target.id}/likes/users`).set(authHeader(viewer.token)).expect(404);
  });
});
