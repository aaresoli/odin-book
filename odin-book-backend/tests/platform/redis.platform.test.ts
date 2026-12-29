import express from "express";
import request from "supertest";
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { buildApp } from "../../src/app.js";
import prisma from "../../src/db/prisma.js";
import { throttle, withRedisLock } from "../../src/lib/locks.js";
import { createRateLimiter } from "../../src/lib/rateLimitFactory.js";
import {
  INSTANCE_ID,
  getOnlineUsers,
  publishRealtimeEvent,
  registerPresence,
  releasePresence,
  resetLocalRealtimeState,
  subscribeToRealtimeEvents,
  type RealtimeMessage,
} from "../../src/lib/realtime.js";
import { disconnectRedis, getReadyCommandClient, initRedis, pingRedis, waitForRedis } from "../../src/lib/redis.js";
import {
  FLUSHING_VIEWS_PREFIX,
  FLUSHING_VIEWS_SET,
  PENDING_VIEWS_KEY,
  flushPendingViews,
  getPendingViewCounts,
  recordPostView,
} from "../../src/lib/views.js";
import { consumeTicket, issueTicket } from "../../src/modules/realtime/tickets.js";
import { authHeader, createTestUser } from "../helpers.js";
import { waitUntil } from "./sse.js";

/**
 * Runs against a real Redis (default: DB index 7 of the local dev Redis). Set TEST_REDIS_URL to
 * override, or TEST_REDIS_URL=skip to skip.
 */
const TEST_REDIS_URL = process.env.TEST_REDIS_URL ?? "redis://localhost:6379/7";
const enabled = TEST_REDIS_URL !== "skip";

const redis = () => {
  const client = getReadyCommandClient();
  if (!client) throw new Error("Redis not ready");
  return client;
};

const createPost = async () => {
  const author = await createTestUser();
  const post = await prisma.post.create({ data: { authorId: author.id, content: "views" } });
  return { author, post };
};

