import { randomUUID } from "node:crypto";
import request from "supertest";
import { describe, expect, it } from "vitest";
import prisma from "../../src/db/prisma.js";
import { subscribeToRealtimeEvents, type RealtimeMessage } from "../../src/lib/realtime.js";
import { authHeader, createTestUser, type TestUser } from "../helpers.js";
import { getTestApp } from "../testApp.js";

const api = () => request(getTestApp());

const put = (actor: TestUser, path: string) => api().put(path).set(authHeader(actor.token));
const del = (actor: TestUser, path: string) => api().delete(path).set(authHeader(actor.token));
const post = (actor: TestUser, path: string) => api().post(path).set(authHeader(actor.token));

const follows = (a: string, b: string) =>
  prisma.follows.count({ where: { followerId: a, followingId: b } });

describe("PUT/DELETE /api/user/:id/follow", () => {
  it("is idempotent and returns the resulting state", async () => {
    const [a, b] = await Promise.all([createTestUser(), createTestUser()]);

    const first = await put(a, `/api/user/${b.id}/follow`);
    expect(first.status).toBe(200);
    expect(first.body).toEqual({ following: true, followerCount: 1 });
    const again = await put(a, `/api/user/${b.id}/follow`);
    expect(again.body).toEqual({ following: true, followerCount: 1 });

    const off = await del(a, `/api/user/${b.id}/follow`);
    expect(off.body).toEqual({ following: false, followerCount: 0 });
    const offAgain = await del(a, `/api/user/${b.id}/follow`);
    expect(offAgain.status).toBe(200);
    expect(offAgain.body).toEqual({ following: false, followerCount: 0 });
  });

  it("survives parallel requests without errors or duplicates", async () => {
    const [a, b] = await Promise.all([createTestUser(), createTestUser()]);
    const results = await Promise.all(
      Array.from({ length: 8 }, () => put(a, `/api/user/${b.id}/follow`)),
    );
    expect(results.map((r) => r.status)).toEqual(Array(8).fill(200));
    expect(await follows(a.id, b.id)).toBe(1);
    expect(await prisma.notification.count({ where: { userId: b.id, type: "FOLLOW" } })).toBe(1);

    const mixed = await Promise.all(
      Array.from({ length: 8 }, (_, i) =>
        i % 2 ? put(a, `/api/user/${b.id}/mute`) : put(a, `/api/user/${b.id}/block`),
      ),
    );
    expect(mixed.every((r) => r.status === 200)).toBe(true);
  });

  it("creates one FOLLOW notification, published after commit, and throttles re-follows", async () => {
    const [a, b] = await Promise.all([createTestUser(), createTestUser()]);
    const events: RealtimeMessage[] = [];
    const unsubscribe = subscribeToRealtimeEvents(b.id, (m) => events.push(m));
    try {
      await put(a, `/api/user/${b.id}/follow`);
      const notification = await prisma.notification.findFirstOrThrow({
        where: { userId: b.id, type: "FOLLOW", relatedUserId: a.id },
      });
      expect(events).toEqual([
        { event: "notification", payload: { notificationId: notification.id, type: "FOLLOW" } },
      ]);

      // Unfollow removes the notification; following again within the window does not re-notify.
      await del(a, `/api/user/${b.id}/follow`);
      expect(await prisma.notification.count({ where: { userId: b.id } })).toBe(0);
      await put(a, `/api/user/${b.id}/follow`);
      expect(await prisma.notification.count({ where: { userId: b.id } })).toBe(0);
      expect(events).toHaveLength(1);
    } finally {
      unsubscribe();
    }
  });

  it("rejects self (400), unknown (404) and malformed (404) targets", async () => {
    const a = await createTestUser();
    expect((await put(a, `/api/user/${a.id}/follow`)).status).toBe(400);
    const missing = await put(a, `/api/user/${randomUUID()}/follow`);
    expect(missing.status).toBe(404);
    expect(missing.body.code).toBe("not_found");
    expect((await put(a, "/api/user/not-a-uuid/follow")).status).toBe(404);
    expect((await put(a, `/api/user/${randomUUID()}/mute`)).status).toBe(404);
    expect((await put(a, `/api/user/${randomUUID()}/block`)).status).toBe(404);
  });

  it("forbids following in either block direction", async () => {
    const [a, b] = await Promise.all([createTestUser(), createTestUser()]);
    await put(a, `/api/user/${b.id}/block`);
    const blockedSide = await put(b, `/api/user/${a.id}/follow`);
    expect(blockedSide.status).toBe(403);
    expect(blockedSide.body.code).toBe("forbidden");
    expect((await put(a, `/api/user/${b.id}/follow`)).status).toBe(403);
    expect(await follows(b.id, a.id)).toBe(0);
  });

  it("keeps the legacy toggle with its response shape", async () => {
    const [a, b] = await Promise.all([createTestUser(), createTestUser()]);
    const on = await post(a, `/api/user/${b.id}/follow`);
    expect(on.body).toMatchObject({ success: true, following: true, followerCount: 1 });
    const off = await post(a, `/api/user/${b.id}/follow`);
    expect(off.body).toMatchObject({ success: true, following: false, followerCount: 0 });
  });
});

