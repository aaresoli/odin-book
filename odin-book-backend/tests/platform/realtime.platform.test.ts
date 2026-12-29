import request from "supertest";
import { afterAll, afterEach, beforeAll, describe, expect, it } from "vitest";
import prisma from "../../src/db/prisma.js";
import {
  publishRealtimeEvent,
  registerPresence,
  releasePresence,
  resetLocalRealtimeState,
  subscribeToRealtimeEvents,
} from "../../src/lib/realtime.js";
import { broadcastPresence, filterDmPartners } from "../../src/modules/realtime/presence.js";
import {
  MAX_STREAMS_PER_USER,
  closeAllRealtimeStreams,
  getOpenStreamCount,
} from "../../src/modules/realtime/streams.js";
import { authHeader, createTestUser, type TestUser } from "../helpers.js";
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

const getTicket = async (user: TestUser): Promise<string> => {
  const res = await request(getTestApp()).post("/api/realtime/ticket").set(authHeader(user.token));
  expect(res.status).toBe(200);
  expect(res.body.expiresIn).toBe(60);
  return res.body.ticket as string;
};

const connect = async (user: TestUser) => {
  const client = await openSse(`${server.baseUrl}/api/realtime/stream?ticket=${await getTicket(user)}`);
  opened.push(client);
  return client;
};

describe("realtime tickets and stream auth", () => {
  it("requires a bearer token to mint a ticket", async () => {
    const res = await request(getTestApp()).post("/api/realtime/ticket");
    expect(res.status).toBe(401);
  });

  it("rejects missing, invalid, reused and legacy ?token= credentials with 401 JSON", async () => {
    const user = await createTestUser();

    const missing = await request(getTestApp()).get("/api/realtime/stream");
    expect(missing.status).toBe(401);
    expect(missing.body.code).toBe("unauthorized");

    const legacy = await request(getTestApp()).get(`/api/realtime/stream?token=${user.token}`);
    expect(legacy.status).toBe(401);

    const bogus = await request(getTestApp()).get("/api/realtime/stream?ticket=nope");
    expect(bogus.status).toBe(401);

    const ticket = await getTicket(user);
    const first = await openSse(`${server.baseUrl}/api/realtime/stream?ticket=${ticket}`);
    opened.push(first);
    expect(first.status).toBe(200);
    await first.waitFor((e) => e.event === "connected");

    const reused = await request(getTestApp()).get(`/api/realtime/stream?ticket=${ticket}`);
    expect(reused.status).toBe(401);
  });

  it("streams connected + published events, with retry hint", async () => {
    const user = await createTestUser();
    const client = await connect(user);
    const connected = await client.waitFor((e) => e.event === "connected");
    expect(connected.data).toEqual({ userId: user.id });
    expect(client.raw()).toMatch(/^retry: 5000\n\n/);

    await publishRealtimeEvent(user.id, "notification", { notificationId: "n1", type: "LIKE" });
    const notification = await client.waitFor((e) => e.event === "notification");
    expect(notification.data).toEqual({ notificationId: "n1", type: "LIKE" });
  });

  it(`caps concurrent streams at ${MAX_STREAMS_PER_USER} per user`, async () => {
    const user = await createTestUser();
    for (let i = 0; i < MAX_STREAMS_PER_USER; i += 1) {
      const client = await connect(user);
      await client.waitFor((e) => e.event === "connected");
    }
    const ticket = await getTicket(user);
    const extra = await request(getTestApp()).get(`/api/realtime/stream?ticket=${ticket}`);
    expect(extra.status).toBe(429);
    expect(extra.body.code).toBe("rate_limited");
    expect(extra.headers["retry-after"]).toBeDefined();

    // Closing one frees a slot.
    opened[0].close();
    await waitUntil(() => getOpenStreamCount(user.id) === MAX_STREAMS_PER_USER - 1);
    const again = await connect(user);
    expect(again.status).toBe(200);
  });
});

