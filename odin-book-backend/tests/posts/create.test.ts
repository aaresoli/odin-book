import { afterEach, beforeEach, describe, expect, it } from "vitest";
import {
  api,
  authHeader,
  block,
  createTestUser,
  disableCloudinary,
  enableCloudinary,
  mute,
  ownPublicId,
  post,
  prisma,
} from "./support.js";

beforeEach(enableCloudinary);
afterEach(disableCloudinary);

const POST_KEYS = [
  "_count",
  "author",
  "authorId",
  "bookmarks",
  "content",
  "createdAt",
  "editedAt",
  "id",
  "likes",
  "media",
  "parentId",
  "quoteUnavailable",
  "quotedPost",
  "quotedPostId",
  "reposts",
  "viewCount",
  "viewer",
];

describe("POST /api/post", () => {
  it("returns the v2 Post shape", async () => {
    const user = await createTestUser();
    const res = await api().post("/api/post").set(authHeader(user.token)).send({ content: "  hello world  " });
    expect(res.status).toBe(201);
    expect(Object.keys(res.body).sort()).toEqual(POST_KEYS);
    expect(res.body.content).toBe("hello world");
    expect(res.body.editedAt).toBeNull();
    expect(res.body.quoteUnavailable).toBe(false);
    expect(res.body._count).toEqual({ likes: 0, replies: 0, reposts: 0, bookmarks: 0, quotes: 0 });
    expect(res.body.viewer).toEqual({ liked: false, reposted: false, bookmarked: false });
    expect(Object.keys(res.body.author).sort()).toEqual(["avatar", "handler", "id", "username"]);
  });

  it("validates content, ids and emptiness (never falls back to raw input)", async () => {
    const user = await createTestUser();
    const bodies = [
      {},
      { content: "   " },
      { content: "x".repeat(301) },
      { content: "hi", parentId: "not-a-uuid" },
      { content: ["array"] },
      { media: "notjson" },
      { media: [{ publicId: ownPublicId(user.id), type: "PDF" }] },
    ];
    for (const body of bodies) {
      const res = await api().post("/api/post").set(authHeader(user.token)).send(body);
      expect(res.status, JSON.stringify(body)).toBe(400);
      expect(res.body.code).toBe("validation_error");
    }
    expect(await prisma.post.count()).toBe(0);
  });

  it("rejects multipart bodies with 415", async () => {
    const user = await createTestUser();
    const res = await api()
      .post("/api/post")
      .set(authHeader(user.token))
      .field("content", "x".repeat(5000))
      .attach("media", Buffer.from("fake"), "a.png");
    expect(res.status).toBe(415);
    expect(await prisma.post.count()).toBe(0);
  });

  it("stores own uploaded media with server-built URLs, alt text and dimensions", async () => {
    const user = await createTestUser();
    const image = ownPublicId(user.id);
    const video = ownPublicId(user.id);
    const res = await api()
      .post("/api/post")
      .set(authHeader(user.token))
      .send({
        media: [
          { publicId: image, type: "IMAGE", alt: "A cat", width: 800, height: 600 },
          { publicId: video, type: "VIDEO" },
        ],
      });
    expect(res.status).toBe(201);
    expect(res.body.media).toHaveLength(2);
    expect(res.body.media[0]).toMatchObject({
      url: `https://res.cloudinary.com/odin-test-cloud/image/upload/${image}`,
      type: "IMAGE",
      alt: "A cat",
      width: 800,
      height: 600,
    });
    expect(res.body.media[1]).toMatchObject({
      url: `https://res.cloudinary.com/odin-test-cloud/video/upload/${video}`,
      type: "VIDEO",
      alt: null,
    });
    expect(JSON.stringify(res.body)).not.toContain("urlPublicId");
  });

  it("rejects another user's, malformed or wrong-purpose media ids (SEC-01)", async () => {
    const [user, victim] = await Promise.all([createTestUser(), createTestUser()]);
    const foreign = await api()
      .post("/api/post")
      .set(authHeader(user.token))
      .send({ media: [{ publicId: ownPublicId(victim.id), type: "IMAGE" }] });
    expect(foreign.status).toBe(403);

    for (const publicId of [
      "social_media_profile/victim_avatar",
      ownPublicId(user.id, "avatar"),
      "https://evil.example/x.png",
    ]) {
      const res = await api()
        .post("/api/post")
        .set(authHeader(user.token))
        .send({ media: [{ publicId, type: "IMAGE" }] });
      expect(res.status, publicId).toBe(400);
    }
    const dup = ownPublicId(user.id);
    const twice = await api()
      .post("/api/post")
      .set(authHeader(user.token))
      .send({
        media: [
          { publicId: dup, type: "IMAGE" },
          { publicId: dup, type: "IMAGE" },
        ],
      });
    expect(twice.status).toBe(400);
    expect(await prisma.media.count()).toBe(0);
  });

  it("returns 503 for uploaded media when Cloudinary is not configured", async () => {
    disableCloudinary();
    const user = await createTestUser();
    const res = await api()
      .post("/api/post")
      .set(authHeader(user.token))
      .send({ media: [{ publicId: ownPublicId(user.id), type: "IMAGE" }] });
    expect(res.status).toBe(503);
    expect(res.body.code).toBe("uploads_disabled");
  });

  it("accepts Giphy GIFs only (object or legacy string) and caps media at 4 incl. the GIF", async () => {
    const user = await createTestUser();
    const gifUrl = "https://media.giphy.com/media/abc/giphy.gif";
    const res = await api()
      .post("/api/post")
      .set(authHeader(user.token))
      .send({ gif: { url: gifUrl, alt: "dance", width: 200, height: 100 } });
    expect(res.status).toBe(201);
    expect(res.body.media[0]).toMatchObject({ url: gifUrl, type: "GIF", alt: "dance", width: 200 });

    const legacy = await api().post("/api/post").set(authHeader(user.token)).send({ gif: gifUrl });
    expect(legacy.status).toBe(201);
    expect(legacy.body.media[0]).toMatchObject({ url: gifUrl, type: "GIF" });

    for (const url of [
      "https://evil.example/a.gif",
      "javascript:alert(1)",
      "http://media.giphy.com/a.gif",
      "https://giphy.com.evil.example/a.gif",
    ]) {
      const bad = await api().post("/api/post").set(authHeader(user.token)).send({ gif: { url } });
      expect(bad.status, url).toBe(400);
    }

    const five = await api()
      .post("/api/post")
      .set(authHeader(user.token))
      .send({
        media: Array.from({ length: 4 }, () => ({ publicId: ownPublicId(user.id), type: "IMAGE" })),
        gif: { url: gifUrl },
      });
    expect(five.status).toBe(400);
  });

  it("accepts the pre-v2 client body for one release (null ids, GIF inside media)", async () => {
    const [user, other] = await Promise.all([createTestUser(), createTestUser()]);
    const parent = await post(other, { content: "parent" });
    const gifUrl = "https://media.giphy.com/media/legacy/giphy.gif";
    const text = await api()
      .post("/api/post")
      .set(authHeader(user.token))
      .send({ content: "legacy", parentId: null, quotedPostId: null, media: [] });
    expect(text.status).toBe(201);
    expect(text.body.media).toEqual([]);

    const reply = await api()
      .post("/api/post")
      .set(authHeader(user.token))
      .send({
        content: "",
        parentId: parent.id,
        quotedPostId: null,
        media: [{ url: gifUrl, type: "GIF", urlPublicId: null }],
      });
    expect(reply.status).toBe(201);
    expect(reply.body.parentId).toBe(parent.id);
    expect(reply.body.media[0]).toMatchObject({ url: gifUrl, type: "GIF" });

    for (const media of [
      [{ url: "https://evil.example/x.gif", type: "GIF", urlPublicId: null }],
      [{ url: "https://res.cloudinary.com/x/image/upload/a.png", type: "IMAGE", urlPublicId: "social_media/x" }],
    ]) {
      const bad = await api().post("/api/post").set(authHeader(user.token)).send({ content: "x", media });
      expect(bad.status, JSON.stringify(media)).toBe(400);
    }
  });

  it("lets the demo account post text and GIFs but not uploaded media", async () => {
    const demo = await createTestUser({ isDemo: true });
    await api().post("/api/post").set(authHeader(demo.token)).send({ content: "hi" }).expect(201);
    const res = await api()
      .post("/api/post")
      .set(authHeader(demo.token))
      .send({ content: "hi", media: [{ publicId: ownPublicId(demo.id), type: "IMAGE" }] });
    expect(res.status).toBe(403);
    expect(res.body.code).toBe("demo_read_only");
  });
});

