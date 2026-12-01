import { describe, expect, it } from "vitest";
import { extractHashtags, extractMentions } from "../../../shared/schemas/common.js";
import prisma from "../../src/db/prisma.js";
import { makePost, makeUser } from "./fixtures.js";

const tagsOf = async (postId: string) =>
  (await prisma.postHashtag.findMany({ where: { postId }, orderBy: { tag: "asc" } })).map((r) => r.tag);

const SAMPLES = [
  "Loving #TypeScript and #typescript and #Prisma",
  "#start of line, mid#word, (#paren) and #trailing.",
  "numbers #2024 #v2 #_ #a_b",
  "url https://example.com/#anchor and &#123; entity",
  "##double #x #" + "a".repeat(51) + " #" + "b".repeat(50),
  "emoji ✨#sparkle tab\t#tab newline\n#nl",
  "",
];

describe("hashtags", () => {
  it("extractHashtags normalizes, dedupes and applies the boundary rules", () => {
    expect(extractHashtags("Loving #TypeScript and #typescript, #Prisma!")).toEqual([
      "typescript",
      "prisma",
    ]);
    expect(extractHashtags("mid#word https://x.com/#a &#1; #2024 #v2")).toEqual(["v2"]);
    expect(extractHashtags(null)).toEqual([]);
  });

  it("the SQL trigger matches extractHashtags for every sample", async () => {
    const author = await makeUser();
    for (const content of SAMPLES) {
      const [row] = await prisma.$queryRaw<{ tags: string[] }[]>`
        SELECT COALESCE(array_agg(t ORDER BY t), '{}') AS tags FROM odin_extract_hashtags(${content}) t`;
      expect(row.tags).toEqual([...extractHashtags(content)].sort());
      const post = await makePost(author.id, { content });
      expect(await tagsOf(post.id)).toEqual([...extractHashtags(content)].sort());
    }
  });

  it("keeps PostHashtag in sync on edit and stores the post time", async () => {
    const author = await makeUser();
    const createdAt = new Date("2026-01-02T03:04:05.678Z");
    const post = await makePost(author.id, { content: "#One #two", createdAt });
    expect(await tagsOf(post.id)).toEqual(["one", "two"]);

    await prisma.post.update({ where: { id: post.id }, data: { content: "#two #Three" } });
    expect(await tagsOf(post.id)).toEqual(["three", "two"]);
    const row = await prisma.postHashtag.findFirstOrThrow({ where: { postId: post.id, tag: "three" } });
    expect(row.createdAt.toISOString()).toBe(createdAt.toISOString());

    await prisma.post.update({ where: { id: post.id }, data: { content: null } });
    expect(await tagsOf(post.id)).toEqual([]);

    const noContent = await makePost(author.id, { content: null });
    expect(await tagsOf(noContent.id)).toEqual([]);
  });

  it("extractMentions ignores emails and over-long handles", () => {
    expect(extractMentions("hi @Alice, mail bob@example.com, @al @a @toolonghandle_1234 @Alice")).toEqual([
      "alice",
      "al",
    ]);
  });
});