describe.runIf(enabled)("with Redis", () => {
  beforeAll(async () => {
    await disconnectRedis();
    initRedis(TEST_REDIS_URL);
    expect(await waitForRedis()).toBe(true);
  });

  beforeEach(async () => {
    await redis().flushDb();
  });

  afterEach(() => {
    resetLocalRealtimeState();
  });

  afterAll(async () => {
    await redis().flushDb();
    await disconnectRedis();
  });

  describe("view counting", () => {
    it("records post reads only after validating the viewer's session", async () => {
      const { post } = await createPost();
      const viewer = await createTestUser();
      const revoked = await createTestUser();
      await prisma.user.update({ where: { id: revoked.id }, data: { tokenVersion: { increment: 1 } } });

      const app = buildApp();
      const url = `/api/post/${post.id}`;
      expect((await request(app).get(url).set(authHeader(revoked.token))).status).toBe(401);
      expect((await request(app).get(url).set(authHeader(viewer.token))).status).toBe(200);
      await waitUntil(async () => (await redis().hGet(PENDING_VIEWS_KEY, post.id)) === "1");
      expect(await redis().exists(`view:${post.id}:${revoked.id}`)).toBe(0);
    });

    it("dedupes per viewer per hour and skips the author", async () => {
      const { author, post } = await createPost();
      const viewer = await createTestUser();

      expect(await recordPostView(post.id, viewer.id, { authorId: author.id })).toBe(true);
      expect(await recordPostView(post.id, viewer.id, { authorId: author.id })).toBe(false);
      expect(await recordPostView(post.id, author.id, { authorId: author.id })).toBe(false);
      expect(await redis().ttl(`view:${post.id}:${viewer.id}`)).toBeGreaterThan(3500);
      expect((await getPendingViewCounts([post.id])).get(post.id)).toBe(1);
    });

    it("flushes pending counts into Postgres atomically", async () => {
      const { post } = await createPost();
      const viewers = await Promise.all([createTestUser(), createTestUser(), createTestUser()]);
      for (const viewer of viewers) await recordPostView(post.id, viewer.id);

      expect(await flushPendingViews()).toBe(3);
      expect((await prisma.post.findUniqueOrThrow({ where: { id: post.id } })).viewCount).toBe(3);
      expect(await redis().exists(PENDING_VIEWS_KEY)).toBe(0);
      expect(await redis().keys(`${FLUSHING_VIEWS_PREFIX}*`)).toEqual([]);

      // Views recorded after a flush go to a fresh pending hash and are not lost.
      const late = await createTestUser();
      await recordPostView(post.id, late.id);
      expect(await flushPendingViews()).toBe(1);
      expect((await prisma.post.findUniqueOrThrow({ where: { id: post.id } })).viewCount).toBe(4);

      // Nothing pending: no-op.
      expect(await flushPendingViews()).toBe(0);
    });

    it("recovers counts left in a flushing key by a crashed run and ignores unknown posts", async () => {
      const { post } = await createPost();
      await redis().hSet(`${FLUSHING_VIEWS_PREFIX}crashed`, {
        [post.id]: "5",
        "00000000-0000-0000-0000-000000000000": "2",
      });
      await redis().sAdd(FLUSHING_VIEWS_SET, `${FLUSHING_VIEWS_PREFIX}crashed`);
      await flushPendingViews();
      expect((await prisma.post.findUniqueOrThrow({ where: { id: post.id } })).viewCount).toBe(5);
      expect(await redis().exists(`${FLUSHING_VIEWS_PREFIX}crashed`)).toBe(0);
      expect(await redis().exists(FLUSHING_VIEWS_SET)).toBe(0);
    });

    it("tracks the claimed key while it is being applied and never scans Redis", async () => {
      const { post } = await createPost();
      const viewer = await createTestUser();
      await recordPostView(post.id, viewer.id);
      const scan = vi.spyOn(redis(), "scanIterator");

      let flushing: Promise<number> = Promise.resolve(0);
      await prisma.$transaction(async (tx) => {
        await tx.$queryRaw`SELECT 1 FROM "Post" WHERE id = ${post.id} FOR UPDATE`;
        flushing = flushPendingViews();
        // The UPDATE waits for the row: a crash here leaves a key the next run can find.
        await waitUntil(async () => (await redis().sCard(FLUSHING_VIEWS_SET)) === 1);
        const [key] = await redis().sMembers(FLUSHING_VIEWS_SET);
        expect(await redis().hGet(key, post.id)).toBe("1");
      });
      expect(await flushing).toBe(1);
      expect(await redis().exists(FLUSHING_VIEWS_SET)).toBe(0);
      expect(await flushPendingViews()).toBe(0);
      expect(scan).not.toHaveBeenCalled();
      scan.mockRestore();
    });

    it("puts the counts back when the SQL update fails", async () => {
      const { post } = await createPost();
      const viewer = await createTestUser();
      await recordPostView(post.id, viewer.id);
      const failing = vi.spyOn(prisma, "$executeRaw").mockRejectedValueOnce(new Error("db down"));
      await expect(flushPendingViews()).rejects.toThrow("db down");
      failing.mockRestore();
      expect((await getPendingViewCounts([post.id])).get(post.id)).toBe(1);
      expect(await redis().exists(FLUSHING_VIEWS_SET)).toBe(0);
      expect(await flushPendingViews()).toBe(1);
    });

    it("runs on a single instance at a time (lock)", async () => {
      const { post } = await createPost();
      const viewer = await createTestUser();
      await recordPostView(post.id, viewer.id);
      await redis().set("lock:views:flush", "someone-else", { PX: 10_000 });
      expect(await flushPendingViews()).toBe(0);
      expect(await redis().hGet(PENDING_VIEWS_KEY, post.id)).toBe("1");
      await redis().del("lock:views:flush");
      expect(await flushPendingViews()).toBe(1);
    });
  });

  describe("locks and throttles", () => {
    it("withRedisLock excludes concurrent runners and releases afterwards", async () => {
      let inner: Awaited<ReturnType<typeof withRedisLock>> | undefined;
      const outer = await withRedisLock("test", 5_000, async () => {
        inner = await withRedisLock("test", 5_000, () => Promise.resolve("inner"));
        return "outer";
      });
      expect(outer).toEqual({ acquired: true, result: "outer" });
      expect(inner).toEqual({ acquired: false });
      expect(await redis().exists("lock:test")).toBe(0);
    });

    it("throttle allows one call per window", async () => {
      expect(await throttle("typing:a:b", 1_000)).toBe(true);
      expect(await throttle("typing:a:b", 1_000)).toBe(false);
      expect(await throttle("typing:a:c", 1_000)).toBe(true);
    });
  });

  describe("tickets", () => {
    it("are stored hashed in Redis, expire in 60 s and are single-use", async () => {
      const ticket = await issueTicket({ userId: "user-1", tokenVersion: 3 });
      const keys = await redis().keys("rt:ticket:*");
      expect(keys).toHaveLength(1);
      expect(keys[0]).not.toContain(ticket);
      expect(await redis().ttl(keys[0])).toBeGreaterThan(55);
      expect(await consumeTicket(ticket)).toEqual({ userId: "user-1", tokenVersion: 3 });
      expect(await consumeTicket(ticket)).toBeNull();
    });
  });

  describe("pub/sub and presence", () => {
    it("delivers published events through Redis", async () => {
      const received: RealtimeMessage[] = [];
      const unsubscribe = subscribeToRealtimeEvents("user-x", (message) => received.push(message));
      // The pattern subscription is established asynchronously; publish until it arrives.
      await waitUntil(async () => {
        if (received.length === 0) await publishRealtimeEvent("user-x", "message:typing", { fromUserId: "user-y" });
        await new Promise((r) => setTimeout(r, 30));
        return received.length > 0;
      });
      expect(received[0]).toEqual({ event: "message:typing", payload: { fromUserId: "user-y" } });
      unsubscribe();
    });

    it("ref-counts presence across tabs and instances", async () => {
      expect(await registerPresence("p1")).toBe(true);
      expect(await registerPresence("p1")).toBe(false);
      expect(await getOnlineUsers(["p1", "p2"])).toEqual(["p1"]);
      expect(await releasePresence("p1")).toBe(false);
      expect(await releasePresence("p1")).toBe(true);
      expect(await getOnlineUsers(["p1"])).toEqual([]);

      // Another live instance holds a stream for p2 → not "came online" / not "went offline" here.
      await redis().hSet("presence:user:p2", "other-instance", String(Date.now() + 60_000));
      expect(await getOnlineUsers(["p2"])).toEqual(["p2"]);
      expect(await registerPresence("p2")).toBe(false);
      expect(await redis().hGet("presence:user:p2", INSTANCE_ID)).toBeTruthy();
      expect(await releasePresence("p2")).toBe(false);

      // A crashed instance's entry expires by timestamp.
      await redis().hSet("presence:user:p3", "dead-instance", String(Date.now() - 1));
      expect(await getOnlineUsers(["p3"])).toEqual([]);
    });
  });

  describe("a stream that reopens while the last one is being released", () => {
    it("keeps the user online", async () => {
      expect(await registerPresence("p4")).toBe(true);
      const released = releasePresence("p4");
      const reopened = registerPresence("p4");
      expect(await released).toBe(false);
      await reopened;
      expect(await getOnlineUsers(["p4"])).toEqual(["p4"]);
      expect(await redis().hGet("presence:user:p4", INSTANCE_ID)).toBeTruthy();
      expect(await releasePresence("p4")).toBe(true);
    });
  });

  describe("rate limiting", () => {
    it("counts in Redis so limits are shared across instances", async () => {
      const makeApp = () => {
        const app = express();
        app.use(createRateLimiter({ name: "shared-test", windowMs: 60_000, limit: 2 }));
        app.get("/", (_req, res) => {
          res.json({ ok: true });
        });
        return app;
      };
      const one = makeApp();
      const two = makeApp();
      expect((await request(one).get("/")).status).toBe(200);
      expect((await request(two).get("/")).status).toBe(200);
      expect((await request(one).get("/")).status).toBe(429);
      expect((await redis().keys("rl:shared-test:*")).length).toBe(1);
    });

    it("a deferred limiter stops a parallel burst at the limit and shares its count", async () => {
      const makeApp = () => {
        const app = express();
        app.set("trust proxy", "loopback");
        app.use(createRateLimiter({ name: "deferred-test", windowMs: 60_000, limit: 3, deferred: true }));
        app.get("/", (_req, res) => {
          res.json({ ok: true });
        });
        return app;
      };
      const hit = (app: express.Express) => request(app).get("/").set("X-Forwarded-For", "192.0.2.10");
      const key = "rl:deferred-test:ip:192.0.2.10";
      const one = makeApp();
      const burst = await Promise.all(Array.from({ length: 10 }, () => hit(one)));
      expect(burst.filter((res) => res.status === 200)).toHaveLength(3);
      expect(burst.filter((res) => res.status === 429)).toHaveLength(7);
      // Another instance learns the shared count once its first Redis increment resolves.
      // The HTTP response on its own does not guarantee that has happened yet.
      const two = makeApp();
      await waitUntil(async () => (await redis().get(key)) === "10");
      expect((await hit(two)).status).toBe(200);
      await waitUntil(async () => (await redis().get(key)) === "11");
      expect((await hit(two)).status).toBe(429);
    });
  });

  it("/health/ready reports Redis ok", async () => {
    const res = await request(buildApp()).get("/health/ready");
    expect(res.body).toEqual({ status: "ok", db: "ok", redis: "ok" });
  });
});

