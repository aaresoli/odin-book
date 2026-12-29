import request from "supertest";
import { afterEach, describe, expect, it, vi } from "vitest";
import { buildApp } from "../../src/app.js";
import { EnvValidationError, loadEnv } from "../../src/config/env.js";
import { prismaPoolSettings } from "../../src/db/connection.js";
import { authHeader, createTestUser } from "../helpers.js";
import { getTestApp } from "../testApp.js";

const limitedApp = () => buildApp({ rateLimits: true, trustProxy: false });

describe("rate limits", () => {
  it("limits failed logins per account and sets Retry-After", async () => {
    const app = limitedApp();
    const user = await createTestUser({ email: "victim@example.com" });

    for (let i = 0; i < 10; i += 1) {
      const res = await request(app)
        .post("/api/auth/login")
        .send({ email: "Victim@example.com", password: "wrong-password" });
      expect(res.status).toBe(401);
    }
    const blocked = await request(app).post("/api/auth/login").send({ email: user.email, password: "wrong-password" });
    expect(blocked.status).toBe(429);
    expect(blocked.body).toMatchObject({ code: "rate_limited" });
    expect(blocked.body.requestId).toBeTypeOf("string");
    expect(Number(blocked.headers["retry-after"])).toBeGreaterThan(0);

    // Other accounts are unaffected.
    const other = await request(app)
      .post("/api/auth/login")
      .send({ email: "someone@example.com", password: "wrong-password" });
    expect(other.status).toBe(401);
  });

  it("does not count successful logins against the account limiter", async () => {
    const app = limitedApp();
    const user = await createTestUser();
    for (let i = 0; i < 12; i += 1) {
      const res = await request(app).post("/api/auth/login").send({ email: user.email, password: user.password });
      expect(res.status).toBe(200);
    }
  });

  it("keys IP limiters on the socket address when the proxy is not trusted (X-Forwarded-For is ignored)", async () => {
    const app = limitedApp();
    for (let i = 0; i < 10; i += 1) {
      const res = await request(app).post("/api/auth/register").set("X-Forwarded-For", `10.0.0.${i}`).send({});
      expect(res.status).toBe(400);
    }
    const res = await request(app).post("/api/auth/register").set("X-Forwarded-For", "10.9.9.9").send({});
    expect(res.status).toBe(429);
  });

  it("keys write limiters per user, not per IP", async () => {
    const app = limitedApp();
    const a = await createTestUser();
    const b = await createTestUser();

    for (let i = 0; i < 60; i += 1) {
      const res = await request(app).get("/api/post/search?query=hello").set(authHeader(a.token));
      expect(res.status).toBe(200);
    }
    const limited = await request(app).get("/api/post/search?query=hello").set(authHeader(a.token));
    expect(limited.status).toBe(429);
    expect(limited.body.code).toBe("rate_limited");

    // Same IP, different user: separate bucket.
    const other = await request(app).get("/api/post/search?query=hello").set(authHeader(b.token));
    expect(other.status).toBe(200);

    // Unrelated routes are not affected by the search bucket.
    const feed = await request(app).get("/api/post").set(authHeader(a.token));
    expect(feed.status).toBe(200);
  });

  it("is disabled by RATE_LIMITS=off (the test default)", async () => {
    for (let i = 0; i < 12; i += 1) {
      const res = await request(getTestApp())
        .post("/api/auth/login")
        .send({ email: "x@example.com", password: "wrong-password" });
      expect(res.status).toBe(401);
    }
  });
});

describe("demo guard", () => {
  it("blocks identity, credential and upload actions for the demo account", async () => {
    const demo = await createTestUser({ isDemo: true });
    const agent = request(getTestApp());
    const send = { post: (p: string) => agent.post(p), patch: (p: string) => agent.patch(p) };

    const blocked: ["post" | "patch", string][] = [
      ["post", "/api/auth/password"],
      ["post", "/api/auth/logout-all"],
      ["patch", "/api/user/me"],
      ["patch", "/api/User/Me/"],
      ["post", "/api/uploads/sign"],
    ];
    for (const [method, path] of blocked) {
      const res = await send[method](path)
        .set(authHeader(demo.token))
        .send({ currentPassword: demo.password, newPassword: "something-else" });
      expect(res.status, `${method} ${path}`).toBe(403);
      expect(res.body.code, `${method} ${path}`).toBe("demo_read_only");
    }

    // The session survived (logout-all was refused).
    expect((await request(getTestApp()).get("/api/auth/me").set(authHeader(demo.token))).body.isDemo).toBe(true);
  });

  it("still lets the demo account post, and does not affect normal users", async () => {
    const demo = await createTestUser({ isDemo: true });
    const post = await request(getTestApp())
      .post("/api/post")
      .set(authHeader(demo.token))
      .send({ content: "hello from demo" });
    expect(post.status).toBe(201);

    const normal = await createTestUser();
    const res = await request(getTestApp()).post("/api/auth/logout-all").set(authHeader(normal.token));
    expect(res.status).toBe(204);
  });
});

