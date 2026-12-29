import { Prisma } from "@prisma/client";
import { describe, expect, it } from "vitest";
import prisma from "../../src/db/prisma.js";
import { AppError } from "../../src/lib/AppError.js";
import { getFollowCounts, getProfileUserByHandler, queryUsers } from "../../src/lib/serializers/user.js";

let seq = 0;
const makeUser = (handler: string) => {
  seq += 1;
  return prisma.user.create({
    data: {
      email: `${handler}-${seq}@example.com`,
      username: `User ${handler}`,
      handler,
      password: "x",
    },
  });
};

describe("user serializers", () => {
  it("counts followers/following per user with zeros for unknown ids", async () => {
    const [a, b, c] = await Promise.all([makeUser("ser_a"), makeUser("ser_b"), makeUser("ser_c")]);
    await prisma.follows.createMany({
      data: [
        { followerId: a.id, followingId: b.id },
        { followerId: c.id, followingId: b.id },
        { followerId: b.id, followingId: a.id },
      ],
    });

    const counts = await getFollowCounts([a.id, b.id, c.id, "00000000-0000-4000-8000-000000000000"]);
    expect(counts.get(a.id)).toEqual({ followers: 1, following: 1 });
    expect(counts.get(b.id)).toEqual({ followers: 2, following: 1 });
    expect(counts.get(c.id)).toEqual({ followers: 0, following: 1 });
    expect(counts.get("00000000-0000-4000-8000-000000000000")).toEqual({ followers: 0, following: 0 });
  });

  it("serializes list items in the requested order with viewer relationship and no private fields", async () => {
    const [viewer, x, y] = await Promise.all([makeUser("ser_v"), makeUser("ser_x"), makeUser("ser_y")]);
    await prisma.follows.createMany({
      data: [
        { followerId: viewer.id, followingId: y.id },
        { followerId: x.id, followingId: viewer.id },
      ],
    });

    const rows = await queryUsers(
      viewer.id,
      Prisma.sql`SELECT t.id AS "userId", t.ord FROM unnest(${[y.id, x.id]}::text[]) WITH ORDINALITY AS t(id, ord)`,
      Prisma.sql`src.ord`,
    );
    const items = rows.map((row) => row.user);

    expect(items.map((i) => i.id)).toEqual([y.id, x.id]);
    expect(items[0]).toMatchObject({
      relationship: { following: true, followedBy: false },
      _count: { followers: 1, following: 0 },
    });
    expect(items[1]).toMatchObject({
      relationship: { following: false, followedBy: true },
    });
    for (const item of items) {
      expect(item).not.toHaveProperty("email");
      expect(item).not.toHaveProperty("password");
    }
  });

  it("builds a profile by handle case-insensitively, counting live top-level posts only", async () => {
    const [viewer, owner] = await Promise.all([makeUser("ser_viewer2"), makeUser("Ser_Owner")]);
    const root = await prisma.post.create({ data: { authorId: owner.id, content: "root" } });
    await prisma.post.create({ data: { authorId: owner.id, content: "reply", parentId: root.id } });
    await prisma.post.create({
      data: { authorId: owner.id, content: "gone", deletedAt: new Date() },
    });
    await prisma.block.create({ data: { blockerId: owner.id, blockedUserId: viewer.id } });

    const profile = await getProfileUserByHandler(viewer.id, "@ser_owner");
    expect(profile.handler).toBe("Ser_Owner");
    expect(profile._count.posts).toBe(1);
    expect(profile.relationship).toMatchObject({ isSelf: false, blockedBy: true, blocking: false });
    expect(typeof profile.createdAt).toBe("string");
    expect(profile).not.toHaveProperty("email");
  });

  it("throws 404 for an unknown handle", async () => {
    const viewer = await makeUser("ser_viewer3");
    await expect(getProfileUserByHandler(viewer.id, "nobody_here")).rejects.toBeInstanceOf(AppError);
    await expect(getProfileUserByHandler(viewer.id, "nobody_here")).rejects.toMatchObject({ status: 404 });
  });
});