describe("with Redis configured but unreachable", () => {
  beforeAll(async () => {
    await disconnectRedis();
    initRedis("redis://127.0.0.1:1");
  });

  afterAll(async () => {
    resetLocalRealtimeState();
    await disconnectRedis();
  });

  it("degrades instead of failing", async () => {
    expect(getReadyCommandClient()).toBeNull();
    expect(await pingRedis()).toBe("error");

    const { post } = await createPost();
    const viewer = await createTestUser();
    expect(await recordPostView(post.id, viewer.id)).toBe(false);
    expect(await flushPendingViews()).toBe(0);

    // Realtime falls back to in-process delivery.
    const received: RealtimeMessage[] = [];
    const unsubscribe = subscribeToRealtimeEvents("local-user", (m) => received.push(m));
    await publishRealtimeEvent("local-user", "notification", { notificationId: "n" });
    expect(received).toHaveLength(1);
    unsubscribe();

    // Tickets and throttles use memory.
    const ticket = await issueTicket({ userId: "local-user", tokenVersion: 0 });
    expect(await consumeTicket(ticket)).toEqual({ userId: "local-user", tokenVersion: 0 });
    expect(await throttle("k", 1_000)).toBe(true);
    expect(await throttle("k", 1_000)).toBe(false);

    // Rate limiting still works (memory) and never 500s.
    const app = express();
    app.use(createRateLimiter({ name: "down-test", windowMs: 60_000, limit: 1 }));
    app.get("/", (_req, res) => {
      res.json({ ok: true });
    });
    expect((await request(app).get("/")).status).toBe(200);
    expect((await request(app).get("/")).status).toBe(429);

    // The API keeps serving; readiness reports Redis as degraded but stays 200.
    const api = buildApp({ rateLimits: true });
    const ready = await request(api).get("/health/ready");
    expect(ready.status).toBe(200);
    expect(ready.body).toEqual({ status: "degraded", db: "ok", redis: "error" });
    const login = await request(api).post("/api/auth/login").send({ email: "x@example.com", password: "whatever1" });
    expect(login.status).toBe(401);
  });
});
