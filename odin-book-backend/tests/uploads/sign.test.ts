import { createHash } from "node:crypto";
import { afterEach, describe, expect, it } from "vitest";
import {
  CLOUDINARY_ENV,
  api,
  authHeader,
  createTestUser,
  disableCloudinary,
  enableCloudinary,
} from "../posts/support.js";

/** Cloudinary's documented signature: sha1 of sorted `k=v` pairs joined by `&`, plus the secret. */
const expectedSignature = (fields: Record<string, string>) => {
  const signed = Object.entries(fields)
    .filter(([key]) => !["api_key", "signature", "file", "resource_type", "cloud_name"].includes(key))
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([key, value]) => `${key}=${value}`)
    .join("&");
  return createHash("sha1")
    .update(signed + CLOUDINARY_ENV.CLOUDINARY_API_SECRET)
    .digest("hex");
};

afterEach(disableCloudinary);

describe("POST /api/uploads/sign", () => {
  it("returns 503 uploads_disabled without Cloudinary configuration", async () => {
    disableCloudinary();
    const user = await createTestUser();
    const res = await api().post("/api/uploads/sign").set(authHeader(user.token)).send({ purpose: "post" });
    expect(res.status).toBe(503);
    expect(res.body.code).toBe("uploads_disabled");
  });

  it("signs a server-owned location and ignores client folder/publicId", async () => {
    enableCloudinary();
    const user = await createTestUser();
    const res = await api()
      .post("/api/uploads/sign")
      .set(authHeader(user.token))
      .send({ purpose: "post", folder: "social_media_profile", publicId: "victim_avatar", overwrite: "true" });

    expect(res.status).toBe(200);
    expect(res.body.uploadUrl).toBe("https://api.cloudinary.com/v1_1/odin-test-cloud/image/upload");
    expect(res.body.resourceType).toBe("image");
    const { fields } = res.body as { fields: Record<string, string> };
    expect(fields.public_id).toMatch(
      new RegExp(`^odin-book/${user.id}/post/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$`),
    );
    expect(fields.overwrite).toBe("false");
    expect(fields.api_key).toBe(CLOUDINARY_ENV.CLOUDINARY_API_KEY);
    expect(fields).not.toHaveProperty("folder");
    expect(Object.values(fields).join(" ")).not.toContain("victim");
    expect(Math.abs(Number(fields.timestamp) - Date.now() / 1000)).toBeLessThan(60);
    expect(fields.signature).toBe(expectedSignature(fields));
    expect(JSON.stringify(res.body)).not.toContain(CLOUDINARY_ENV.CLOUDINARY_API_SECRET);
  });

  it("gives every upload a fresh public id", async () => {
    enableCloudinary();
    const user = await createTestUser();
    const sign = () => api().post("/api/uploads/sign").set(authHeader(user.token)).send({ purpose: "avatar" });
    const [a, b] = await Promise.all([sign(), sign()]);
    expect(a.body.fields.public_id).toContain(`odin-book/${user.id}/avatar/`);
    expect(a.body.fields.public_id).not.toBe(b.body.fields.public_id);
  });

  it("allows video only for posts", async () => {
    enableCloudinary();
    const user = await createTestUser();
    const ok = await api()
      .post("/api/uploads/sign")
      .set(authHeader(user.token))
      .send({ purpose: "post", resourceType: "video" });
    expect(ok.status).toBe(200);
    expect(ok.body.uploadUrl).toMatch(/\/video\/upload$/);

    const bad = await api()
      .post("/api/uploads/sign")
      .set(authHeader(user.token))
      .send({ purpose: "banner", resourceType: "video" });
    expect(bad.status).toBe(400);
  });

  it("validates the purpose", async () => {
    enableCloudinary();
    const user = await createTestUser();
    for (const body of [{}, { purpose: "anything" }, { purpose: "post", resourceType: "raw" }]) {
      const res = await api().post("/api/uploads/sign").set(authHeader(user.token)).send(body);
      expect(res.status).toBe(400);
      expect(res.body.code).toBe("validation_error");
    }
  });

  it("refuses the demo account", async () => {
    enableCloudinary();
    const demo = await createTestUser({ isDemo: true });
    const res = await api().post("/api/uploads/sign").set(authHeader(demo.token)).send({ purpose: "post" });
    expect(res.status).toBe(403);
    expect(res.body.code).toBe("demo_read_only");
  });

  it("requires authentication", async () => {
    const res = await api().post("/api/uploads/sign").send({ purpose: "post" });
    expect(res.status).toBe(401);
  });
});