describe("environment validation", () => {
  afterEach(() => vi.unstubAllEnvs());

  it("sizes Prisma's pool explicitly unless DATABASE_URL already does", () => {
    const env = { DATABASE_URL: "postgresql://x", JWT_SECRET: "s" };
    expect(loadEnv(env).DB_WRITE_POOL_SIZE).toBe(10);
    expect(loadEnv({ ...env, DB_WRITE_POOL_SIZE: "" }).DB_WRITE_POOL_SIZE).toBe(10);
    expect(loadEnv({ ...env, DB_WRITE_POOL_SIZE: "4" }).DB_WRITE_POOL_SIZE).toBe(4);
    for (const size of ["0", "-1", "1.5", "ten"]) {
      expect(() => loadEnv({ ...env, DB_WRITE_POOL_SIZE: size })).toThrow(/DB_WRITE_POOL_SIZE/);
    }

    const poolSize = (url: string, size?: string) => {
      vi.stubEnv("DATABASE_URL", url);
      vi.stubEnv("DB_WRITE_POOL_SIZE", size);
      return prismaPoolSettings().pool.max;
    };
    expect(poolSize("postgresql://h/db")).toBe(10);
    expect(poolSize("postgresql://h/db", "")).toBe(10);
    expect(poolSize("postgresql://h/db?schema=a", "4")).toBe(4);
    expect(poolSize("postgresql://h/db?connection_limit=7", "4")).toBe(7);
  });

  const base = { DATABASE_URL: "postgresql://x/y", JWT_SECRET: "dev" } as NodeJS.ProcessEnv;
  const prod = {
    ...base,
    NODE_ENV: "production",
    JWT_SECRET: "a".repeat(40),
    CLIENT_URL: "https://app.example",
  } as NodeJS.ProcessEnv;

  it("accepts a minimal development config with defaults", () => {
    const env = loadEnv(base);
    expect(env.PORT).toBe(3000);
    expect(env.TRUST_PROXY).toBe("loopback");
    expect(env.clientOrigins).toEqual(["http://localhost:5173"]);
    expect(env.redisUrl).toBeNull();
    expect(env.rateLimitsEnabled).toBe(true);
  });

  it("fails fast on missing or weak production settings", () => {
    expect(() => loadEnv({})).toThrow(EnvValidationError);
    expect(() => loadEnv({ ...prod, JWT_SECRET: "short" })).toThrow(/JWT_SECRET/);
    expect(() => loadEnv({ ...prod, JWT_SECRET: `change-me-${"x".repeat(40)}` })).toThrow(/JWT_SECRET/);
    expect(() => loadEnv({ ...prod, CLIENT_URL: undefined })).toThrow(/CLIENT_URL/);
    expect(loadEnv(prod).isProduction).toBe(true);
  });

  it("parses TRUST_PROXY, CLIENT_URL lists, Redis and RATE_LIMITS", () => {
    expect(loadEnv({ ...base, TRUST_PROXY: "1" }).TRUST_PROXY).toBe(1);
    expect(loadEnv({ ...base, TRUST_PROXY: "false" }).TRUST_PROXY).toBe(false);
    expect(loadEnv({ ...base, CLIENT_URL: "https://a.example/, https://b.example" }).clientOrigins).toEqual([
      "https://a.example",
      "https://b.example",
    ]);
    expect(loadEnv({ ...base, REDIS_URL: "redis://r:6379" }).redisUrl).toBe("redis://r:6379");
    expect(loadEnv({ ...base, REDIS_URL: "redis://r:6379", SKIP_REDIS: "true" }).redisUrl).toBeNull();
    expect(loadEnv({ ...base, RATE_LIMITS: "off" }).rateLimitsEnabled).toBe(false);
    expect(loadEnv({ ...prod, RATE_LIMITS: "off" }).rateLimitsEnabled).toBe(true);
  });

  it("validates the read pool settings instead of passing NaN to the pool", () => {
    expect(loadEnv(base)).toMatchObject({ DB_READ_POOL_SIZE: 20, DB_SEARCH_POOL_SIZE: 3, DB_PREPARE: "1" });
    expect(loadEnv({ ...base, DB_READ_POOL_SIZE: "", DB_SEARCH_POOL_SIZE: " ", DB_PREPARE: "" })).toMatchObject({
      DB_READ_POOL_SIZE: 20,
      DB_SEARCH_POOL_SIZE: 3,
      DB_PREPARE: "1",
    });
    expect(loadEnv({ ...base, DB_READ_POOL_SIZE: "8", DB_SEARCH_POOL_SIZE: "2", DB_PREPARE: "0" })).toMatchObject({
      DB_READ_POOL_SIZE: 8,
      DB_SEARCH_POOL_SIZE: 2,
      DB_PREPARE: "0",
    });
    for (const size of ["2O", "0", "-1", "1.5"]) {
      expect(() => loadEnv({ ...base, DB_READ_POOL_SIZE: size })).toThrow(/DB_READ_POOL_SIZE/);
      expect(() => loadEnv({ ...base, DB_SEARCH_POOL_SIZE: size })).toThrow(/DB_SEARCH_POOL_SIZE/);
    }
    expect(() => loadEnv({ ...base, DB_PREPARE: "false" })).toThrow(/DB_PREPARE/);
  });
});