describe("replies, quotes and notifications", () => {
  it("notifies REPLY and QUOTE, and does not double-notify a mentioned parent author", async () => {
    const [alice, bob] = await Promise.all([
      createTestUser({ handler: "alice_r" }),
      createTestUser({ handler: "bob_r" }),
    ]);
    const original = await post(alice, { content: "original" });
    const reply = await post(bob, { content: "@alice_r agreed", parentId: original.id });
    expect(reply.parentId).toBe(original.id);
    const quote = await post(bob, { quotedPostId: original.id });
    expect(quote.content).toBeNull();
    expect((quote.quotedPost as { id: string }).id).toBe(original.id);

    const notes = await prisma.notification.findMany({ where: { userId: alice.id }, orderBy: { createdAt: "asc" } });
    expect(notes.map((n) => n.type).sort()).toEqual(["QUOTE", "REPLY"]);
    expect(notes.find((n) => n.type === "QUOTE")?.postId).toBe(quote.id);

    const parent = await prisma.post.findUniqueOrThrow({ where: { id: original.id } });
    expect(parent.replyCount).toBe(1);
    expect(parent.quoteCount).toBe(1);
  });

  it("refuses to reply to or quote posts hidden by a block (either direction) or missing", async () => {
    const [alice, bob, carol] = await Promise.all([createTestUser(), createTestUser(), createTestUser()]);
    const alicePost = await post(alice, { content: "alice" });
    const carolPost = await post(carol, { content: "carol" });
    await block(alice.id, bob.id); // alice blocks bob
    await block(bob.id, carol.id); // bob blocks carol

    for (const body of [
      { content: "x", parentId: alicePost.id },
      { content: "x", quotedPostId: alicePost.id },
      { content: "x", parentId: carolPost.id },
      { content: "x", quotedPostId: carolPost.id },
      { content: "x", parentId: crypto.randomUUID() },
    ]) {
      const res = await api().post("/api/post").set(authHeader(bob.token)).send(body);
      expect(res.status, JSON.stringify(body)).toBe(404);
    }
    expect(await prisma.notification.count()).toBe(0);
  });

  it("mentions: cap of 10, no emails, no blocked or muting recipients, case-insensitive", async () => {
    const author = await createTestUser({ handler: "author_m" });
    const users = await Promise.all(
      Array.from({ length: 12 }, (_, i) => createTestUser({ handler: `m${String(i).padStart(2, "0")}_user` })),
    );
    const handles = users.map((u) => `@${u.handler.toUpperCase()}`).join(" ");
    await post(author, { content: handles.slice(0, 300) });
    const mentioned = await prisma.notification.findMany({ where: { type: "MENTION" } });
    expect(mentioned).toHaveLength(10);

    await prisma.notification.deleteMany();
    const [blocker, muter, emailUser] = await Promise.all([
      createTestUser({ handler: "blocker_m" }),
      createTestUser({ handler: "muter_m" }),
      createTestUser({ handler: "example" }),
    ]);
    await block(blocker.id, author.id);
    await mute(muter.id, author.id);
    await post(author, { content: "@blocker_m @muter_m mail me@example.com" });
    expect(await prisma.notification.count()).toBe(0);
    expect(emailUser).toBeDefined();
  });
});
