import { describe, expect, it } from "vitest";
import { MAX_POST_LENGTH } from "@shared/limits";
import { createPostSchema } from "@shared/schemas/posts";
import { overLimitRange, postLength } from "../../features/posts/lib/postLength";

const full = "x".repeat(MAX_POST_LENGTH);
const family = "👨‍👩‍👧";

const highlighted = (text: string) => {
  const range = overLimitRange(text);
  return range && text.slice(range.start, range.end);
};

describe("post length", () => {
  it.each([
    ["at the limit", full],
    ["one over", `${full}y`],
    ["surrounding whitespace", `\n  ${full}  \n`],
    ["emoji at the limit", "😀".repeat(MAX_POST_LENGTH)],
    ["emoji over the limit", "😀".repeat(MAX_POST_LENGTH + 1)],
    ["a joined emoji across the limit", `${full.slice(3)}${family}`],
  ])("agrees with the API about what fits: %s", (_name, text) => {
    const accepted = createPostSchema.safeParse({ content: text }).success;
    expect(postLength(text) <= MAX_POST_LENGTH).toBe(accepted);
    expect(overLimitRange(text) === null).toBe(accepted);
  });

  it("marks exactly what is past the limit, without the whitespace around the text", () => {
    expect(highlighted(full)).toBeNull();
    expect(highlighted(`${full}yz`)).toBe("yz");
    expect(highlighted(`  \n${full}yz \n`)).toBe("yz");
    expect(highlighted("😀".repeat(MAX_POST_LENGTH + 2))).toBe("😀😀");
  });

  it("marks a joined emoji that crosses the limit whole", () => {
    expect(highlighted(`${full.slice(5)}${family}!`)).toBe("!");
    expect(highlighted(`${full.slice(3)}${family}!`)).toBe(`${family}!`);
  });
});
