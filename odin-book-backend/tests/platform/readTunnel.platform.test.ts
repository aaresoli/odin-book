import request from "supertest";
import { describe, expect, it } from "vitest";
import prisma from "../../src/db/prisma.js";
import { authHeader, createTestUser } from "../helpers.js";
import { getTestApp } from "../testApp.js";

const app = () => request(getTestApp());
const read = (token: string, path: unknown) => app().post("/api/read").set(authHeader(token)).send({ path });

describe("POST /api/read (cross-origin read tunnel)", () => {
  it("answers exactly like the GET it names, query string included", async () => {
    const author = await createTestUser();
    for (let i = 0; i < 3; i++) {
      await prisma.post.create({ data: { authorId: author.id, content: `tunnel post ${i}` } });
    }
    const viewer = await createTestUser();

    for (const path of [
      "/api/post?feedType=for-you&limit=2",
      `/api/user/${author.handler}`,
      `/api/post/user/${author.handler}?tab=posts`,
      "/api/auth/me",
    ]) {
      const direct = await app().get(path).set(authHeader(viewer.token));
      const tunnelled = await read(viewer.token, path);
      expect(tunnelled.status, path).toBe(direct.status);
      expect(tunnelled.body, path).toEqual(direct.body);
    }
    const page = await read(viewer.token, "/api/post?feedType=for-you&limit=2");
    expect(page.body.posts).toHaveLength(2);
    expect(page.body.nextCursor).toEqual(expect.any(String));
  });

  it("revalidates with If-None-Match like a GET (304, no body)", async () => {
    const viewer = await createTestUser();
    const first = await read(viewer.token, "/api/auth/me");
    expect(first.status).toBe(200);
    const etag = first.headers.etag;
    expect(etag).toEqual(expect.any(String));
    const again = await read(viewer.token, "/api/auth/me").set("If-None-Match", etag);
    expect(again.status).toBe(304);
    expect(again.text ?? "").toBe("");
  });

  it("applies the same auth, validation and not-found handling", async () => {
    const viewer = await createTestUser();
    expect((await app().post("/api/read").send({ path: "/api/auth/me" })).status).toBe(401);
    expect((await read(viewer.token, "/api/post?feedType=for-you&limit=-1")).status).toBe(400);
    expect((await read(viewer.token, "/api/user/nobody_here_123")).status).toBe(404);
    expect((await read(viewer.token, "/api/does-not-exist")).status).toBe(404);

    await prisma.user.update({ where: { id: viewer.id }, data: { tokenVersion: { increment: 1 } } });
    const revoked = await read(viewer.token, "/api/post?feedType=for-you");
    expect(revoked.status).toBe(401);
    expect(revoked.body).not.toHaveProperty("posts");
  });

  it("only runs API reads, never writes or itself", async () => {
    const viewer = await createTestUser();
    for (const path of [
      undefined,
      42,
      "/health",
      "api/auth/me",
      "/api/read",
      "/api/read?x=1",
      "/api/a b",
      "/api/x#y",
    ]) {
      const res = await read(viewer.token, path);
      expect(res.status, String(path)).toBe(400);
    }
    // A write route under a read: only its GET handler (if any) can match.
    const res = await read(viewer.token, "/api/auth/logout-all");
    expect(res.status).toBe(404);
    expect((await prisma.user.findUniqueOrThrow({ where: { id: viewer.id } })).tokenVersion).toBe(0);
  });
});
