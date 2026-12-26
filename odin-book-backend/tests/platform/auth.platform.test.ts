import jwt from "jsonwebtoken";
import request from "supertest";
import { describe, expect, it } from "vitest";
import prisma from "../../src/db/prisma.js";
import { JWT_AUDIENCE, JWT_ISSUER } from "../../src/modules/auth/tokens.js";
import { authHeader, createTestUser } from "../helpers.js";
import { getTestApp } from "../testApp.js";

const secret = () => process.env.JWT_SECRET as string;
const app = () => request(getTestApp());

const register = (overrides: Record<string, unknown> = {}) =>
  app()
    .post("/api/auth/register")
    .send({
      email: "person@example.com",
      password: "secret123",
      username: "Person",
      handler: "person",
      ...overrides,
    });

describe("register / login contract", () => {
  it("returns 201 with a token and the AuthUser shape", async () => {
    const res = await register();
    expect(res.status).toBe(201);
    expect(res.body.success).toBe(true);
    expect(res.body.token).toBeTypeOf("string");
    expect(Object.keys(res.body.user).sort()).toEqual(
      ["about", "avatar", "banner", "createdAt", "email", "handler", "id", "isDemo", "username"].sort(),
    );
    expect(res.body.user.isDemo).toBe(false);
    expect(res.body.user).not.toHaveProperty("password");

    const me = await app().get("/api/auth/me").set(authHeader(res.body.token));
    expect(me.status).toBe(200);
    expect(me.body.id).toBe(res.body.user.id);
  });

  it("normalizes email (trim + lowercase) so login is case-insensitive", async () => {
    const res = await register({ email: "  MiXeD@Example.COM " });
    expect(res.status).toBe(201);
    expect(res.body.user.email).toBe("mixed@example.com");

    const login = await app().post("/api/auth/login").send({ email: "MIXED@example.com", password: "secret123" });
    expect(login.status).toBe(200);

    const dup = await register({ email: "mixed@EXAMPLE.com", handler: "other" });
    expect(dup.status).toBe(409);
    expect(dup.body.message).toBe("Email already in use");
  });

  it("rejects reserved handles, control characters and >72-byte passwords", async () => {
    const reserved = await register({ handler: "@Settings" });
    expect(reserved.status).toBe(400);
    expect(reserved.body.code).toBe("validation_error");
    expect(reserved.body.details.fieldErrors.handler).toBeDefined();

    const control = await register({ username: "Bad‮Name" });
    expect(control.status).toBe(400);

    const blank = await register({ username: "   " });
    expect(blank.status).toBe(400);

    // 36 two-byte characters = 72 bytes is fine; 37 is not.
    const ok = await register({ password: "é".repeat(36) });
    expect(ok.status).toBe(201);
    const tooLong = await register({ email: "x@example.com", handler: "xx", password: "é".repeat(37) });
    expect(tooLong.status).toBe(400);
  });

  it("names the missing fields when the request has no body", async () => {
    const res = await app().post("/api/auth/login");
    expect(res.status).toBe(400);
    expect(res.body.code).toBe("validation_error");
    expect(Object.keys(res.body.details.fieldErrors).sort()).toEqual(["email", "password"]);
  });

  it("returns the same 401 for an unknown email and a wrong password, in comparable time", async () => {
    await register();

    const t0 = performance.now();
    const unknown = await app().post("/api/auth/login").send({ email: "nobody@example.com", password: "secret123" });
    const unknownMs = performance.now() - t0;

    const t1 = performance.now();
    const wrong = await app().post("/api/auth/login").send({ email: "person@example.com", password: "wrongpass" });
    const wrongMs = performance.now() - t1;

    expect(unknown.status).toBe(401);
    expect(wrong.status).toBe(401);
    expect(unknown.body).toMatchObject({ message: "Invalid email or password", code: "unauthorized" });
    expect(wrong.body.message).toBe(unknown.body.message);
    // Both paths run a cost-12 bcrypt comparison.
    expect(unknownMs).toBeGreaterThan(wrongMs * 0.3);
  });

  it("uses bcrypt cost 12 for new hashes and upgrades legacy hashes on login", async () => {
    const created = await register();
    const row = await prisma.user.findUniqueOrThrow({ where: { id: created.body.user.id } });
    expect(row.password.startsWith("$2b$12$")).toBe(true);

    const legacy = await createTestUser({ email: "legacy@example.com" }); // cost 4
    const login = await app().post("/api/auth/login").send({ email: legacy.email, password: legacy.password });
    expect(login.status).toBe(200);
    const upgraded = await prisma.user.findUniqueOrThrow({ where: { id: legacy.id } });
    expect(upgraded.password.startsWith("$2b$12$")).toBe(true);
  });
});

