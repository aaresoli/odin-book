import { randomUUID } from "node:crypto";
import request from "supertest";
import { afterEach, describe, expect, it } from "vitest";
import prisma from "../../src/db/prisma.js";
import { subscribeToRealtimeEvents, type RealtimeMessage } from "../../src/lib/realtime.js";
import { authHeader, createTestUser, type TestUser } from "../helpers.js";
import { getTestApp } from "../testApp.js";

const get = (viewer: TestUser, path: string) => request(getTestApp()).get(path).set(authHeader(viewer.token));
const post = (viewer: TestUser, path: string) => request(getTestApp()).post(path).set(authHeader(viewer.token));

const unsubscribers: Array<() => void> = [];
afterEach(() => {
  while (unsubscribers.length) unsubscribers.pop()?.();
});
const capture = (userId: string) => {
  const events: RealtimeMessage[] = [];
  unsubscribers.push(subscribeToRealtimeEvents(userId, (m) => events.push(m)));
  return events;
};

const BASE = Date.UTC(2026, 0, 1);

describe("POST /api/messages/:userId", () => {
  it("trims and validates content, returns the Message shape and publishes after commit", async () => {
    const [a, b] = await Promise.all([createTestUser(), createTestUser()]);
    const events = capture(b.id);

    const res = await post(a, `/api/messages/${b.id}`).send({ content: "  hello  " });
    expect(res.status).toBe(201);
    expect(res.body).toEqual({
      id: expect.any(String),
      content: "hello",
      senderId: a.id,
      recipientId: b.id,
      createdAt: expect.any(String),
      isRead: false,
      sender: { id: a.id, username: a.username, handler: a.handler, avatar: null },
      recipient: { id: b.id, username: b.username, handler: b.handler, avatar: null },
    });
    expect(events).toEqual([
      { event: "message", payload: { fromUserId: a.id, messageId: res.body.id, message: res.body } },
    ]);

    expect((await post(a, `/api/messages/${b.id}`).send({ content: "   " })).status).toBe(400);
    expect((await post(a, `/api/messages/${b.id}`).send({ content: "x".repeat(1001) })).status).toBe(400);
    expect((await post(a, `/api/messages/${a.id}`).send({ content: "me" })).status).toBe(400);
    expect((await post(a, `/api/messages/${randomUUID()}`).send({ content: "hi" })).status).toBe(404);
    expect((await post(a, "/api/messages/not-a-uuid").send({ content: "hi" })).status).toBe(404);
  });
});

describe("block matrix", () => {
  it("forbids DMs, typing and thread reads in both directions", async () => {
    const [a, b] = await Promise.all([createTestUser(), createTestUser()]);
    await post(a, `/api/messages/${b.id}`).send({ content: "before the block" });
    await prisma.block.create({ data: { blockerId: a.id, blockedUserId: b.id } });

    for (const [from, to] of [
      [a, b],
      [b, a],
    ]) {
      expect((await post(from, `/api/messages/${to.id}`).send({ content: "hi" })).status).toBe(403);
      expect((await post(from, `/api/messages/${to.id}/typing`)).status).toBe(403);
      expect((await get(from, `/api/messages/${to.id}`)).status).toBe(403);
      expect((await get(from, "/api/messages/conversations")).body.conversations).toEqual([]);
      expect((await get(from, "/api/messages/unread-count")).body).toEqual({ count: 0 });
    }
  });
});

describe("GET /api/messages/conversations", () => {
  it("covers all history (>300 messages) with correct last message and unread counts", async () => {
    const me = await createTestUser();
    const partners = await Promise.all(Array.from({ length: 4 }, () => createTestUser()));
    const [chatty, quiet, old, outgoing] = partners;

    // 320 messages with `chatty` (newest at BASE+320s), older history with the others.
    await prisma.message.createMany({
      data: Array.from({ length: 320 }, (_, i) => ({
        senderId: i % 2 ? me.id : chatty.id,
        recipientId: i % 2 ? chatty.id : me.id,
        content: `chatty ${i}`,
        createdAt: new Date(BASE + (100 + i) * 1000),
        isRead: i < 300,
      })),
    });
    await prisma.message.create({
      data: { senderId: quiet.id, recipientId: me.id, content: "quiet", createdAt: new Date(BASE + 1_000_000) },
    });
    await prisma.message.create({
      data: { senderId: old.id, recipientId: me.id, content: "ancient", createdAt: new Date(BASE), isRead: true },
    });
    await prisma.message.create({
      data: { senderId: me.id, recipientId: outgoing.id, content: "sent", createdAt: new Date(BASE + 500_000) },
    });

    const first = await get(me, "/api/messages/conversations?limit=2");
    expect(first.status).toBe(200);
    expect(first.body.conversations.map((c: { user: { id: string } }) => c.user.id)).toEqual([quiet.id, outgoing.id]);
    expect(first.body.conversations[0]).toMatchObject({
      user: { id: quiet.id, handler: quiet.handler },
      lastMessage: { content: "quiet", senderId: quiet.id },
      unreadCount: 1,
    });
    expect(first.body.conversations[1]).toMatchObject({ lastMessage: { content: "sent" }, unreadCount: 0 });

    const second = await get(me, `/api/messages/conversations?limit=2&cursor=${first.body.nextCursor}`);
    expect(second.body.conversations.map((c: { user: { id: string } }) => c.user.id)).toEqual([chatty.id, old.id]);
    expect(second.body.conversations[0]).toMatchObject({
      lastMessage: { content: "chatty 319" },
      unreadCount: 10, // even indexes from 300..318 were sent by chatty and are unread
    });
    expect(second.body.conversations[1]).toMatchObject({ lastMessage: { content: "ancient" }, unreadCount: 0 });
    expect(second.body.nextCursor).toBeNull();

    expect((await get(me, "/api/messages/unread-count")).body).toEqual({ count: 11 });
    // The other side sees the conversation too.
    const theirs = await get(outgoing, "/api/messages/conversations");
    expect(theirs.body.conversations).toHaveLength(1);
    expect(theirs.body.conversations[0]).toMatchObject({ user: { id: me.id }, unreadCount: 1 });
  });
});

