import request from "supertest";
import { describe, expect, it } from "vitest";
import prisma from "../../src/db/prisma.js";
import { searchUsers } from "../../src/modules/users/users.service.js";
import { authHeader, createTestUser, type TestUser } from "../helpers.js";
import { getTestApp } from "../testApp.js";

const get = (viewer: TestUser, path: string) => request(getTestApp()).get(path).set(authHeader(viewer.token));
const ids = (res: request.Response) => res.body.users.map((u: { id: string }) => u.id);

const follow = (followerId: string, followingId: string, createdAt: Date) =>
  prisma.follows.create({ data: { followerId, followingId, createdAt } });
const block = (blockerId: string, blockedUserId: string) => prisma.block.create({ data: { blockerId, blockedUserId } });

describe("GET /api/user/:handler", () => {
  it("returns a ProfileUser with relationship and counts; static routes win", async () => {
    const [me, alice] = await Promise.all([createTestUser(), createTestUser({ handler: "alice_p" })]);
    await follow(me.id, alice.id, new Date());
    await prisma.post.create({ data: { authorId: alice.id, content: "top" } });

    const res = await get(me, "/api/user/ALICE_P");
    expect(res.status).toBe(200);
    expect(res.body).toMatchObject({
      id: alice.id,
      handler: "alice_p",
      _count: { followers: 1, following: 0, posts: 1 },
      relationship: { isSelf: false, following: true, followedBy: false, blocking: false, blockedBy: false },
    });
    expect(res.body.email).toBeUndefined();
    expect(res.body.password).toBeUndefined();

    expect((await get(me, "/api/user/@alice_p")).body.id).toBe(alice.id);
    expect((await get(me, "/api/user/nobody_here")).status).toBe(404);
    expect((await get(me, "/api/user/bad-handle!")).status).toBe(404);

    const own = await get(me, "/api/user/me");
    expect(own.body).toMatchObject({ id: me.id, relationship: { isSelf: true } });
    expect((await get(me, "/api/user/notifications")).body.notifications).toEqual([]);
    expect((await get(me, "/api/user/suggested")).body.users).toBeInstanceOf(Array);
  });

  it("tells a blocked viewer why via relationship", async () => {
    const [me, alice] = await Promise.all([createTestUser(), createTestUser()]);
    await block(alice.id, me.id);
    const res = await get(me, `/api/user/${alice.handler}`);
    expect(res.status).toBe(200);
    expect(res.body.relationship).toMatchObject({ blockedBy: true, blocking: false });
  });
});

describe("GET /api/user/:handler/followers|following", () => {
  it("orders by follow time (newest first) and paginates without overlap", async () => {
    const [viewer, owner] = await Promise.all([createTestUser(), createTestUser()]);
    const fans = await Promise.all(Array.from({ length: 5 }, () => createTestUser()));
    const base = Date.UTC(2026, 0, 1);
    // Follow times deliberately not in creation order; two share a timestamp (id tie-break).
    const times = [3, 1, 4, 1, 5].map((s) => new Date(base + s * 1000));
    await Promise.all(fans.map((fan, i) => follow(fan.id, owner.id, times[i])));
    await Promise.all(fans.map((fan, i) => follow(owner.id, fan.id, times[i])));

    const expected = fans
      .map((fan, i) => ({ id: fan.id, t: times[i].getTime() }))
      .sort((a, b) => b.t - a.t || (a.id < b.id ? 1 : -1))
      .map((x) => x.id);

    for (const side of ["followers", "following"]) {
      const seen: string[] = [];
      let cursor: string | null = null;
      do {
        const res: request.Response = await get(
          viewer,
          `/api/user/${owner.handler}/${side}?limit=2${cursor ? `&cursor=${cursor}` : ""}`,
        );
        expect(res.status).toBe(200);
        seen.push(...ids(res));
        cursor = res.body.nextCursor;
      } while (cursor);
      expect(seen).toEqual(expected);
    }
  });

  it("hides users in a block relationship with the viewer, and the whole list when blocked", async () => {
    const [viewer, owner, hidden, shown] = await Promise.all([
      createTestUser(),
      createTestUser(),
      createTestUser(),
      createTestUser(),
    ]);
    await follow(hidden.id, owner.id, new Date());
    await follow(shown.id, owner.id, new Date());
    await block(hidden.id, viewer.id);

    const res = await get(viewer, `/api/user/${owner.handler}/followers`);
    expect(ids(res)).toEqual([shown.id]);
    expect(res.body.users[0]).toMatchObject({ relationship: { following: false }, followers: [] });

    await block(viewer.id, owner.id);
    const blocked = await get(viewer, `/api/user/${owner.handler}/followers`);
    expect(blocked.body).toEqual({ users: [], nextCursor: null });
    expect((await get(viewer, "/api/user/nobody_x/followers")).status).toBe(404);
  });
});

