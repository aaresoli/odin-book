import { describe, expect, it } from "vitest";
import prisma from "../../src/db/prisma.js";
import {
  assertCanInteract,
  assertUserExists,
  getHiddenUserIds,
  getRelationship,
  getRelationships,
  isPostHiddenFor,
  postVisibilityWhere,
  userVisibilityWhere,
} from "../../src/lib/relationships.js";
import { makePost, makeUser } from "./fixtures.js";

const MISSING = "00000000-0000-4000-8000-000000000000";

describe("relationship helpers", () => {
  it("getRelationship reports every flag from the viewer's side", async () => {
    const [me, friend, muted, blocked, blocker] = await Promise.all([
      makeUser(),
      makeUser(),
      makeUser(),
      makeUser(),
      makeUser(),
    ]);
    await prisma.follows.createMany({
      data: [
        { followerId: me.id, followingId: friend.id },
        { followerId: friend.id, followingId: me.id },
      ],
    });
    await prisma.mute.create({ data: { muterId: me.id, mutedUserId: muted.id } });
    await prisma.block.createMany({
      data: [
        { blockerId: me.id, blockedUserId: blocked.id },
        { blockerId: blocker.id, blockedUserId: me.id },
      ],
    });

    expect(await getRelationship(me.id, friend.id)).toEqual({
      isSelf: false,
      following: true,
      followedBy: true,
      muting: false,
      blocking: false,
      blockedBy: false,
    });
    expect(await getRelationship(me.id, me.id)).toMatchObject({ isSelf: true, following: false });
    const map = await getRelationships(me.id, [muted.id, blocked.id, blocker.id, MISSING]);
    expect(map.get(muted.id)).toMatchObject({ muting: true, blocking: false });
    expect(map.get(blocked.id)).toMatchObject({ blocking: true, blockedBy: false });
    expect(map.get(blocker.id)).toMatchObject({ blocking: false, blockedBy: true });
    expect(map.get(MISSING)).toMatchObject({ isSelf: false, following: false });
  });

  it("assertCanInteract: 404 for missing users, 403 for blocks either way", async () => {
    const [me, other, blocked, blocker] = await Promise.all([makeUser(), makeUser(), makeUser(), makeUser()]);
    await prisma.block.createMany({
      data: [
        { blockerId: me.id, blockedUserId: blocked.id },
        { blockerId: blocker.id, blockedUserId: me.id },
      ],
    });
    await expect(assertCanInteract(me.id, other.id)).resolves.toBeUndefined();
    await expect(assertCanInteract(me.id, me.id)).resolves.toBeUndefined();
    await expect(assertCanInteract(me.id, MISSING)).rejects.toMatchObject({ status: 404 });
    await expect(assertCanInteract(me.id, blocked.id)).rejects.toMatchObject({ status: 403, code: "forbidden" });
    await expect(assertCanInteract(me.id, blocker.id)).rejects.toMatchObject({ status: 403 });
    await expect(assertUserExists(MISSING)).rejects.toMatchObject({ status: 404, code: "not_found" });
  });

  it("visibility filters hide deleted posts, blocks both ways and the viewer's mutes", async () => {
    const [me, friend, muted, blocked, blocker] = await Promise.all([
      makeUser(),
      makeUser(),
      makeUser(),
      makeUser(),
      makeUser(),
    ]);
    await prisma.mute.create({ data: { muterId: me.id, mutedUserId: muted.id } });
    await prisma.block.createMany({
      data: [
        { blockerId: me.id, blockedUserId: blocked.id },
        { blockerId: blocker.id, blockedUserId: me.id },
      ],
    });
    const visible = await makePost(friend.id);
    const own = await makePost(me.id);
    await prisma.post.create({ data: { authorId: friend.id, content: "gone", deletedAt: new Date() } });
    const mutedPost = await makePost(muted.id);
    await makePost(blocked.id);
    await makePost(blocker.id);

    const posts = await prisma.post.findMany({ where: postVisibilityWhere(me.id), select: { id: true } });
    expect(posts.map((p) => p.id).sort()).toEqual([visible.id, own.id].sort());

    // Mute is one-directional: the muted user still sees my posts.
    const theirView = await prisma.post.findMany({ where: postVisibilityWhere(muted.id), select: { id: true } });
    expect(theirView.map((p) => p.id)).toContain(own.id);
    expect(theirView.map((p) => p.id)).toContain(mutedPost.id);

    const users = await prisma.user.findMany({ where: userVisibilityWhere(me.id), select: { id: true } });
    expect(users.map((u) => u.id).sort()).toEqual([me.id, friend.id, muted.id].sort());

    const hidden = await getHiddenUserIds(me.id);
    expect([...hidden].sort()).toEqual([muted.id, blocked.id, blocker.id].sort());
    expect(isPostHiddenFor({ authorId: friend.id, deletedAt: null }, hidden)).toBe(false);
    expect(isPostHiddenFor({ authorId: muted.id, deletedAt: null }, hidden)).toBe(true);
    expect(isPostHiddenFor({ authorId: friend.id, deletedAt: new Date() }, hidden)).toBe(true);
    expect(isPostHiddenFor(null, hidden)).toBe(true);
  });
});