describe("GET /api/messages/:userId", () => {
  it("pages backwards without overlap, reaches the oldest message, and has no side effects", async () => {
    const [a, b] = await Promise.all([createTestUser(), createTestUser()]);
    const sameTime = new Date(BASE + 5000);
    await prisma.message.createMany({
      data: Array.from({ length: 25 }, (_, i) => ({
        senderId: i % 3 ? a.id : b.id,
        recipientId: i % 3 ? b.id : a.id,
        content: `m${i}`,
        // a block of identical timestamps exercises the id tie-break
        createdAt: i >= 10 && i < 15 ? sameTime : new Date(BASE + i * 1000),
      })),
    });
    const events = capture(b.id);

    const pages: string[][] = [];
    let cursor: string | null = null;
    do {
      const res: request.Response = await get(a, `/api/messages/${b.id}?limit=7${cursor ? `&cursor=${cursor}` : ""}`);
      expect(res.status).toBe(200);
      const times = res.body.messages.map((m: { createdAt: string }) => m.createdAt);
      expect([...times].sort()).toEqual(times); // ascending within a page
      pages.push(res.body.messages.map((m: { id: string }) => m.id));
      cursor = res.body.nextCursor;
    } while (cursor);

    const all = pages.reverse().flat();
    expect(all).toHaveLength(25);
    expect(new Set(all).size).toBe(25);
    const oldest = await prisma.message.findFirstOrThrow({ where: { content: "m0" } });
    expect(all[0]).toBe(oldest.id);
    const thread = await prisma.message.findMany({ orderBy: [{ createdAt: "asc" }, { id: "asc" }] });
    expect(all).toEqual(thread.map((m) => m.id));

    expect(await prisma.message.count({ where: { isRead: true } })).toBe(0);
    expect(events).toEqual([]);
    expect((await get(a, `/api/messages/${randomUUID()}`)).status).toBe(404);
    expect((await get(a, `/api/messages/${b.id}?limit=100`)).status).toBe(400);
  });
});

describe("POST /api/messages/:userId/read", () => {
  it("marks the thread read and publishes message:read only when something changed", async () => {
    const [a, b] = await Promise.all([createTestUser(), createTestUser()]);
    await post(a, `/api/messages/${b.id}`).send({ content: "one" });
    await post(a, `/api/messages/${b.id}`).send({ content: "two" });
    await post(b, `/api/messages/${a.id}`).send({ content: "reply" });
    const events = capture(a.id);

    const res = await post(b, `/api/messages/${a.id}/read`);
    expect(res.status).toBe(200);
    expect(res.body).toEqual({ success: true, readAt: expect.any(String) });
    expect(events).toEqual([{ event: "message:read", payload: { fromUserId: b.id, readAt: res.body.readAt } }]);
    expect(await prisma.message.count({ where: { recipientId: b.id, isRead: false } })).toBe(0);
    // b's own message to a is untouched.
    expect(await prisma.message.count({ where: { recipientId: a.id, isRead: false } })).toBe(1);

    await post(b, `/api/messages/${a.id}/read`);
    expect(events).toHaveLength(1);
    expect((await post(b, `/api/messages/${randomUUID()}/read`)).status).toBe(404);
  });
});

describe("POST /api/messages/:userId/typing", () => {
  it("returns 204, checks the recipient and throttles to one event per 2 s per pair", async () => {
    const [a, b, c] = await Promise.all([createTestUser(), createTestUser(), createTestUser()]);
    const events = capture(b.id);

    const results = await Promise.all(Array.from({ length: 5 }, () => post(a, `/api/messages/${b.id}/typing`)));
    expect(results.map((r) => r.status)).toEqual([204, 204, 204, 204, 204]);
    await post(c, `/api/messages/${b.id}/typing`); // a different pair is not throttled
    expect(events).toEqual([
      { event: "message:typing", payload: { fromUserId: a.id } },
      { event: "message:typing", payload: { fromUserId: c.id } },
    ]);

    expect((await post(a, `/api/messages/${randomUUID()}/typing`)).status).toBe(404);
    expect((await post(a, "/api/messages/whatever/typing")).status).toBe(404);
    expect((await post(a, `/api/messages/${a.id}/typing`)).status).toBe(400);
  });
});
