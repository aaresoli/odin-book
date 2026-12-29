import http from "node:http";
import type { AddressInfo } from "node:net";
import bcrypt from "bcrypt";
import { Prisma } from "@prisma/client";
import request from "supertest";
import { afterEach, describe, expect, it, vi } from "vitest";
import { buildApp } from "../../src/app.js";
import prisma from "../../src/db/prisma.js";
import { sql } from "../../src/db/sql.js";
import { encodeCursor } from "../../src/lib/pagination.js";
import { toAppError } from "../../src/middleware/errorHandler.js";
import { authHeader, createTestUser } from "../helpers.js";
import { getTestApp } from "../testApp.js";

const app = () => request(getTestApp());

describe("password writes that race", () => {
  afterEach(() => vi.restoreAllMocks());

  /** Runs `interleave` while the request under test is hashing: after its read, before its write. */
  const duringNextHash = (interleave: () => Promise<unknown>) => {
    const hash = bcrypt.hash.bind(bcrypt) as (data: string, rounds: number) => Promise<string>;
    vi.spyOn(bcrypt, "hash").mockImplementationOnce((async (data: string, rounds: number) => {
      await interleave();
      return hash(data, rounds);
    }) as never);
  };

  const replacePassword = async (id: string, password: string) =>
    prisma.user.update({
      where: { id },
      data: { password: await bcrypt.hash(password, 4), tokenVersion: { increment: 1 } },
    });

  const storedPassword = async (id: string) => (await prisma.user.findUniqueOrThrow({ where: { id } })).password;

  it("a login upgrading a legacy hash doesn't bring back a password replaced meanwhile", async () => {
    const user = await createTestUser(); // cost 4, so login upgrades it
    duringNextHash(() => replacePassword(user.id, "brand-new-pass"));

    const login = await app().post("/api/auth/login").send({ email: user.email, password: user.password });

    expect(await bcrypt.compare("brand-new-pass", await storedPassword(user.id))).toBe(true);
    // Whatever login answered, it holds no session: the token version it read is stale.
    expect((await app().get("/api/auth/me").set(authHeader(login.body.token))).status).toBe(401);
  });

  it("a password change doesn't overwrite one that finished first", async () => {
    const user = await createTestUser();
    duringNextHash(() => replacePassword(user.id, "changed-first"));

    const res = await app()
      .post("/api/auth/password")
      .set(authHeader(user.token))
      .send({ currentPassword: user.password, newPassword: "changed-second" });

    expect(res.status).toBe(409);
    expect(res.body.code).toBe("conflict");
    expect(res.body).not.toHaveProperty("token");
    expect(await bcrypt.compare("changed-first", await storedPassword(user.id))).toBe(true);
  });
});

describe("path-matched guards see the path Express routes", () => {
  const withServer = async (rateLimits: boolean, run: (port: number) => Promise<void>) => {
    const server = buildApp({ rateLimits, trustProxy: false }).listen(0, "127.0.0.1");
    try {
      await new Promise((resolve) => server.once("listening", resolve));
      await run((server.address() as AddressInfo).port);
    } finally {
      await new Promise((resolve) => server.close(resolve));
    }
  };

  /** `target` is sent as is (supertest would normalize it). */
  const send = (port: number, method: string, target: string, token: string, body: unknown = {}) =>
    new Promise<{ status: number; body: { code?: string } }>((resolve, reject) => {
      const payload = JSON.stringify(body);
      const headers = {
        ...authHeader(token),
        "Content-Type": "application/json",
        "Content-Length": Buffer.byteLength(payload),
      };
      const req = http.request({ host: "127.0.0.1", port, method, path: target, headers, agent: false }, (res) => {
        let text = "";
        res.setEncoding("utf8").on("data", (chunk: string) => (text += chunk));
        res.on("end", () => resolve({ status: res.statusCode ?? 0, body: text ? JSON.parse(text) : {} }));
      });
      req.on("error", reject);
      req.end(payload);
    });

  it("counts HEAD searches with GET ones, and tunnelled reads too", async () => {
    const limited = request(buildApp({ rateLimits: true, trustProxy: false }));
    const user = await createTestUser();
    const path = "/api/user/search?query=hello";
    for (let i = 0; i < 59; i += 1) {
      expect((await limited.head(path).set(authHeader(user.token))).status).toBe(200);
    }
    const tunnel = () => limited.post("/api/read").set(authHeader(user.token)).send({ path });
    expect((await tunnel()).status).toBe(200);
    expect((await limited.head(path).set(authHeader(user.token))).status).toBe(429);
    expect((await limited.get(path).set(authHeader(user.token))).status).toBe(429);
    expect((await tunnel()).status).toBe(429);
  });

  it.each([
    "http://x/api/post",
    "http://x/api/post/?a=1",
    "HTTP://x/API/Post",
    "/api/post#a",
    "/api/post//",
    "/API/POST/",
  ])("limits POST %s like /api/post", async (target) => {
    await withServer(true, async (port) => {
      const user = await createTestUser();
      for (let i = 0; i < 30; i += 1) {
        expect((await send(port, "POST", target, user.token)).status).toBe(400); // reached validation
      }
      expect((await send(port, "POST", target, user.token)).status).toBe(429);
      expect((await send(port, "POST", "/api/post", user.token)).status).toBe(429); // same bucket
    });
  });

  it("applies the router-level demo guard to every form of the path", async () => {
    await withServer(false, async (port) => {
      const demo = await createTestUser({ isDemo: true });
      for (const target of [
        "/api/uploads/sign",
        "http://x/api/uploads/sign",
        "/API/Uploads/Sign/",
        "/api/uploads/sign#a",
      ]) {
        // The invalid body shows that the guard answers, not the check inside the controller.
        const res = await send(port, "POST", target, demo.token, { purpose: "nope" });
        expect(res.status, target).toBe(403);
        expect(res.body.code, target).toBe("demo_read_only");
      }
    });
  });
});