describe("session tokens", () => {
  it("contain only sub/tv with pinned alg, issuer and audience", async () => {
    const user = await createTestUser();
    const decoded = jwt.decode(user.token, { complete: true });
    expect(decoded?.header.alg).toBe("HS256");
    const payload = decoded?.payload as jwt.JwtPayload;
    expect(Object.keys(payload).sort()).toEqual(["aud", "exp", "iat", "iss", "sub", "tv"]);
    expect(payload.sub).toBe(user.id);
    expect(payload.tv).toBe(0);
    expect(payload.iss).toBe(JWT_ISSUER);
    expect(payload.aud).toBe(JWT_AUDIENCE);
    expect((payload.exp as number) - (payload.iat as number)).toBe(7 * 24 * 3600);
  });

  it("rejects every bad token with 401", async () => {
    const user = await createTestUser();
    const base = { sub: user.id, tv: 0 };
    const opts = { issuer: JWT_ISSUER, audience: JWT_AUDIENCE };
    const cases: Record<string, string | undefined> = {
      missing: undefined,
      malformed: "Token abc",
      garbage: "Bearer not-a-jwt",
      legacy: `Bearer ${jwt.sign({ id: user.id, email: user.email, handler: user.handler }, secret(), { expiresIn: "1h" })}`,
      expired: `Bearer ${jwt.sign(base, secret(), { ...opts, expiresIn: -10 })}`,
      wrongAlg: `Bearer ${jwt.sign(base, secret(), { ...opts, algorithm: "HS512", expiresIn: "1h" })}`,
      wrongAudience: `Bearer ${jwt.sign(base, secret(), { issuer: JWT_ISSUER, audience: "someone-else", expiresIn: "1h" })}`,
      wrongSecret: `Bearer ${jwt.sign(base, "another-secret-another-secret-0123456", { ...opts, expiresIn: "1h" })}`,
      unknownUser: `Bearer ${jwt.sign({ ...base, sub: "00000000-0000-0000-0000-000000000000" }, secret(), { ...opts, expiresIn: "1h" })}`,
      staleVersion: `Bearer ${jwt.sign({ ...base, tv: 5 }, secret(), { ...opts, expiresIn: "1h" })}`,
    };

    for (const [name, header] of Object.entries(cases)) {
      const req = app().get("/api/auth/me");
      if (header) req.set("Authorization", header);
      const res = await req;
      expect(res.status, name).toBe(401);
      expect(res.body.code, name).toBe("unauthorized");
    }

    // Domain routers use the same middleware.
    const posts = await app()
      .get("/api/post")
      .set("Authorization", cases.expired as string);
    expect(posts.status).toBe(401);
  });

  it("loads req.user fresh from the database on every request", async () => {
    const user = await createTestUser();
    await prisma.user.update({ where: { id: user.id }, data: { username: "Renamed" } });
    const me = await app().get("/api/auth/verify-token").set(authHeader(user.token));
    expect(me.status).toBe(200);
    expect(me.body.username).toBe("Renamed");

    await prisma.user.delete({ where: { id: user.id } });
    const gone = await app().get("/api/auth/me").set(authHeader(user.token));
    expect(gone.status).toBe(401);
  });

  // Reads run their handler while the user lookup is in flight (middleware/auth.ts): the
  // response is held until the lookup succeeds, and a failed lookup replaces it entirely.
  it("never sends a read's data for a revoked or deleted session", async () => {
    const author = await createTestUser();
    await prisma.post.create({ data: { authorId: author.id, content: "visible to valid sessions" } });

    const reader = await createTestUser();
    const ok = await app().get("/api/post?feedType=for-you").set(authHeader(reader.token));
    expect(ok.status).toBe(200);
    expect(ok.body.posts.length).toBeGreaterThan(0);

    await prisma.user.update({ where: { id: reader.id }, data: { tokenVersion: { increment: 1 } } });
    for (const path of ["/api/post?feedType=for-you", `/api/user/${author.handler}`, "/api/post/trends"]) {
      const revoked = await app().get(path).set(authHeader(reader.token));
      expect(revoked.status, path).toBe(401);
      expect(revoked.body.code).toBe("unauthorized");
      expect(revoked.body).not.toHaveProperty("posts");
      expect(revoked.body).not.toHaveProperty("handler");
      // Headers the data response set are dropped (an ETag, if any, is the error body's own).
      expect(revoked.headers["cache-control"]).toBeUndefined();
      expect(Number(revoked.headers["content-length"])).toBe(Buffer.byteLength(JSON.stringify(revoked.body)));
    }

    await prisma.user.delete({ where: { id: author.id } });
    const deleted = await app().get("/api/post?feedType=for-you").set(authHeader(author.token));
    expect(deleted.status).toBe(401);
    expect(deleted.body).not.toHaveProperty("posts");
  });
});