describe("GET /api/user/search", () => {
  it("gives up after the search pool's 2 s with a friendly 400", async () => {
    const viewer = await createTestUser();
    await prisma.$transaction(
      async (tx) => {
        await tx.$executeRaw`LOCK TABLE "User" IN ACCESS EXCLUSIVE MODE`;
        const started = Date.now();
        await expect(searchUsers(viewer.id, "raven", 10)).rejects.toMatchObject({
          status: 400,
          message: "Search took too long; try a more specific query",
        });
        expect(Date.now() - started).toBeLessThan(4_000);
      },
      { timeout: 15_000 },
    );
  });

  it("ranks exact and prefix handle matches first and hides blocked users", async () => {
    const viewer = await createTestUser();
    const [exact, prefix, contains, nameOnly, blocked] = await Promise.all([
      createTestUser({ handler: "ravenx", username: "Somebody" }),
      createTestUser({ handler: "ravenx_fan", username: "Fan" }),
      createTestUser({ handler: "the_ravenx", username: "Other" }),
      createTestUser({ handler: "zzz_unrelated", username: "Ravenx Lover" }),
      createTestUser({ handler: "ravenx_blk", username: "Blocked" }),
    ]);
    await block(blocked.id, viewer.id);

    const res = await get(viewer, "/api/user/search?query=@RavenX");
    expect(res.status).toBe(200);
    const result = ids(res);
    expect(result[0]).toBe(exact.id);
    expect(result).toEqual(expect.arrayContaining([prefix.id, contains.id, nameOnly.id]));
    expect(result.indexOf(prefix.id)).toBeLessThan(result.indexOf(contains.id));
    expect(result).not.toContain(blocked.id);
    expect(result).not.toContain(viewer.id);

    expect((await get(viewer, "/api/user/search?query=r")).body).toEqual({ users: [] });
    expect((await get(viewer, "/api/user/search?query=ravenx&limit=2")).body.users).toHaveLength(2);
    expect((await get(viewer, `/api/user/search?query=${"a".repeat(101)}`)).status).toBe(400);
    // LIKE wildcards are matched literally.
    expect((await get(viewer, "/api/user/search?query=%25%25")).body.users).toEqual([]);
  });
});

describe("GET /api/user/suggested", () => {
  it("excludes self, followed, muted and block-related users; prefers mutual connections", async () => {
    const viewer = await createTestUser();
    const [friend, followed, muted, blocker, popular, mutual] = await Promise.all(
      Array.from({ length: 6 }, () => createTestUser()),
    );
    const now = new Date();
    await follow(viewer.id, friend.id, now);
    await follow(viewer.id, followed.id, now);
    await prisma.mute.create({ data: { muterId: viewer.id, mutedUserId: muted.id } });
    await block(blocker.id, viewer.id);
    // `popular` has more followers, but `mutual` is followed by someone the viewer follows.
    await follow(muted.id, popular.id, now);
    await follow(blocker.id, popular.id, now);
    await follow(friend.id, mutual.id, now);
    await follow(followed.id, mutual.id, now);
    await follow(muted.id, mutual.id, now);
    await follow(blocker.id, mutual.id, now);
    await follow(followed.id, popular.id, now);

    const res = await get(viewer, "/api/user/suggested?limit=10");
    expect(res.status).toBe(200);
    const result = ids(res);
    expect(result[0]).toBe(mutual.id);
    expect(result).toContain(popular.id);
    for (const excluded of [viewer.id, friend.id, followed.id, muted.id, blocker.id]) {
      expect(result).not.toContain(excluded);
    }
    expect((await get(viewer, "/api/user/suggested?limit=1")).body.users).toHaveLength(1);
    expect((await get(viewer, "/api/user/suggested?limit=0")).status).toBe(400);
  });
});

describe("legacy GET /api/user", () => {
  it("still returns a bare array of visible users", async () => {
    const [viewer, other, blocker] = await Promise.all([createTestUser(), createTestUser(), createTestUser()]);
    await block(blocker.id, viewer.id);
    const res = await get(viewer, "/api/user");
    expect(res.status).toBe(200);
    expect(Array.isArray(res.body)).toBe(true);
    const result = res.body.map((u: { id: string }) => u.id);
    expect(result).toContain(other.id);
    expect(result).not.toContain(blocker.id);
    expect(result).not.toContain(viewer.id);
  });
});
