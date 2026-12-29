/**
 * Limits and text helpers shared by both apps, with no dependencies: the SPA imports these
 * directly so the validation library (zod, `schemas/`) stays off its critical path.
 */
export const MAX_POST_LENGTH = 300;
export const MAX_POST_MEDIA = 4;
export const MAX_ALT_LENGTH = 1000;
export const MAX_USERNAME_LENGTH = 30;
export const MAX_ABOUT_LENGTH = 160;
export const MAX_MESSAGE_LENGTH = 1000;
export const MIN_REPORT_REASON_LENGTH = 2;
export const MAX_REPORT_REASON_LENGTH = 280;
export const MIN_SEARCH_QUERY_LENGTH = 2;
export const MAX_SEARCH_QUERY_LENGTH = 100;
export const MAX_HASHTAG_LENGTH = 50;

export const MAX_CURSOR_LENGTH = 200;
export const MIN_PAGE_LIMIT = 1;
export const MAX_PAGE_LIMIT = 50;
export const DEFAULT_PAGE_LIMIT = 20;

/** What Postgres `text` can't hold: NUL, and lone surrogates (Cs), which have no UTF-8 encoding. */
export const UNSTORABLE_CHARS = /[\0\p{Cs}]/u;

/** Unicode control (Cc) and format (Cf: RTL overrides, zero-width…) characters, and lone surrogates (Cs). */
export const CONTROL_OR_FORMAT_CHARS = /[\p{Cc}\p{Cf}\p{Cs}]/u;
/** Same, but allowing line breaks and tabs (multi-line text such as a bio). */
export const CONTROL_OR_FORMAT_CHARS_EXCEPT_NEWLINES = /[^\P{Cc}\n\r\t]|[\p{Cf}\p{Cs}]/u;

export const hasControlOrFormatChars = (value: string): boolean => CONTROL_OR_FORMAT_CHARS.test(value);

/**
 * Hashtags: "#" at the start or after a character that is not
 * [A-Za-z0-9_&/], followed by 1–50 of [A-Za-z0-9_] with at least one letter.
 * Mirrors the SQL function odin_extract_hashtags() that fills "PostHashtag".
 */
export const HASHTAG_PATTERN = /(^|[^A-Za-z0-9_&/])#([A-Za-z0-9_]+)/g;

/** Unique lowercase tags (without "#") in order of first appearance. */
export const extractHashtags = (content: string | null | undefined): string[] => {
  if (!content) return [];
  const tags = new Set<string>();
  for (const match of content.matchAll(HASHTAG_PATTERN)) {
    const tag = match[2];
    if (tag.length <= MAX_HASHTAG_LENGTH && /[A-Za-z]/.test(tag)) {
      tags.add(tag.toLowerCase());
    }
  }
  return [...tags];
};

/**
 * Mentions: "@handle" (2–15 of [A-Za-z0-9_]) at the start or after a
 * character that is not [A-Za-z0-9_] (so emails do not count).
 */
export const MENTION_PATTERN = /(^|[^A-Za-z0-9_])@([A-Za-z0-9_]{2,15})(?![A-Za-z0-9_])/g;

/** Unique lowercase handles (without "@") in order of first appearance. */
export const extractMentions = (content: string | null | undefined): string[] => {
  if (!content) return [];
  const handles = new Set<string>();
  for (const match of content.matchAll(MENTION_PATTERN)) {
    handles.add(match[2].toLowerCase());
  }
  return [...handles];
};