describe("PUT/DELETE /api/user/:id/mute", () => {
  it("is idempotent; the legacy toggle returns { success, active }", async () => {
    const [a, b] = await Promise.all([createTestUser(), createTestUser()]);
    expect((await put(a, `/api/user/${b.id}/mute`)).body).toEqual({ muting: true });
    expect((await put(a, `/api/user/${b.id}/mute`)).body).toEqual({ muting: true });
    expect(await prisma.mute.count({ where: { muterId: a.id } })).toBe(1);
    expect((await del(a, `/api/user/${b.id}/mute`)).body).toEqual({ muting: false });
    expect((await del(a, `/api/user/${b.id}/mute`)).body).toEqual({ muting: false });

    expect((await post(a, `/api/user/${b.id}/mute`)).body).toEqual({ success: true, active: true });
    expect((await post(a, `/api/user/${b.id}/mute`)).body).toEqual({ success: true, active: false });
    expect((await put(a, `/api/user/${a.id}/mute`)).status).toBe(400);
  });
});

describe("PUT/DELETE /api/user/:id/block", () => {
  it("removes follows and notifications in both directions", async () => {
    const [a, b] = await Promise.all([createTestUser(), createTestUser()]);
    await put(a, `/api/user/${b.id}/follow`);
    await put(b, `/api/user/${a.id}/follow`);
    expect(await prisma.notification.count()).toBe(2);

    const res = await put(a, `/api/user/${b.id}/block`);
    expect(res.body).toEqual({ blocking: true });
    expect(await follows(a.id, b.id)).toBe(0);
    expect(await follows(b.id, a.id)).toBe(0);
    expect(await prisma.notification.count()).toBe(0);

    expect((await put(a, `/api/user/${b.id}/block`)).body).toEqual({ blocking: true });
    expect((await del(a, `/api/user/${b.id}/block`)).body).toEqual({ blocking: false });
    expect((await del(a, `/api/user/${b.id}/block`)).body).toEqual({ blocking: false });
    // Unblocked: following works again.
    expect((await put(b, `/api/user/${a.id}/follow`)).status).toBe(200);
  });

  it("keeps the legacy toggle", async () => {
    const [a, b] = await Promise.all([createTestUser(), createTestUser()]);
    expect((await post(a, `/api/user/${b.id}/block`)).body).toEqual({ success: true, active: true });
    expect((await post(a, `/api/user/${b.id}/block`)).body).toEqual({ success: true, active: false });
  });
});

describe("GET /api/user/me/muted and /me/blocked", () => {
  it("lists the viewer's mutes/blocks newest first with keyset pagination", async () => {
    const me = await createTestUser();
    const others = await Promise.all([createTestUser(), createTestUser(), createTestUser()]);
    for (const [i, other] of others.entries()) {
      await put(me, `/api/user/${other.id}/mute`);
      await put(me, `/api/user/${other.id}/block`);
      const createdAt = new Date(Date.UTC(2026, 0, 1, 0, 0, i));
      await prisma.mute.updateMany({ where: { mutedUserId: other.id }, data: { createdAt } });
      await prisma.block.updateMany({ where: { blockedUserId: other.id }, data: { createdAt } });
    }
    for (const list of ["muted", "blocked"]) {
      const first = await api().get(`/api/user/me/${list}?limit=2`).set(authHeader(me.token));
      expect(first.status).toBe(200);
      expect(first.body.users.map((u: { id: string }) => u.id)).toEqual([others[2].id, others[1].id]);
      expect(first.body.users[0]).toMatchObject({
        handler: others[2].handler,
        _count: { followers: 0, following: 0 },
        relationship: { following: false, followedBy: false },
      });
      const second = await api()
        .get(`/api/user/me/${list}?limit=2&cursor=${first.body.nextCursor}`)
        .set(authHeader(me.token));
      expect(second.body.users.map((u: { id: string }) => u.id)).toEqual([others[0].id]);
      expect(second.body.nextCursor).toBeNull();
    }
    const bad = await api().get("/api/user/me/muted?cursor=%%%").set(authHeader(me.token));
    expect(bad.status).toBe(400);
  });
});

describe("POST /api/user/:id/report", () => {
  it("validates, dedupes and returns { success: true }", async () => {
    const [a, b] = await Promise.all([createTestUser(), createTestUser()]);
    const res = await post(a, `/api/user/${b.id}/report`).send({ reason: "Spam account" });
    expect(res.status).toBe(201);
    expect(res.body).toEqual({ success: true });
    const parallel = await Promise.all(
      Array.from({ length: 4 }, () => post(a, `/api/user/${b.id}/report`).send({})),
    );
    expect(parallel.every((r) => r.status === 201)).toBe(true);
    expect(await prisma.report.count({ where: { reporterId: a.id, targetUserId: b.id } })).toBe(1);

    expect((await post(a, `/api/user/${b.id}/report`).send({ reason: "x".repeat(281) })).status).toBe(400);
    expect((await post(a, `/api/user/${a.id}/report`).send({})).status).toBe(400);
    expect((await post(a, `/api/user/${randomUUID()}/report`).send({})).status).toBe(404);
  });
});