describe("presence", () => {
  const converse = async (a: TestUser, b: TestUser) => {
    await prisma.message.create({ data: { senderId: a.id, recipientId: b.id, content: "hi" } });
  };

  it("fans presence out to DM partners, ref-counted across tabs", async () => {
    const alice = await createTestUser();
    const bob = await createTestUser();
    const stranger = await createTestUser();
    await converse(alice, bob);

    const bobStream = await connect(bob);
    const strangerStream = await connect(stranger);
    await bobStream.waitFor((e) => e.event === "connected");

    const aliceTab1 = await connect(alice);
    await bobStream.waitFor((e) => e.event === "presence" && (e.data as { userId: string }).userId === alice.id);
    expect(
      bobStream.events.filter((e) => e.event === "presence" && (e.data as { userId: string }).userId === alice.id),
    ).toEqual([{ event: "presence", data: { userId: alice.id, online: true } }]);

    const presence = await request(getTestApp())
      .get(`/api/realtime/presence?ids=${alice.id},${stranger.id},${bob.id}`)
      .set(authHeader(bob.token));
    expect(presence.status).toBe(200);
    // Only the viewer and their DM partners are answered: the (online) stranger is not (R1-05).
    expect([...presence.body.online].sort()).toEqual([alice.id, bob.id].sort());

    // A second tab doesn't re-announce; closing one of two tabs keeps Alice online.
    const aliceTab2 = await connect(alice);
    await aliceTab2.waitFor((e) => e.event === "connected");
    aliceTab1.close();
    await waitUntil(() => getOpenStreamCount(alice.id) === 1);
    const stillOnline = await request(getTestApp())
      .get(`/api/realtime/presence?ids=${alice.id}`)
      .set(authHeader(bob.token));
    expect(stillOnline.body.online).toEqual([alice.id]);

    aliceTab2.close();
    await bobStream.waitFor(
      (e) =>
        e.event === "presence" &&
        (e.data as { online: boolean; userId: string }).userId === alice.id &&
        !(e.data as { online: boolean }).online,
    );
    const aliceEvents = bobStream.events.filter(
      (e) => e.event === "presence" && (e.data as { userId: string }).userId === alice.id,
    );
    expect(aliceEvents.map((e) => (e.data as { online: boolean }).online)).toEqual([true, false]);

    // Users without a DM history are not told.
    expect(
      strangerStream.events.some((e) => e.event === "presence" && (e.data as { userId: string }).userId === alice.id),
    ).toBe(false);
  });

  it("drops a broadcast that a reconnect or disconnect made out of date", async () => {
    const alice = await createTestUser();
    const seen: unknown[] = [];
    const unsubscribe = subscribeToRealtimeEvents(alice.id, (message) => seen.push(message.payload));

    // Reconnected while the audience was loading: "offline" must not follow the new "online".
    const offline = broadcastPresence(alice.id, false);
    await registerPresence(alice.id);
    await offline;
    expect(seen).toEqual([]);

    const online = broadcastPresence(alice.id, true);
    await releasePresence(alice.id);
    await online;
    expect(seen).toEqual([]);

    await broadcastPresence(alice.id, false);
    expect(seen).toEqual([{ userId: alice.id, online: false }]);
    unsubscribe();
  });

  it("finds DM partners in either direction, keeping the order of the ids", async () => {
    const [me, sentTo, receivedFrom, stranger] = await Promise.all([
      createTestUser(),
      createTestUser(),
      createTestUser(),
      createTestUser(),
    ]);
    await converse(me, sentTo);
    await converse(receivedFrom, me);
    await converse(stranger, sentTo);
    const ids = [receivedFrom.id, stranger.id, me.id, sentTo.id];
    expect(await filterDmPartners(me.id, ids)).toEqual([receivedFrom.id, me.id, sentTo.id]);
  });

  it("hides block-related users and validates ids", async () => {
    const alice = await createTestUser();
    const bob = await createTestUser();
    await converse(alice, bob);
    await prisma.block.create({ data: { blockerId: alice.id, blockedUserId: bob.id } });

    const bobStream = await connect(bob);
    await bobStream.waitFor((e) => e.event === "connected");
    const aliceStream = await connect(alice);
    await aliceStream.waitFor((e) => e.event === "connected");
    await new Promise((r) => setTimeout(r, 100));
    expect(
      bobStream.events.some((e) => e.event === "presence" && (e.data as { userId: string }).userId === alice.id),
    ).toBe(false);

    const res = await request(getTestApp()).get(`/api/realtime/presence?ids=${alice.id}`).set(authHeader(bob.token));
    expect(res.body.online).toEqual([]);

    const invalid = await request(getTestApp()).get("/api/realtime/presence?ids=not-a-uuid").set(authHeader(bob.token));
    expect(invalid.status).toBe(400);
    expect(invalid.body.code).toBe("validation_error");

    const tooMany = Array.from(
      { length: 101 },
      (_, i) => `00000000-0000-0000-0000-${String(i).padStart(12, "0")}`,
    ).join(",");
    const over = await request(getTestApp()).get(`/api/realtime/presence?ids=${tooMany}`).set(authHeader(bob.token));
    expect(over.status).toBe(400);
  });
});

describe("shutdown", () => {
  it("sends a shutdown event, ends every stream and clears presence", async () => {
    const alice = await createTestUser();
    const bob = await createTestUser();
    const a = await connect(alice);
    const b = await connect(bob);
    await a.waitFor((e) => e.event === "connected");
    await b.waitFor((e) => e.event === "connected");

    await closeAllRealtimeStreams();

    await a.waitFor((e) => e.event === "shutdown");
    await b.waitFor((e) => e.event === "shutdown");
    await Promise.all([a.ended, b.ended]);
    expect(getOpenStreamCount()).toBe(0);

    const presence = await request(getTestApp())
      .get(`/api/realtime/presence?ids=${alice.id}`)
      .set(authHeader(bob.token));
    expect(presence.body.online).toEqual([]);
  });
});
