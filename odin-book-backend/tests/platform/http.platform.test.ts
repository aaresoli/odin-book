import { Writable } from "node:stream";
import { Prisma } from "@prisma/client";
import pino from "pino";
import request from "supertest";
import { describe, expect, it } from "vitest";
import { z } from "zod";
import { buildApp } from "../../src/app.js";
import { AppError } from "../../src/lib/AppError.js";
import { toAppError } from "../../src/middleware/errorHandler.js";
import { authHeader, createTestUser } from "../helpers.js";
import { getTestApp } from "../testApp.js";

const app = () => request(getTestApp());

describe("error envelope", () => {
  it("maps malformed JSON to 400 with a request id and no stack", async () => {
    const res = await app().post("/api/auth/login").set("Content-Type", "application/json").send('{"email": "a@b.c",');
    expect(res.status).toBe(400);
    expect(res.body.code).toBe("bad_request");
    expect(res.body.requestId).toBe(res.headers["x-request-id"]);
    expect(res.body).not.toHaveProperty("stack");
  });

  it("maps oversized bodies to 413 payload_too_large", async () => {
    const res = await app()
      .post("/api/auth/login")
      .set("Content-Type", "application/json")
      .send(JSON.stringify({ email: "a@b.c", password: "x".repeat(1_100_000) }));
    expect(res.status).toBe(413);
    expect(res.body.code).toBe("payload_too_large");
  });

  it("returns JSON 404s for unknown routes (inside and outside /api)", async () => {
    const user = await createTestUser();
    for (const path of ["/api/nope", "/nope", "/api/auth/nope"]) {
      const res = await app().get(path).set(authHeader(user.token));
      expect(res.status, path).toBe(404);
      expect(res.type).toBe("application/json");
      expect(res.body.code).toBe("not_found");
    }
  });

  it("echoes a well-formed incoming X-Request-Id and replaces a malformed one", async () => {
    const ok = await app().get("/health").set("X-Request-Id", "abc-123");
    expect(ok.headers["x-request-id"]).toBe("abc-123");
    const bad = await app().get("/health").set("X-Request-Id", "bad id with spaces <script>");
    expect(bad.headers["x-request-id"]).toMatch(/^[0-9a-f-]{36}$/);
  });

  it("maps library errors to client-safe AppErrors", () => {
    const known = (code: string) =>
      new Prisma.PrismaClientKnownRequestError("internal details /home/x.ts", { code, clientVersion: "5" });
    expect(toAppError(known("P2002")).status).toBe(409);
    expect(toAppError(known("P2025")).status).toBe(404);
    expect(toAppError(known("P2003")).status).toBe(404);
    expect(toAppError(known("P2023")).status).toBe(404);
    expect(toAppError(known("P1001")).status).toBe(500);
    expect(toAppError(known("P2002")).message).not.toContain("/home");

    const validation = toAppError(
      new Prisma.PrismaClientValidationError("Invalid `prisma.x()` /home/y.ts", { clientVersion: "5" }),
    );
    expect(validation.status).toBe(400);
    expect(validation.message).not.toContain("prisma");

    const zodResult = z.object({ name: z.string() }).safeParse({});
    if (zodResult.success) throw new Error("expected failure");
    const zodError = toAppError(zodResult.error);
    expect(zodError.code).toBe("validation_error");
    expect(zodError.details).toMatchObject({ fieldErrors: { name: expect.any(Array) } });

    const multer = Object.assign(new Error("File too large"), { name: "MulterError", code: "LIMIT_FILE_SIZE" });
    expect(toAppError(multer)).toMatchObject({ status: 413, code: "payload_too_large" });

    const httpError = Object.assign(new Error("secret internals"), { status: 405, expose: false });
    expect(toAppError(httpError)).toMatchObject({ status: 405, message: "Bad request" });

    const unknown = toAppError(new Error("db password is hunter2"));
    expect(unknown).toMatchObject({ status: 500, code: "internal_error", message: "Something went wrong" });

    const own = AppError.rateLimited("slow", 12);
    expect(toAppError(own).headers).toEqual({ "Retry-After": "12" });
  });
});

describe("health and disclosure", () => {
  it("/ and /health disclose nothing", async () => {
    expect((await app().get("/")).body).toEqual({ status: "ok" });
    expect((await app().get("/health")).body).toEqual({ status: "ok" });
    expect((await app().get("/health")).headers["x-powered-by"]).toBeUndefined();
  });

  it("/health/ready checks the database and reports Redis", async () => {
    const res = await app().get("/health/ready");
    expect(res.status).toBe(200);
    expect(res.body).toEqual({ status: "ok", db: "ok", redis: "disabled" });
  });

  it("CORS does not allow credentials and caches preflights", async () => {
    const res = await app()
      .options("/api/auth/me")
      .set("Origin", "http://localhost:5173")
      .set("Access-Control-Request-Method", "GET")
      .set("Access-Control-Request-Headers", "authorization");
    expect(res.status).toBe(204);
    expect(res.headers["access-control-allow-origin"]).toBe("http://localhost:5173");
    expect(res.headers["access-control-allow-credentials"]).toBeUndefined();
    expect(res.headers["access-control-max-age"]).toBe("7200");
    expect(res.headers["access-control-allow-headers"]).toContain("Authorization");
    expect(res.headers["strict-transport-security"]).toEqual(expect.any(String));
    expect(res.headers["content-security-policy"]).toBeUndefined();

    const other = await app().get("/health").set("Origin", "https://evil.example");
    expect(other.headers["access-control-allow-origin"]).not.toBe("https://evil.example");
    expect(other.headers["strict-transport-security"]).toBe(res.headers["strict-transport-security"]);
    expect(other.headers["content-security-policy"]).toEqual(expect.any(String));
  });

  it("does not parse urlencoded bodies", async () => {
    const res = await app().post("/api/auth/login").type("form").send("email=a%40b.co&password=secret123");
    expect(res.status).toBe(400);
  });
});

describe("request log redaction", () => {
  it("never logs Authorization headers, tokens or tickets", async () => {
    const lines: string[] = [];
    const sink = new Writable({
      write(chunk, _enc, cb) {
        lines.push(chunk.toString());
        cb();
      },
    });
    const logger = pino({ level: "info" }, sink);
    const logged = buildApp({ logger });
    const user = await createTestUser();

    await request(logged).get("/api/auth/me").set(authHeader(user.token)).set("Cookie", "sid=cookie-secret");
    await request(logged).get("/api/realtime/stream?ticket=ticket-secret-value&x=1");
    await request(logged).get("/api/anything?token=query-token-value");

    const output = lines.join("");
    expect(output).toContain("request completed");
    expect(output).not.toContain(user.token);
    expect(output).not.toContain("Bearer");
    expect(output).not.toContain("cookie-secret");
    expect(output).not.toContain("ticket-secret-value");
    expect(output).not.toContain("query-token-value");
    expect(output).toContain("ticket=[redacted]");
    expect(output).toContain(`"userId":"${user.id}"`);
  });
});