describe("password change and logout everywhere", () => {
  it("POST /api/auth/password verifies the current password and revokes other sessions", async () => {
    const user = await createTestUser();

    const wrong = await app()
      .post("/api/auth/password")
      .set(authHeader(user.token))
      .send({ currentPassword: "not-it-at-all", newPassword: "brand-new-pass" });
    expect(wrong.status).toBe(400);
    expect(wrong.body.code).toBe("invalid_password");

    const invalid = await app()
      .post("/api/auth/password")
      .set(authHeader(user.token))
      .send({ currentPassword: user.password, newPassword: "short" });
    expect(invalid.status).toBe(400);
    expect(invalid.body.code).toBe("validation_error");

    const ok = await app()
      .post("/api/auth/password")
      .set(authHeader(user.token))
      .send({ currentPassword: user.password, newPassword: "brand-new-pass" });
    expect(ok.status).toBe(200);
    expect(ok.body.token).toBeTypeOf("string");

    expect((await app().get("/api/auth/me").set(authHeader(user.token))).status).toBe(401);
    expect((await app().get("/api/auth/me").set(authHeader(ok.body.token))).status).toBe(200);

    const oldLogin = await app().post("/api/auth/login").send({ email: user.email, password: user.password });
    expect(oldLogin.status).toBe(401);
    const newLogin = await app().post("/api/auth/login").send({ email: user.email, password: "brand-new-pass" });
    expect(newLogin.status).toBe(200);
  });

  it("POST /api/auth/logout-all returns 204 and revokes every token", async () => {
    const user = await createTestUser();
    const second = await app().post("/api/auth/login").send({ email: user.email, password: user.password });
    expect(second.status).toBe(200);

    const res = await app().post("/api/auth/logout-all").set(authHeader(user.token));
    expect(res.status).toBe(204);

    expect((await app().get("/api/auth/me").set(authHeader(user.token))).status).toBe(401);
    expect((await app().get("/api/auth/me").set(authHeader(second.body.token))).status).toBe(401);

    const fresh = await app().post("/api/auth/login").send({ email: user.email, password: user.password });
    expect((await app().get("/api/auth/me").set(authHeader(fresh.body.token))).status).toBe(200);
  });
});
