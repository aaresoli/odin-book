import { z } from "zod";

/** Limits and text helpers live in `../limits.ts` (dependency-free); re-exported for the API. */
export * from "../limits.js";
import {
  CONTROL_OR_FORMAT_CHARS,
  CONTROL_OR_FORMAT_CHARS_EXCEPT_NEWLINES,
  DEFAULT_PAGE_LIMIT,
  MAX_CURSOR_LENGTH,
  MAX_HASHTAG_LENGTH,
  MAX_PAGE_LIMIT,
  MAX_REPORT_REASON_LENGTH,
  MAX_SEARCH_QUERY_LENGTH,
  MIN_PAGE_LIMIT,
  MIN_REPORT_REASON_LENGTH,
  MIN_SEARCH_QUERY_LENGTH,
  UNSTORABLE_CHARS,
} from "../limits.js";

/** Any text Postgres can store. The base of every free-text field that has no stricter character rule. */
export const storableTextSchema = (label = "Text") =>
  z.string().refine((value) => !UNSTORABLE_CHARS.test(value), { error: `${label} contains invalid characters` });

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

export const searchQueryTextSchema = storableTextSchema("Search")
  .trim()
  .min(MIN_SEARCH_QUERY_LENGTH, {
    error: `Search must be at least ${MIN_SEARCH_QUERY_LENGTH} characters`,
  })
  .max(MAX_SEARCH_QUERY_LENGTH, {
    error: `Search must be ${MAX_SEARCH_QUERY_LENGTH} characters or fewer`,
  });

export const reportReasonSchema = storableTextSchema("Reason")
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

export type PaginationQuery = z.infer<typeof paginationQuerySchema>;
export type ReportInput = z.infer<typeof reportSchema>;
