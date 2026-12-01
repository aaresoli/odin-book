import { z } from "zod";

/**
 * Shared limits and building blocks used by both apps (API contract v2).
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

/** Unicode control (Cc) and format (Cf: RTL overrides, zero-width…) characters. */
const CONTROL_OR_FORMAT_CHARS = /[\p{Cc}\p{Cf}]/u;
/** Same, but allowing line breaks and tabs (multi-line text such as a bio). */
const CONTROL_OR_FORMAT_CHARS_EXCEPT_NEWLINES = /[^\P{Cc}\n\r\t]|\p{Cf}/u;

export const hasControlOrFormatChars = (value: string): boolean =>
  CONTROL_OR_FORMAT_CHARS.test(value);

/** Trimmed single-line display text with no control/format characters. */
export const displayTextSchema = (max: number, label = "Text") =>
  z
    .string()
    .trim()
    .min(1, { error: `${label} is required` })
    .max(max, { error: `${label} must be ${max} characters or fewer` })
    .refine((value) => !CONTROL_OR_FORMAT_CHARS.test(value), {
      error: `${label} contains invalid characters`,
    });

/** Trimmed multi-line text (newlines allowed), possibly empty. */
export const multilineTextSchema = (max: number, label = "Text") =>
  z
    .string()
    .trim()
    .max(max, { error: `${label} must be ${max} characters or fewer` })
    .refine((value) => !CONTROL_OR_FORMAT_CHARS_EXCEPT_NEWLINES.test(value), {
      error: `${label} contains invalid characters`,
    });

export const uuidSchema = z.uuid({ error: "Invalid id" });

/** Opaque keyset cursor (D7). Clients pass back exactly what they received. */
export const cursorSchema = z.string().min(1).max(MAX_CURSOR_LENGTH);

/** `limit` query param: integer 1–50 with an endpoint-specific default. */
export const limitSchema = (defaultLimit = DEFAULT_PAGE_LIMIT, max = MAX_PAGE_LIMIT) =>
  z.coerce.number().int().min(MIN_PAGE_LIMIT).max(max).default(defaultLimit);

/** `?cursor&limit` for any paginated endpoint. */
export const makePaginationQuerySchema = (defaultLimit = DEFAULT_PAGE_LIMIT) =>
  z.object({
    cursor: cursorSchema.optional(),
    limit: limitSchema(defaultLimit),
  });

export const paginationQuerySchema = makePaginationQuerySchema();

export const searchQueryTextSchema = z
  .string()
  .trim()
  .min(MIN_SEARCH_QUERY_LENGTH, {
    error: `Search must be at least ${MIN_SEARCH_QUERY_LENGTH} characters`,
  })
  .max(MAX_SEARCH_QUERY_LENGTH, {
    error: `Search must be ${MAX_SEARCH_QUERY_LENGTH} characters or fewer`,
  });

export const reportReasonSchema = z
  .string()
  .trim()
  .min(MIN_REPORT_REASON_LENGTH)
  .max(MAX_REPORT_REASON_LENGTH);

export const reportSchema = z.object({ reason: reportReasonSchema.optional() });

export const userIdParamsSchema = z.object({ userId: uuidSchema });
export const postIdParamsSchema = z.object({ postId: uuidSchema });
export const handlerParamsSchema = z.object({
  handler: z
    .string()
    .trim()
    .transform((value) => value.replace(/^@+/, ""))
    .pipe(z.string().regex(/^[A-Za-z0-9_]{1,30}$/, { error: "Invalid handle" })),
});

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

/** `/tag/:tag` param: optional leading "#", normalized to lowercase. */
export const hashtagSchema = z
  .string()
  .trim()
  .transform((value) => value.replace(/^#/, "").toLowerCase())
  .pipe(
    z
      .string()
      .regex(/^[a-z0-9_]*[a-z][a-z0-9_]*$/, { error: "Invalid hashtag" })
      .max(MAX_HASHTAG_LENGTH),
  );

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

export type PaginationQuery = z.infer<typeof paginationQuerySchema>;
export type ReportInput = z.infer<typeof reportSchema>;
