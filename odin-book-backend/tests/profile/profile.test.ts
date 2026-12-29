import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import cloudinary from "../../src/config/cloudinary.js";
import {
  api,
  authHeader,
  createTestUser,
  disableCloudinary,
  enableCloudinary,
  ownPublicId,
  prisma,
} from "../posts/support.js";

let destroy: ReturnType<typeof vi.spyOn>;

beforeEach(() => {
  enableCloudinary();
  destroy = vi.spyOn(cloudinary.uploader, "destroy").mockResolvedValue({ result: "ok" });
});
afterEach(() => {
  destroy.mockRestore();
  disableCloudinary();
});

const AUTH_USER_KEYS = ["about", "avatar", "banner", "createdAt", "email", "handler", "id", "isDemo", "username"];

describe("PATCH /api/user/me", () => {
  it("updates username/about and returns the AuthUser shape only", async () => {
    const user = await createTestUser();
    const res = await api()
      .patch("/api/user/me")
      .set(authHeader(user.token))
      .send({ username: "  New Name  ", about: "Hello\nworld" });
    expect(res.status).toBe(200);
    expect(Object.keys(res.body).sort()).toEqual(AUTH_USER_KEYS);
    expect(res.body.username).toBe("New Name");
    expect(res.body.about).toBe("Hello\nworld");
    expect(JSON.stringify(res.body)).not.toMatch(/password|PublicId|\$2b\$/);
  });

  it("validates input (length, control characters)", async () => {
    const user = await createTestUser();
    for (const body of [
      { username: "x".repeat(31) },
      { username: "   " },
      { about: "a".repeat(161) },
      { username: "evil‮name" },
    ]) {
      const res = await api().patch("/api/user/me").set(authHeader(user.token)).send(body);
      expect(res.status, JSON.stringify(body)).toBe(400);
      expect(res.body.code).toBe("validation_error");
    }
  });

  it("sets avatar and banner from own public ids, building the URL on the server", async () => {
    const user = await createTestUser();
    const avatarPublicId = ownPublicId(user.id, "avatar");
    const bannerPublicId = ownPublicId(user.id, "banner");
    const res = await api().patch("/api/user/me").set(authHeader(user.token)).send({ avatarPublicId, bannerPublicId });
    expect(res.status).toBe(200);
    expect(res.body.avatar).toBe(`https://res.cloudinary.com/odin-test-cloud/image/upload/${avatarPublicId}`);
    expect(res.body.banner).toBe(`https://res.cloudinary.com/odin-test-cloud/image/upload/${bannerPublicId}`);
    const row = await prisma.user.findUniqueOrThrow({ where: { id: user.id } });
    expect(row.avatarPublicId).toBe(avatarPublicId);
    expect(destroy).not.toHaveBeenCalled();
  });

  it("destroys the previous asset (read from the DB) after replacing or removing it", async () => {
    const user = await createTestUser();
    const first = ownPublicId(user.id, "avatar");
    const second = ownPublicId(user.id, "avatar");
    await api().patch("/api/user/me").set(authHeader(user.token)).send({ avatarPublicId: first }).expect(200);
    await api().patch("/api/user/me").set(authHeader(user.token)).send({ avatarPublicId: second }).expect(200);
    expect(destroy).toHaveBeenCalledTimes(1);
    expect(destroy.mock.calls[0][0]).toBe(first);

    const removed = await api().patch("/api/user/me").set(authHeader(user.token)).send({ avatarPublicId: null });
    expect(removed.status).toBe(200);
    expect(removed.body.avatar).toBeNull();
    expect(destroy).toHaveBeenCalledTimes(2);
    expect(destroy.mock.calls[1][0]).toBe(second);
  });

  it("answers without waiting for Cloudinary", async () => {
    destroy.mockReturnValue(new Promise(() => undefined));
    const user = await createTestUser();
    const avatarPublicId = ownPublicId(user.id, "avatar");
    await prisma.user.update({ where: { id: user.id }, data: { avatarPublicId } });
    await api()
      .patch("/api/user/me")
      .set(authHeader(user.token))
      .send({ avatarPublicId: null })
      .timeout(5_000)
      .expect(200);
    expect(destroy).toHaveBeenCalledTimes(1);
  });

  it("never destroys an asset it does not own", async () => {
    const user = await createTestUser();
    await prisma.user.update({
      where: { id: user.id },
      data: { avatar: "https://example.com/x.png", avatarPublicId: "someone/else" },
    });
    await api().patch("/api/user/me").set(authHeader(user.token)).send({ avatarPublicId: null }).expect(200);
    expect(destroy).not.toHaveBeenCalled();
  });

  it("rejects foreign, malformed or wrong-purpose public ids", async () => {
    const [user, other] = await Promise.all([createTestUser(), createTestUser()]);
    const foreign = await api()
      .patch("/api/user/me")
      .set(authHeader(user.token))
      .send({ avatarPublicId: ownPublicId(other.id, "avatar") });
    expect(foreign.status).toBe(403);

    for (const avatarPublicId of ["social_media_profile/victim", ownPublicId(user.id, "post"), "odin-book/../x"]) {
      const res = await api().patch("/api/user/me").set(authHeader(user.token)).send({ avatarPublicId });
      expect(res.status, avatarPublicId).toBe(400);
    }
    const row = await prisma.user.findUniqueOrThrow({ where: { id: user.id } });
    expect(row.avatar).toBeNull();
  });

  it("returns 503 for image ids when uploads are disabled (text edits still work)", async () => {
    disableCloudinary();
    const user = await createTestUser();
    const res = await api()
      .patch("/api/user/me")
      .set(authHeader(user.token))
      .send({ avatarPublicId: ownPublicId(user.id, "avatar") });
    expect(res.status).toBe(503);
    expect(res.body.code).toBe("uploads_disabled");
    await api().patch("/api/user/me").set(authHeader(user.token)).send({ about: "ok" }).expect(200);
  });

  it("rejects multipart with 415", async () => {
    const user = await createTestUser();
    const res = await api().patch("/api/user/me").set(authHeader(user.token)).field("username", "x");
    expect(res.status).toBe(415);
    expect(res.body.code).toBe("unsupported_media_type");
  });

  it("is read-only for the demo account", async () => {
    const demo = await createTestUser({ isDemo: true });
    const res = await api().patch("/api/user/me").set(authHeader(demo.token)).send({ username: "Hacked" });
    expect(res.status).toBe(403);
    expect(res.body.code).toBe("demo_read_only");
  });
});

describe("POST /api/user/edit (legacy alias)", () => {
  it("uses the same handler", async () => {
    const user = await createTestUser();
    const res = await api().post("/api/user/edit").set(authHeader(user.token)).send({ about: "legacy" });
    expect(res.status).toBe(200);
    expect(res.body.about).toBe("legacy");
    expect(res.body).not.toHaveProperty("password");

    const multipart = await api().post("/api/user/edit").set(authHeader(user.token)).field("about", "x");
    expect(multipart.status).toBe(415);
  });
});
