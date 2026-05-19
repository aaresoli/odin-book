import { describe, expect, it } from "vitest";
import request from "supertest";
import prisma from "../src/db/prisma.js";
import { authHeader, createTestUser } from "./helpers.js";
import { getTestApp } from "./testApp.js";

const createPost = async (token: string, content: string) =>
  request(getTestApp()).post("/api/post").set(authHeader(token)).send({ content });

describe("POST /api/post", () => {
  it("creates a post", async () => {
    const user = await createTestUser();
    const res = await createPost(user.token, "hello #world");
    expect(res.status).toBe(201);
    expect(res.body.content).toContain("hello");
  });

  it("creates MENTION notifications for @handles", async () => {
    const author = await createTestUser({ handler: "author1" });
    const target = await createTestUser({ handler: "mentioned1" });

    const res = await createPost(author.token, "hey @mentioned1, look at this");
    expect(res.status).toBe(201);

    const notifications = await prisma.notification.findMany({
      where: { userId: target.id },
    });
    expect(notifications.some((n) => n.type === "MENTION")).toBe(true);
  });

  it("rejects empty posts with no media", async () => {
    const user = await createTestUser();
    const res = await request(getTestApp())
      .post("/api/post")
      .set(authHeader(user.token))
      .send({ content: "" });
    expect(res.status).toBe(400);
  });
});

describe("POST /api/post/:postId/likes", () => {
  it("toggles a like", async () => {
    const author = await createTestUser();
    const liker = await createTestUser();
    const created = await createPost(author.token, "like me");
    const postId = created.body.id;

    const like = await request(getTestApp())
      .post(`/api/post/${postId}/likes`)
      .set(authHeader(liker.token));
    expect(like.status).toBe(200);

    const post = await prisma.post.findUnique({
      where: { id: postId },
      include: { likes: true },
    });
    expect(post?.likes.length).toBe(1);

    const unlike = await request(getTestApp())
      .post(`/api/post/${postId}/likes`)
      .set(authHeader(liker.token));
    expect(unlike.status).toBe(200);

    const after = await prisma.post.findUnique({
      where: { id: postId },
      include: { likes: true },
    });
    expect(after?.likes.length).toBe(0);
  });
});

describe("GET /api/post/search", () => {
  it("returns matching posts", async () => {
    const user = await createTestUser();
    await createPost(user.token, "needle in a haystack");

    const res = await request(getTestApp())
      .get("/api/post/search")
      .query({ query: "needle" })
      .set(authHeader(user.token));

    expect(res.status).toBe(200);
    expect(res.body.posts.length).toBeGreaterThan(0);
  });
});

describe("POST /api/post/:postId/bookmarks", () => {
  it("toggles a bookmark", async () => {
    const author = await createTestUser();
    const reader = await createTestUser();
    const created = await createPost(author.token, "bookmark me");
    const postId = created.body.id;

    const bookmark = await request(getTestApp())
      .post(`/api/post/${postId}/bookmarks`)
      .set(authHeader(reader.token));
    expect(bookmark.status).toBe(200);

    const saved = await prisma.bookmark.findUnique({
      where: { userId_postId: { userId: reader.id, postId } },
    });
    expect(saved).not.toBeNull();

    const remove = await request(getTestApp())
      .post(`/api/post/${postId}/bookmarks`)
      .set(authHeader(reader.token));
    expect(remove.status).toBe(200);

    const after = await prisma.bookmark.findUnique({
      where: { userId_postId: { userId: reader.id, postId } },
    });
    expect(after).toBeNull();
  });
});

describe("POST /api/post with quotedPostId", () => {
  it("creates a quote post", async () => {
    const author = await createTestUser();
    const quoter = await createTestUser();
    const original = await createPost(author.token, "original post");
    const postId = original.body.id;

    const res = await request(getTestApp())
      .post("/api/post")
      .set(authHeader(quoter.token))
      .send({ content: "my take", quotedPostId: postId });

    expect(res.status).toBe(201);
    expect(res.body.quotedPostId).toBe(postId);
    expect(res.body.content).toBe("my take");
  });
});

describe("PATCH /api/post/:postId", () => {
  it("updates post content for the author", async () => {
    const user = await createTestUser();
    const created = await createPost(user.token, "before edit");
    const postId = created.body.id;

    const res = await request(getTestApp())
      .patch(`/api/post/${postId}`)
      .set(authHeader(user.token))
      .send({ content: "after edit" });

    expect(res.status).toBe(200);
    expect(res.body.content).toBe("after edit");

    const inDb = await prisma.post.findUnique({ where: { id: postId } });
    expect(inDb?.content).toBe("after edit");
  });

  it("rejects edits from non-authors", async () => {
    const author = await createTestUser();
    const other = await createTestUser();
    const created = await createPost(author.token, "hands off");
    const postId = created.body.id;

    const res = await request(getTestApp())
      .patch(`/api/post/${postId}`)
      .set(authHeader(other.token))
      .send({ content: "hacked" });

    expect(res.status).toBe(404);
  });
});