describe("text Postgres can't store", () => {
  const NUL = "a\0b";
  const LONE_SURROGATE = "a\ud800b";

  it.each([
    ["NUL", NUL],
    ["a lone surrogate", LONE_SURROGATE],
  ])("%s in a body is a 400", async (_name, text) => {
    const user = await createTestUser();
    const other = await createTestUser();
    const post = await prisma.post.create({ data: { authorId: user.id, content: "hi" } });
    const bodies: ["post" | "patch", string, Record<string, unknown>][] = [
      ["post", "/api/post", { content: text }],
      ["post", "/api/post", { gif: { url: `https://media.giphy.com/${text}.gif` } }],
      ["post", "/api/post", { gif: { url: "https://media.giphy.com/a.gif", alt: text } }],
      ["patch", `/api/post/${post.id}`, { content: text }],
      ["post", `/api/post/${post.id}/report`, { reason: text }],
      ["post", `/api/user/${other.id}/report`, { reason: text }],
      ["post", `/api/messages/${other.id}`, { content: text }],
      ["patch", "/api/user/me", { username: text }],
      ["patch", "/api/user/me", { about: text }],
    ];
    for (const [method, path, body] of bodies) {
      const res = await app()[method](path).set(authHeader(user.token)).send(body);
      expect(res.status, `${method} ${path} ${Object.keys(body).join()}`).toBe(400);
      expect(res.body.code).toBe("validation_error");
    }
    const register = await app()
      .post("/api/auth/register")
      .send({ email: "new@example.com", password: "secret123", handler: "newbie", username: text });
    expect(register.status).toBe(400);
  });

  it("still accepts emoji, joiners and line breaks", async () => {
    const user = await createTestUser();
    const content = "👩‍👩‍👧 line one\nline two 🎉";
    const res = await app().post("/api/post").set(authHeader(user.token)).send({ content });
    expect(res.status).toBe(201);
    expect(res.body.content).toBe(content);
  });

  it("NUL in a search is a 400, and in a handle a 404", async () => {
    const user = await createTestUser();
    for (const path of ["/api/post/search", "/api/user/search", "/api/post/bookmarks"]) {
      const res = await app().get(`${path}?query=a%00b`).set(authHeader(user.token));
      expect(res.status, path).toBe(400);
    }
    for (const path of ["/api/post/user/a%00b", "/api/user/a%00b", "/api/user/a%00b/followers"]) {
      const res = await app().get(path).set(authHeader(user.token));
      expect(res.status, path).toBe(404);
    }
    const own = await app().get(`/api/post/user/@${user.handler}`).set(authHeader(user.token));
    expect(own.status).toBe(200);
  });

  it("cursors Postgres would choke on are a 400", async () => {
    const user = await createTestUser();
    const t = "2026-01-01T00:00:00.000Z";
    for (const key of [
      { t: "0000-01-01T00:00:00.000Z", id: "a" },
      { t, id: NUL },
      { t, id: LONE_SURROGATE },
    ]) {
      const cursor = encodeCursor(key);
      for (const path of [
        "/api/post",
        "/api/user/me/muted",
        "/api/user/notifications",
        "/api/messages/conversations",
      ]) {
        const res = await app().get(`${path}?cursor=${cursor}`).set(authHeader(user.token));
        expect(res.status, `${path} ${JSON.stringify(key)}`).toBe(400);
        expect(res.body).toMatchObject({ code: "bad_request", message: "Invalid cursor" });
      }
    }
  });

  it("maps Postgres 22021 to a 400 from both drivers, and nothing else", async () => {
    const caught = (query: Promise<unknown>) =>
      query.then(
        () => Promise.reject(new Error("expected the query to fail")),
        (error: unknown) => toAppError(error),
      );
    expect(await caught(sql(Prisma.sql`SELECT ${NUL}::text`))).toMatchObject({ status: 400, code: "bad_request" });
    expect(await caught(prisma.$queryRaw`SELECT ${NUL}::text`)).toMatchObject({ status: 400, code: "bad_request" });
    expect(await caught(prisma.user.findUnique({ where: { id: NUL } }))).toMatchObject({
      status: 400,
      code: "bad_request",
    });
    expect(await caught(sql(Prisma.sql`SELECT 1 / 0`))).toMatchObject({ status: 500 });
  });
});
