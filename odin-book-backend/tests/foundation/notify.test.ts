import { beforeEach, describe, expect, it, vi } from "vitest";

const published: Array<{ userId: string; event: string; payload: unknown }> = [];
vi.mock("../../src/lib/realtime.js", () => ({
  publishRealtimeEvent: vi.fn((userId: string, event: string, payload: unknown) => {
    published.push({ userId, event, payload });
    return Promise.resolve();
  }),
}));

// setup.ts builds the app, which already imported notify.ts with the real realtime module;
// re-import so notify.ts binds to the mock above.
vi.resetModules();

const { default: prisma } = await import("../../src/db/prisma.js");
const {
  RealtimeOutbox,
  createNotifications,
  publishAfterCommit,
  removeNotifications,
  removeNotificationsBetween,
  removePostNotifications,
  runWithRealtime,
} = await import("../../src/modules/notifications/notify.js");
const { makePost, makeUser } = await import("./fixtures.js");

beforeEach(() => {
  published.length = 0;
});

describe("notify helpers", () => {
  it("creates deduped notifications and publishes only after commit", async () => {
    const [author, fan] = await Promise.all([makeUser(), makeUser()]);
    const post = await makePost(author.id);
    const like = {
      type: "LIKE" as const,
      recipientId: author.id,
      actorId: fan.id,
      postId: post.id,
      content: "x liked",
    };
    const follow = { type: "FOLLOW" as const, recipientId: author.id, actorId: fan.id, content: "x followed" };

    const ids = await runWithRealtime(async (tx, outbox) => {
      const created = await createNotifications(tx, outbox, [like, like, follow]);
      expect(published).toHaveLength(0); // nothing before commit
      return created;
    });
    expect(ids).toHaveLength(2);
    expect(published.map((p) => p.event)).toEqual(["notification", "notification"]);
    expect(published[0].userId).toBe(author.id);

    // A second attempt (e.g. a racing request) is a no-op.
    published.length = 0;
    const again = await runWithRealtime((tx, outbox) => createNotifications(tx, outbox, [like, follow]));
    expect(again).toEqual([]);
    expect(published).toHaveLength(0);
    expect(await prisma.notification.count()).toBe(2);
  });

  it("publishes nothing when the transaction rolls back", async () => {
    const [author, fan] = await Promise.all([makeUser(), makeUser()]);
    await expect(
      runWithRealtime(async (tx, outbox) => {
        await createNotifications(tx, outbox, [
          { type: "FOLLOW", recipientId: author.id, actorId: fan.id, content: "f" },
        ]);
        throw new Error("boom");
      }),
    ).rejects.toThrow("boom");
    expect(published).toHaveLength(0);
    expect(await prisma.notification.count()).toBe(0);
  });

  it("skips self, blocked (either way) and muted actors", async () => {
    const [me, ok, blockedByMe, blockingMe, mutedByMe] = await Promise.all([
      makeUser(),
      makeUser(),
      makeUser(),
      makeUser(),
      makeUser(),
    ]);
    await prisma.block.createMany({
      data: [
        { blockerId: me.id, blockedUserId: blockedByMe.id },
        { blockerId: blockingMe.id, blockedUserId: me.id },
      ],
    });
    await prisma.mute.create({ data: { muterId: me.id, mutedUserId: mutedByMe.id } });
    const follow = (actorId: string) => ({ type: "FOLLOW" as const, recipientId: me.id, actorId, content: "f" });

    const ids = await createNotifications(prisma, null, [
      follow(me.id),
      follow(ok.id),
      follow(blockedByMe.id),
      follow(blockingMe.id),
      follow(mutedByMe.id),
    ]);
    expect(ids).toHaveLength(1);
    const rows = await prisma.notification.findMany();
    expect(rows.map((r) => r.relatedUserId)).toEqual([ok.id]);
  });

  it("removal helpers delete by actor/type/post and between a pair", async () => {
    const [a, b, c] = await Promise.all([makeUser(), makeUser(), makeUser()]);
    const postA = await makePost(a.id);
    const postB = await makePost(b.id);
    await createNotifications(prisma, null, [
      { type: "LIKE", recipientId: a.id, actorId: b.id, postId: postA.id, content: "l" },
      { type: "REPOST", recipientId: a.id, actorId: b.id, postId: postA.id, content: "r" },
      { type: "FOLLOW", recipientId: a.id, actorId: b.id, content: "f" },
      { type: "FOLLOW", recipientId: b.id, actorId: a.id, content: "f" },
      { type: "LIKE", recipientId: b.id, actorId: c.id, postId: postB.id, content: "l" },
      { type: "FOLLOW", recipientId: c.id, actorId: a.id, content: "f" },
    ]);

    expect(await removeNotifications(prisma, { type: "LIKE", actorId: b.id, postId: postA.id })).toBe(1);
    expect(await removeNotifications(prisma, { type: "FOLLOW", actorId: a.id, recipientId: c.id })).toBe(1);
    expect(await removePostNotifications(prisma, postB.id)).toBe(1);
    expect(await removeNotificationsBetween(prisma, a.id, b.id)).toBe(3);
    expect(await prisma.notification.count()).toBe(0);
  });

  it("publishAfterCommit flushes once work resolves; outbox flush never throws", async () => {
    const result = await publishAfterCommit((outbox) => {
      outbox.add("u1", "message:typing", { fromUserId: "u2" });
      expect(published).toHaveLength(0);
      return Promise.resolve(42);
    });
    expect(result).toBe(42);
    expect(published).toEqual([{ userId: "u1", event: "message:typing", payload: { fromUserId: "u2" } }]);

    const { publishRealtimeEvent } = await import("../../src/lib/realtime.js");
    vi.mocked(publishRealtimeEvent).mockRejectedValueOnce(new Error("redis down"));
    const outbox = new RealtimeOutbox();
    outbox.add("u1", "notification", {});
    await expect(outbox.flush()).resolves.toBeUndefined();
    expect(outbox.size).toBe(0);
  });
});
