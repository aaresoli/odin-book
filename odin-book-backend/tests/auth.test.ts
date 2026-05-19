import { describe, expect, it } from "vitest";
import request from "supertest";
import { getTestApp } from "./testApp.js";

describe("POST /api/auth/register", () => {
  it("creates a new user", async () => {
    const res = await request(getTestApp()).post("/api/auth/register").send({
      email: "new@example.com",
      password: "secret123",
      username: "Newbie",
      handler: "newbie",
    });
    expect(res.status).toBe(201);
    expect(res.body.success).toBe(true);
  });

  it("strips leading @ from handler", async () => {
    const res = await request(getTestApp()).post("/api/auth/register").send({
      email: "atsign@example.com",
      password: "secret123",
      username: "AtSign",
      handler: "@atsign",
    });
    expect(res.status).toBe(201);

    const login = await request(getTestApp()).post("/api/auth/login").send({
      email: "atsign@example.com",
      password: "secret123",
    });
    expect(login.status).toBe(200);
    expect(login.body.user.handler).toBe("atsign");
  });

  it("rejects duplicate handles", async () => {
    await request(getTestApp()).post("/api/auth/register").send({
      email: "dup1@example.com",
      password: "secret123",
      username: "Dup",
      handler: "dupe",
    });
    const dup = await request(getTestApp()).post("/api/auth/register").send({
      email: "dup2@example.com",
      password: "secret123",
      username: "Dup",
      handler: "dupe",
    });
    expect(dup.status).toBe(409);
  });

  it("rejects invalid passwords", async () => {
    const res = await request(getTestApp()).post("/api/auth/register").send({
      email: "bad@example.com",
      password: "short",
      username: "Bad",
      handler: "bad",
    });
    expect(res.status).toBe(400);
  });
});

describe("POST /api/auth/login", () => {
  it("returns a JWT for valid credentials", async () => {
    await request(getTestApp()).post("/api/auth/register").send({
      email: "login@example.com",
      password: "secret123",
      username: "Login",
      handler: "loginuser",
    });
    const res = await request(getTestApp()).post("/api/auth/login").send({
      email: "login@example.com",
      password: "secret123",
    });
    expect(res.status).toBe(200);
    expect(res.body.token).toBeTypeOf("string");
    expect(res.body.user.handler).toBe("loginuser");
  });

  it("rejects bad credentials", async () => {
    const res = await request(getTestApp()).post("/api/auth/login").send({
      email: "missing@example.com",
      password: "secret123",
    });
    expect(res.status).toBe(401);
  });
});
