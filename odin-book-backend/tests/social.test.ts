import { describe, expect, it } from "vitest";
import request from "supertest";
import { authHeader, createTestUser } from "./helpers.js";
import { getTestApp } from "./testApp.js";

describe("POST /api/user/:userId/follow", () => {
  it("toggles follow state", async () => {
    const follower = await createTestUser();
    const target = await createTestUser();

    const follow = await request(getTestApp())
      .post(`/api/user/${target.id}/follow`)
      .set(authHeader(follower.token));
    expect(follow.status).toBe(200);
    expect(follow.body.following).toBe(true);

    const unfollow = await request(getTestApp())
      .post(`/api/user/${target.id}/follow`)
      .set(authHeader(follower.token));
    expect(unfollow.status).toBe(200);
    expect(unfollow.body.following).toBe(false);
  });
});

describe("GET /api/user/:handler/followers", () => {
  it("lists followers", async () => {
    const a = await createTestUser({ handler: "user_a" });
    const b = await createTestUser({ handler: "user_b" });

    await request(getTestApp())
      .post(`/api/user/${a.id}/follow`)
      .set(authHeader(b.token));

    const res = await request(getTestApp())
      .get(`/api/user/${a.handler}/followers`)
      .set(authHeader(a.token));

    expect(res.status).toBe(200);
    expect(res.body.users.some((u: { handler: string }) => u.handler === "user_b")).toBe(true);
  });
});

describe("POST /api/user/:userId/block", () => {
  it("hides blocked author posts from home feed", async () => {
    const blocker = await createTestUser();
    const blocked = await createTestUser();

    await request(getTestApp())
      .post("/api/post")
      .set(authHeader(blocked.token))
      .send({ content: "you should not see this" });

    await request(getTestApp())
      .post(`/api/user/${blocked.id}/block`)
      .set(authHeader(blocker.token));

    const feed = await request(getTestApp())
      .get("/api/post")
      .set(authHeader(blocker.token));

    expect(feed.status).toBe(200);
    const ids = feed.body.posts.map((p: { author: { id: string } }) => p.author.id);
    expect(ids).not.toContain(blocked.id);
  });
});
