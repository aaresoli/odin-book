import type { NotificationType } from "@prisma/client";
import request from "supertest";
import { describe, expect, it } from "vitest";
import prisma from "../../src/db/prisma.js";
import { authHeader, createTestUser, type TestUser } from "../helpers.js";
import { getTestApp } from "../testApp.js";

const get = (viewer: TestUser, path: string) => request(getTestApp()).get(path).set(authHeader(viewer.token));
const post = (viewer: TestUser, path: string) => request(getTestApp()).post(path).set(authHeader(viewer.token));

const notify = (
  userId: string,
  actorId: string,
  type: NotificationType,
  extra: { postId?: string; createdAt?: Date; isRead?: boolean } = {},
) =>
  prisma.notification.create({
    data: { userId, relatedUserId: actorId, type, content: "stale text", ...extra },
  });

describe("GET /api/user/notifications", () => {
  it("returns the v2 shape with fresh actor data and the post author's handle", async () => {
    const [me, actor] = await Promise.all([createTestUser(), createTestUser()]);
    const myPost = await prisma.post.create({ data: { authorId: me.id, content: "mine" } });
    await notify(me.id, actor.id, "LIKE", { postId: myPost.id });
    await prisma.user.update({ where: { id: actor.id }, data: { username: "Renamed" } });

    const res = await get(me, "/api/user/notifications");
    expect(res.status).toBe(200);
    expect(res.body).toMatchObject({ unreadCount: 1, allRead: false, nextCursor: null });
    expect(res.body.notifications[0]).toEqual({
      id: expect.any(String),
      type: "LIKE",
      isRead: false,
      createdAt: expect.any(String),
      actor: { id: actor.id, username: "Renamed", handler: actor.handler, avatar: null },
      post: { id: myPost.id, content: "mine", authorHandler: me.handler },
      content: "stale text",
    });
  });

  it("paginates by (createdAt, id) without skipping same-timestamp rows", async () => {
    const [me, actor] = await Promise.all([createTestUser(), createTestUser()]);
    const posts = await Promise.all(
      Array.from({ length: 5 }, () => prisma.post.create({ data: { authorId: actor.id, content: "@me" } })),
    );
    const sameTime = new Date(Date.UTC(2026, 0, 1));
    await Promise.all(posts.map((p) => notify(me.id, actor.id, "MENTION", { postId: p.id, createdAt: sameTime })));

    const seen: string[] = [];
    let cursor: string | null = null;
    do {
      const res: request.Response = await get(
        me,
        `/api/user/notifications?limit=2${cursor ? `&cursor=${cursor}` : ""}`,
      );
      expect(res.status).toBe(200);
      seen.push(...res.body.notifications.map((n: { id: string }) => n.id));
      cursor = res.body.nextCursor;
    } while (cursor);
    expect(seen).toHaveLength(5);
    expect(new Set(seen).size).toBe(5);
    expect((await get(me, "/api/user/notifications?limit=51")).status).toBe(400);
    expect((await get(me, "/api/user/notifications?cursor=nope")).status).toBe(400);
  });

  it("filters mentions, replies and quotes across pages, keeping the total unread count", async () => {
    const [me, actor] = await Promise.all([createTestUser(), createTestUser()]);
    const types: NotificationType[] = ["MENTION", "LIKE", "REPLY", "FOLLOW", "REPOST", "QUOTE"];
    for (const [i, type] of types.entries()) {
      await notify(me.id, actor.id, type, { createdAt: new Date(Date.UTC(2026, 0, 1 + i)) });
    }
    const first = await get(me, "/api/user/notifications?filter=mentions&limit=2");
    expect(first.body.notifications.map((n: { type: string }) => n.type)).toEqual(["QUOTE", "REPLY"]);
    expect(first.body.unreadCount).toBe(types.length);
    const second = await get(me, `/api/user/notifications?filter=mentions&limit=2&cursor=${first.body.nextCursor}`);
    expect(second.body.notifications.map((n: { type: string }) => n.type)).toEqual(["MENTION"]);
    expect(second.body.nextCursor).toBeNull();
    expect((await get(me, "/api/user/notifications?filter=likes")).status).toBe(400);
  });

  it("hides notifications from blocked/blocking/muted actors and about deleted posts", async () => {
    const [me, blocked, blocker, muted, ok] = await Promise.all(Array.from({ length: 5 }, () => createTestUser()));
    const deletedPost = await prisma.post.create({
      data: { authorId: me.id, content: "gone", deletedAt: new Date() },
    });
    for (const actor of [blocked, blocker, muted, ok]) await notify(me.id, actor.id, "FOLLOW");
    await notify(me.id, ok.id, "LIKE", { postId: deletedPost.id });
    await prisma.block.createMany({
      data: [
        { blockerId: me.id, blockedUserId: blocked.id },
        { blockerId: blocker.id, blockedUserId: me.id },
      ],
    });
    await prisma.mute.create({ data: { muterId: me.id, mutedUserId: muted.id } });

    const res = await get(me, "/api/user/notifications");
    expect(res.body.notifications.map((n: { actor: { id: string } }) => n.actor.id)).toEqual([ok.id]);
    expect(res.body.unreadCount).toBe(1);
    expect((await get(me, "/api/user/notifications/unread-count")).body).toEqual({ count: 1 });
  });
});

