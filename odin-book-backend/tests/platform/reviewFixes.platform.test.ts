/**
 * Regression tests for the independent review (R1-01, R1-03, R1-04, R1-05, R1-06, R1-07).
 */
import bcrypt from "bcrypt";
import request from "supertest";
import { afterAll, afterEach, beforeAll, describe, expect, it } from "vitest";
import { buildApp } from "../../src/app.js";
import prisma from "../../src/db/prisma.js";
import { resetLocalRealtimeState } from "../../src/lib/realtime.js";
import { getOpenStreamCount } from "../../src/modules/realtime/streams.js";
import { authHeader, createTestUser } from "../helpers.js";
import { getTestApp } from "../testApp.js";
import { listen, openSse, waitUntil, type SseClient } from "./sse.js";

let server: Awaited<ReturnType<typeof listen>>;
const opened: SseClient[] = [];

beforeAll(async () => {
  server = await listen(getTestApp());
});

afterEach(async () => {
  opened.splice(0).forEach((client) => client.close());
  await waitUntil(() => getOpenStreamCount() === 0);
  resetLocalRealtimeState();
});

afterAll(async () => {
  await server.close();
});

const ticketFor = async (token: string): Promise<string> => {
  const res = await request(getTestApp()).post("/api/realtime/ticket").set(authHeader(token));
  expect(res.status).toBe(200);
  return res.body.ticket as string;
};

const connect = async (token: string) => {
  const client = await openSse(`${server.baseUrl}/api/realtime/stream?ticket=${await ticketFor(token)}`);
  opened.push(client);
  await client.waitFor((e) => e.event === "connected");
  return client;
};

describe("session revocation closes live realtime streams (R1-01)", () => {
  it("logout-all ends open streams and invalidates unused tickets", async () => {
    const user = await createTestUser();
    const stream = await connect(user.token);
    const unusedTicket = await ticketFor(user.token);

    const res = await request(getTestApp()).post("/api/auth/logout-all").set(authHeader(user.token));
    expect(res.status).toBe(204);

    await stream.ended;
    await waitUntil(() => getOpenStreamCount(user.id) === 0);

    const reopened = await request(getTestApp()).get(`/api/realtime/stream?ticket=${unusedTicket}`);
    expect(reopened.status).toBe(401);
  });

  it("a password change ends older streams but the new token can reconnect", async () => {
    const user = await createTestUser();
    const stream = await connect(user.token);

    const res = await request(getTestApp())
      .post("/api/auth/password")
      .set(authHeader(user.token))
      .send({ currentPassword: user.password, newPassword: "a-brand-new-password" });
    expect(res.status).toBe(200);
    await stream.ended;

    const fresh = await connect(res.body.token as string);
    expect(fresh.status).toBe(200);
    expect(getOpenStreamCount(user.id)).toBe(1);
  });

  it("streams of other users are unaffected", async () => {
    const [alice, bob] = await Promise.all([createTestUser(), createTestUser()]);
    const bobStream = await connect(bob.token);
    await request(getTestApp()).post("/api/auth/logout-all").set(authHeader(alice.token)).expect(204);
    await new Promise((resolve) => setTimeout(resolve, 100));
    expect(getOpenStreamCount(bob.id)).toBe(1);
    expect(bobStream.status).toBe(200);
  });
});

describe("block vs concurrent writes are serialised (R1-03)", () => {
  it("a follow racing a block never leaves the blocked user as a follower", async () => {
    for (let round = 0; round < 10; round += 1) {
      const [blocker, follower] = await Promise.all([createTestUser(), createTestUser()]);
      const [followRes, blockRes] = await Promise.all([
        request(getTestApp()).put(`/api/user/${blocker.id}/follow`).set(authHeader(follower.token)),
        request(getTestApp()).put(`/api/user/${follower.id}/block`).set(authHeader(blocker.token)),
      ]);
      expect(blockRes.status).toBe(200);
      expect([200, 403]).toContain(followRes.status);
      const follows = await prisma.follows.count({
        where: { followerId: follower.id, followingId: blocker.id },
      });
      expect(follows).toBe(0);
    }
  });

  it("a DM racing a block is either refused or sent before the block", async () => {
    for (let round = 0; round < 5; round += 1) {
      const [blocker, sender] = await Promise.all([createTestUser(), createTestUser()]);
      const [dmRes, blockRes] = await Promise.all([
        request(getTestApp()).post(`/api/messages/${blocker.id}`).set(authHeader(sender.token)).send({ content: "hi" }),
        request(getTestApp()).put(`/api/user/${sender.id}/block`).set(authHeader(blocker.token)),
      ]);
      expect(blockRes.status).toBe(200);
      expect([201, 403]).toContain(dmRes.status);
    }
  });
});

