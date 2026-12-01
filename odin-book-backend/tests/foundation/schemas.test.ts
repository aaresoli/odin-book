import { describe, expect, it } from "vitest";
import {
  createPostSchema,
  editPostSchema,
  hashtagParamsSchema,
  postSearchQuerySchema,
  userPostsQuerySchema,
} from "../../../shared/schemas/posts.js";
import { updateProfileSchema } from "../../../shared/schemas/users.js";
import { sendMessageSchema } from "../../../shared/schemas/messages.js";
import { reportSchema } from "../../../shared/schemas/common.js";

const UUID = "4b0a3c5e-6f7a-4b1c-9d2e-3f4a5b6c7d8e";

describe("shared schemas (contract v2)", () => {
  it("createPostSchema requires content, media, gif or quote; trims content", () => {
    expect(createPostSchema.safeParse({}).success).toBe(false);
    expect(createPostSchema.safeParse({ content: "   " }).success).toBe(false);
    expect(createPostSchema.parse({ content: "  hi  " }).content).toBe("hi");
    expect(createPostSchema.safeParse({ quotedPostId: UUID }).success).toBe(true);
    expect(createPostSchema.safeParse({ content: "x".repeat(301) }).success).toBe(false);
    expect(createPostSchema.safeParse({ content: "hi", parentId: "nope" }).success).toBe(false);
  });

  it("createPostSchema validates media and Giphy gifs and caps the total at 4", () => {
    const media = { publicId: "odin-book/u/post/abc", type: "IMAGE", alt: "A cat", width: 800, height: 600 };
    expect(createPostSchema.safeParse({ media: [media] }).success).toBe(true);
    expect(createPostSchema.safeParse({ media: [{ ...media, type: "GIF" }] }).success).toBe(false);
    expect(createPostSchema.safeParse({ media: [{ ...media, alt: "a".repeat(1001) }] }).success).toBe(false);
    expect(
      createPostSchema.safeParse({ gif: { url: "https://media.giphy.com/media/x/giphy.gif" } }).success,
    ).toBe(true);
    for (const url of ["https://evil.com/x.gif", "http://media.giphy.com/x.gif", "https://giphy.com.evil.io/x"]) {
      expect(createPostSchema.safeParse({ gif: { url } }).success).toBe(false);
    }
    expect(
      createPostSchema.safeParse({
        media: [media, media, media, media],
        gif: { url: "https://media.giphy.com/x.gif" },
      }).success,
    ).toBe(false);
  });

  it("edit, report, search, tab and hashtag schemas", () => {
    expect(editPostSchema.safeParse({ content: "  " }).success).toBe(false);
    expect(reportSchema.parse({})).toEqual({});
    expect(reportSchema.safeParse({ reason: "x".repeat(281) }).success).toBe(false);
    expect(reportSchema.safeParse({ reason: { nested: true } }).success).toBe(false);
    expect(postSearchQuerySchema.safeParse({ query: " a " }).success).toBe(false);
    expect(postSearchQuerySchema.parse({ query: " ab " })).toEqual({ query: "ab", limit: 20 });
    expect(userPostsQuerySchema.safeParse({ tab: "weird" }).success).toBe(false);
    expect(hashtagParamsSchema.parse({ tag: "#TypeScript" })).toEqual({ tag: "typescript" });
    expect(hashtagParamsSchema.safeParse({ tag: "2024" }).success).toBe(false);
  });

  it("updateProfileSchema trims, bans control/format chars, allows null image ids", () => {
    expect(updateProfileSchema.parse({ username: "  Ada  " })).toEqual({ username: "Ada" });
    expect(updateProfileSchema.safeParse({ username: "   " }).success).toBe(false);
    expect(updateProfileSchema.safeParse({ username: "evil‮name" }).success).toBe(false);
    expect(updateProfileSchema.safeParse({ username: "zero​width" }).success).toBe(false);
    expect(updateProfileSchema.parse({ about: "line one\nline two" }).about).toBe("line one\nline two");
    expect(updateProfileSchema.safeParse({ about: "bell\u0007" }).success).toBe(false);
    expect(updateProfileSchema.safeParse({ about: "x".repeat(161) }).success).toBe(false);
    expect(updateProfileSchema.parse({ avatarPublicId: null, bannerPublicId: "odin-book/u/banner/b" })).toEqual({
      avatarPublicId: null,
      bannerPublicId: "odin-book/u/banner/b",
    });
  });

  it("sendMessageSchema trims and requires 1–1000 chars", () => {
    expect(sendMessageSchema.safeParse({ content: "   " }).success).toBe(false);
    expect(sendMessageSchema.parse({ content: " hi " })).toEqual({ content: "hi" });
    expect(sendMessageSchema.safeParse({ content: "x".repeat(1001) }).success).toBe(false);
  });
});
