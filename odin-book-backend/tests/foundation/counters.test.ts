import { describe, expect, it, vi } from "vitest";
import prisma from "../../src/db/prisma.js";
import { counters, makePost, makeUser } from "./fixtures.js";

describe("follow counter trigger", () => {
  it("locks the affected users in id order, so overlapping follows can't deadlock", async () => {
    const users = await Promise.all(Array.from({ length: 8 }, () => makeUser()));
    const ids = users.map((u) => u.id).sort();
    const ring = ids.map((id, i) => ({ followerId: id, followingId: ids[(i + 1) % ids.length] }));

    for (const write of [
      () => prisma.follows.createMany({ data: ring }),
      () => prisma.follows.deleteMany({ where: { followerId: { in: ids } } }),
    ]) {
      let writing: Promise<unknown> = Promise.resolve();
      await prisma.$transaction(async (tx) => {
        await tx.$queryRaw`SELECT 1 FROM "User" WHERE id = ${ids[0]} FOR NO KEY UPDATE`;
        writing = write().then(() => undefined); // `then` starts it: Prisma promises are lazy
        await vi.waitFor(async () => {
          const [{ n }] = await prisma.$queryRaw<{ n: number }[]>`
            SELECT count(*)::int AS n FROM pg_stat_activity
            WHERE datname = current_database() AND wait_event_type = 'Lock'`;
          expect(n).toBe(1);
        });
        // Waiting for the first id, the write must hold none of the later ones.
        await tx.$queryRaw`SELECT 1 FROM "User" WHERE id = ANY(${ids}) FOR NO KEY UPDATE NOWAIT`;
      });
      await writing;
    }
    const rows = await prisma.user.findMany({ select: { followerCount: true, followingCount: true } });
    expect(rows).toEqual(ids.map(() => ({ followerCount: 0, followingCount: 0 })));
  });
});

describe("post counter triggers", () => {
  it("tracks likes, reposts and bookmarks (single and bulk, insert and delete)", async () => {
    const author = await makeUser();
    const [a, b, c] = await Promise.all([makeUser(), makeUser(), makeUser()]);
    const post = await makePost(author.id);

    await prisma.like.create({ data: { userId: a.id, postId: post.id } });
    await prisma.like.createMany({
      data: [b, c].map((u) => ({ userId: u.id, postId: post.id })),
      skipDuplicates: true,
    });
    // Duplicate insert skipped by ON CONFLICT must not change the count.
    await prisma.like.createMany({ data: [{ userId: a.id, postId: post.id }], skipDuplicates: true });
    await prisma.repost.create({ data: { userId: a.id, postId: post.id } });
    await prisma.bookmark.createMany({ data: [a, b].map((u) => ({ userId: u.id, postId: post.id })) });

    expect(await counters(post.id)).toMatchObject({ likeCount: 3, repostCount: 1, bookmarkCount: 2 });

    await prisma.like.delete({ where: { userId_postId: { userId: a.id, postId: post.id } } });
    await prisma.like.deleteMany({ where: { postId: post.id, userId: { in: [b.id, c.id] } } });
    await prisma.like.deleteMany({ where: { postId: post.id } }); // no rows: still 0
    await prisma.repost.deleteMany({ where: { postId: post.id } });
    await prisma.bookmark.delete({ where: { userId_postId: { userId: b.id, postId: post.id } } });

    expect(await counters(post.id)).toMatchObject({ likeCount: 0, repostCount: 0, bookmarkCount: 1 });
  });

  it("counts a statement touching several posts per post", async () => {
    const author = await makeUser();
    const liker = await makeUser();
    const [p1, p2] = await Promise.all([makePost(author.id), makePost(author.id)]);
    await prisma.like.createMany({
      data: [p1, p2].map((p) => ({ userId: liker.id, postId: p.id })),
    });
    expect((await counters(p1.id)).likeCount).toBe(1);
    expect((await counters(p2.id)).likeCount).toBe(1);
    // Deleting the user cascades to their likes and fixes the counters.
    await prisma.user.delete({ where: { id: liker.id } });
    expect((await counters(p1.id)).likeCount).toBe(0);
    expect((await counters(p2.id)).likeCount).toBe(0);
  });

  it("tracks live replies through soft delete, restore and hard delete", async () => {
    const author = await makeUser();
    const other = await makeUser();
    const root = await makePost(author.id);
    const r1 = await makePost(other.id, { parentId: root.id });
    await makePost(other.id, { parentId: root.id });
    expect((await counters(root.id)).replyCount).toBe(2);

    await prisma.post.update({ where: { id: r1.id }, data: { deletedAt: new Date() } });
    expect((await counters(root.id)).replyCount).toBe(1);

    // Re-soft-deleting (new timestamp) must not double-decrement.
    await prisma.post.update({ where: { id: r1.id }, data: { deletedAt: new Date() } });
    expect((await counters(root.id)).replyCount).toBe(1);

    await prisma.post.update({ where: { id: r1.id }, data: { deletedAt: null } });
    expect((await counters(root.id)).replyCount).toBe(2);

    await prisma.post.delete({ where: { id: r1.id } });
    expect((await counters(root.id)).replyCount).toBe(1);

    // A reply created already-deleted never counts.
    await prisma.post.create({
      data: { authorId: other.id, content: "gone", parentId: root.id, deletedAt: new Date() },
    });
    expect((await counters(root.id)).replyCount).toBe(1);

    // Soft-deleting the parent keeps the replies (D3) and their count.
    await prisma.post.update({ where: { id: root.id }, data: { deletedAt: new Date() } });
    expect(await prisma.post.count({ where: { parentId: root.id } })).toBe(2);
  });

  it("tracks quotes, including re-pointing and soft delete", async () => {
    const author = await makeUser();
    const quoter = await makeUser();
    const original = await makePost(author.id);
    const other = await makePost(author.id);
    const quote = await makePost(quoter.id, { content: "this", quotedPostId: original.id });
    expect((await counters(original.id)).quoteCount).toBe(1);

    await prisma.post.update({ where: { id: quote.id }, data: { quotedPostId: other.id } });
    expect((await counters(original.id)).quoteCount).toBe(0);
    expect((await counters(other.id)).quoteCount).toBe(1);

    await prisma.post.update({ where: { id: quote.id }, data: { deletedAt: new Date() } });
    expect((await counters(other.id)).quoteCount).toBe(0);

    // Hard-deleting the quoted post sets quotedPostId NULL on the quote.
    await prisma.post.update({ where: { id: quote.id }, data: { deletedAt: null } });
    await prisma.post.delete({ where: { id: other.id } });
    const after = await prisma.post.findUniqueOrThrow({ where: { id: quote.id } });
    expect(after.quotedPostId).toBeNull();
  });

  it("updates of unrelated columns leave counters untouched", async () => {
    const author = await makeUser();
    const root = await makePost(author.id);
    await makePost(author.id, { parentId: root.id });
    await prisma.post.update({ where: { id: root.id }, data: { viewCount: { increment: 5 } } });
    await prisma.post.update({ where: { id: root.id }, data: { content: "edited", editedAt: new Date() } });
    expect(await counters(root.id)).toMatchObject({ replyCount: 1, likeCount: 0 });
  });

  it("hard-deleting a post removes its reply subtree (no orphans promoted to roots)", async () => {
    const author = await makeUser();
    const other = await makeUser();
    const root = await makePost(author.id);
    const reply = await makePost(other.id, { parentId: root.id });
    await makePost(author.id, { parentId: reply.id });
    await prisma.post.delete({ where: { id: root.id } });
    expect(await prisma.post.count()).toBe(0);
  });
});