describe("sign-in with a legacy password longer than 72 bytes (R1-04)", () => {
  it("still works (bcrypt compares the first 72 bytes as it did at hash time)", async () => {
    const user = await createTestUser();
    const longPassword = "correct horse battery staple ".repeat(4); // 116 bytes
    await prisma.user.update({ where: { id: user.id }, data: { password: await bcrypt.hash(longPassword, 4) } });

    const ok = await request(getTestApp()).post("/api/auth/login").send({ email: user.email, password: longPassword });
    expect(ok.status).toBe(200);
    expect(typeof ok.body.token).toBe("string");

    const tooLong = await request(getTestApp())
      .post("/api/auth/login")
      .send({ email: user.email, password: "x".repeat(1025) });
    expect(tooLong.status).toBe(400);
  });

  it("new passwords are still capped at 72 bytes", async () => {
    const user = await createTestUser();
    const res = await request(getTestApp())
      .post("/api/auth/password")
      .set(authHeader(user.token))
      .send({ currentPassword: user.password, newPassword: "y".repeat(73) });
    expect(res.status).toBe(400);
  });
});

describe("presence pull is limited to DM partners (R1-05)", () => {
  it("answers only for users who share a DM thread with the viewer", async () => {
    const [viewer, partner, stranger] = await Promise.all([createTestUser(), createTestUser(), createTestUser()]);
    await prisma.message.create({ data: { senderId: partner.id, recipientId: viewer.id, content: "hey" } });
    await connect(partner.token);
    await connect(stranger.token);

    const res = await request(getTestApp())
      .get(`/api/realtime/presence?ids=${partner.id},${stranger.id}`)
      .set(authHeader(viewer.token));
    expect(res.status).toBe(200);
    const online = res.body.online as string[];
    expect(online).not.toContain(stranger.id);
    // The partner is reported when presence tracking is available (Redis); never the stranger.
    expect(online.every((id) => id === partner.id)).toBe(true);
  });
});

describe("failed-login limits are per account and network (R1-06)", () => {
  it("an attacker on another network can't lock the owner out", async () => {
    const app = buildApp({ rateLimits: true, trustProxy: true });
    const user = await createTestUser();
    const attempt = (ip: string, password: string) =>
      request(app).post("/api/auth/login").set("X-Forwarded-For", ip).send({ email: user.email, password });

    for (let i = 0; i < 10; i += 1) {
      expect((await attempt("203.0.113.7", "wrong-password")).status).toBe(401);
    }
    expect((await attempt("203.0.113.7", "wrong-password")).status).toBe(429);

    const owner = await attempt("198.51.100.20", user.password);
    expect(owner.status).toBe(200);
  });
});

describe("follow-notification throttle (R1-07)", () => {
  it("isn't spent when the follow produced no notification", async () => {
    const [target, actor] = await Promise.all([createTestUser(), createTestUser()]);
    const app = getTestApp();

    await request(app).put(`/api/user/${actor.id}/mute`).set(authHeader(target.token)).expect(200);
    await request(app).put(`/api/user/${target.id}/follow`).set(authHeader(actor.token)).expect(200);
    expect(await prisma.notification.count({ where: { userId: target.id, type: "FOLLOW" } })).toBe(0);

    await request(app).delete(`/api/user/${actor.id}/mute`).set(authHeader(target.token)).expect(200);
    await request(app).delete(`/api/user/${target.id}/follow`).set(authHeader(actor.token)).expect(200);
    await request(app).put(`/api/user/${target.id}/follow`).set(authHeader(actor.token)).expect(200);
    expect(await prisma.notification.count({ where: { userId: target.id, type: "FOLLOW" } })).toBe(1);
  });
});