describe("unread count and read-all", () => {
  it("stops counting at 100, skipping hidden notifications first", async () => {
    const [me, actor, muted] = await Promise.all([createTestUser(), createTestUser(), createTestUser()]);
    await prisma.mute.create({ data: { muterId: me.id, mutedUserId: muted.id } });
    const add = async (relatedUserId: string, count: number) => {
      const posts = await prisma.post.createManyAndReturn({
        data: Array.from({ length: count }, () => ({ authorId: relatedUserId, content: "@me" })),
        select: { id: true },
      });
      await prisma.notification.createMany({
        data: posts.map(({ id }) => ({
          userId: me.id,
          relatedUserId,
          postId: id,
          type: "MENTION" as const,
          content: "x",
        })),
      });
    };
    const unread = async () => (await get(me, "/api/user/notifications/unread-count")).body.count as number;

    await add(muted.id, 150);
    await add(actor.id, 99);
    expect(await unread()).toBe(99);
    await add(actor.id, 30);
    expect(await unread()).toBe(100);
    const list = await get(me, "/api/user/notifications?limit=1");
    expect(list.body).toMatchObject({ unreadCount: 100, allRead: false });

    await post(me, "/api/user/notifications/read-all");
    expect(await unread()).toBe(0);
  });

  it("counts unread, marks all read (and via the legacy alias)", async () => {
    const [me, actor, other] = await Promise.all([createTestUser(), createTestUser(), createTestUser()]);
    await notify(me.id, actor.id, "FOLLOW");
    await notify(me.id, other.id, "FOLLOW", { isRead: true });
    await notify(other.id, actor.id, "FOLLOW");

    expect((await get(me, "/api/user/notifications/unread-count")).body).toEqual({ count: 1 });
    const readAll = await post(me, "/api/user/notifications/read-all");
    expect(readAll.status).toBe(200);
    expect(readAll.body).toEqual({ success: true });
    expect((await get(me, "/api/user/notifications/unread-count")).body).toEqual({ count: 0 });
    const list = await get(me, "/api/user/notifications");
    expect(list.body).toMatchObject({ unreadCount: 0, allRead: true });
    // Other users' notifications are untouched.
    expect((await get(other, "/api/user/notifications/unread-count")).body).toEqual({ count: 1 });

    expect((await post(other, "/api/user/notifications")).body).toEqual({ success: true });
    expect((await get(other, "/api/user/notifications/unread-count")).body).toEqual({ count: 0 });
  });
});
