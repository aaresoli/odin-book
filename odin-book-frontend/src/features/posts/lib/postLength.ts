import { MAX_POST_LENGTH } from "@shared/limits";

/** Index just after the first `count` code points of `text`. */
const codePointsEnd = (text: string, count: number): number => {
  let index = 0;
  for (let i = 0; i < count && index < text.length; i++) index += (text.codePointAt(index) ?? 0) > 0xffff ? 2 : 1;
  return index;
};

/**
 * A post's length as the API counts it (zod's `trim().max()` in `shared/schemas/posts.ts`):
 * Unicode code points after trimming. `😀` is 1 (its `.length` is 2); joined emoji are several.
 */
export const postLength = (text: string): number => {
  let length = 0;
  for (const _ of text.trim()) length += 1;
  return length;
};

/** Start of the character (as people see it: a whole joined emoji, an accented letter) at `index`. */
const characterStart = (text: string, index: number): number =>
  // Older Firefox has no Segmenter: a joined emoji across the limit is then marked from its middle.
  typeof Intl.Segmenter === "function" ? (new Intl.Segmenter().segment(text).containing(index)?.index ?? index) : index;

/**
 * The part of `text` past the limit, or `null` when it fits. Surrounding whitespace isn't
 * counted, so it is never part of it; a character that crosses the limit is included whole.
 */
export const overLimitRange = (text: string, max = MAX_POST_LENGTH): { start: number; end: number } | null => {
  if (postLength(text) <= max) return null;
  const leading = text.length - text.trimStart().length;
  const start = leading + codePointsEnd(text.slice(leading), max);
  return { start: characterStart(text, start), end: text.trimEnd().length };
};
