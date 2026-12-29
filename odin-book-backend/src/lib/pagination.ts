/**
 * Opaque keyset pagination (D7).
 *
 * Cursors are base64url-encoded JSON. Clients treat them as opaque strings;
 * anything that does not decode to the expected shape is a 400 `bad_request`.
 *
 * Typical list endpoint (newest first, ties broken by id):
 *
 *   const { cursor, limit } = getValidated(res, "query", paginationQuerySchema);
 *   const after = decodeDateIdCursor(cursor);
 *   const rows = await prisma.post.findMany({
 *     where: { AND: [visibility, createdAtIdKeysetWhere(after)] },
 *     orderBy: CREATED_AT_ID_DESC,
 *     take: limit + 1,
 *   });
 *   const page = sliceWithCursor(rows, limit, (p) => encodeDateIdCursor({ date: p.createdAt, id: p.id }));
 *   res.json({ posts: page.items, nextCursor: page.nextCursor });
 */
import { Prisma } from "@prisma/client";
import { z } from "zod";
import {
  MAX_CURSOR_LENGTH,
  makePaginationQuerySchema,
  paginationQuerySchema,
  storableTextSchema,
} from "../../../shared/schemas/common.js";
import { AppError } from "./AppError.js";

export { makePaginationQuerySchema, paginationQuerySchema };
export type { PaginationQuery } from "../../../shared/schemas/common.js";

const invalidCursor = () => AppError.badRequest("Invalid cursor");

/** Encodes any JSON-serializable value as an opaque cursor string. */
export const encodeCursor = (value: unknown): string =>
  Buffer.from(JSON.stringify(value), "utf8").toString("base64url");

/**
 * Decodes a cursor produced by {@link encodeCursor} and validates it with
 * `schema`. `undefined`/empty → `undefined` (first page). Malformed, oversized
 * or wrongly shaped cursors throw 400 `bad_request`.
 */
export function decodeCursor<S extends z.ZodType>(
  cursor: string | undefined | null,
  schema: S,
): z.output<S> | undefined {
  if (cursor === undefined || cursor === null || cursor === "") return undefined;
  if (cursor.length > MAX_CURSOR_LENGTH || !/^[A-Za-z0-9_-]+$/.test(cursor)) {
    throw invalidCursor();
  }
  let raw: unknown;
  try {
    raw = JSON.parse(Buffer.from(cursor, "base64url").toString("utf8"));
  } catch {
    throw invalidCursor();
  }
  const parsed = schema.safeParse(raw);
  if (!parsed.success) throw invalidCursor();
  return parsed.data;
}

/** A position in a list ordered by (date DESC, id DESC). */
export interface DateIdKey {
  date: Date;
  id: string;
}

const dateIdCursorSchema = z
  .object({
    // Year 0000 is valid ISO 8601, but Postgres has no year zero.
    t: z.iso.datetime().refine((value) => !value.startsWith("0000")),
    id: storableTextSchema("Cursor").min(1).max(100),
  })
  .transform(({ t, id }): DateIdKey => ({ date: new Date(t), id }));

export const encodeDateIdCursor = (key: DateIdKey): string => encodeCursor({ t: key.date.toISOString(), id: key.id });

export const decodeDateIdCursor = (cursor: string | undefined | null): DateIdKey | undefined =>
  decodeCursor(cursor, dateIdCursorSchema);

/**
 * Prisma `where` for "strictly after `key`" in a (dateField DESC, idField DESC)
 * ordering, for any (Date, string) pair, e.g. ("createdAt", "postId") on
 * Bookmark or ("createdAt", "userId") on Like. Returns `{}` for the first page.
 */
export function keysetWhere<D extends string, I extends string>(
  key: DateIdKey | undefined,
  dateField: D,
  idField: I,
): { OR?: Array<Record<D, { lt: Date }> | (Record<D, Date> & Record<I, { lt: string }>)> } {
  if (!key) return {};
  return {
    OR: [
      { [dateField]: { lt: key.date } } as Record<D, { lt: Date }>,
      { [dateField]: key.date, [idField]: { lt: key.id } } as Record<D, Date> & Record<I, { lt: string }>,
    ],
  };
}

/** {@link keysetWhere} for the common (createdAt, id) pair. */
export const createdAtIdKeysetWhere = (key: DateIdKey | undefined) => keysetWhere(key, "createdAt", "id");

/** Matching `orderBy` for {@link createdAtIdKeysetWhere}. */
export const CREATED_AT_ID_DESC = [{ createdAt: "desc" }, { id: "desc" }] satisfies Array<
  Record<string, Prisma.SortOrder>
>;

/**
 * Raw-SQL keyset condition `(dateCol, idCol) < (key.date, key.id)` (row-value
 * comparison, served by a (date DESC, id DESC) index). Column expressions are
 * trusted SQL, e.g. `Prisma.sql\`p."createdAt"\``. First page → `TRUE`.
 */
export const keysetSqlCondition = (
  dateColumn: Prisma.Sql,
  idColumn: Prisma.Sql,
  key: DateIdKey | undefined,
): Prisma.Sql =>
  // Prisma stores DateTime as UTC in `timestamp(3)` columns; casting the ISO
  // string to timestamp keeps the comparison independent of the session TZ.
  key
    ? Prisma.sql`(${dateColumn}, ${idColumn}) < (${key.date.toISOString()}::timestamp(3), ${key.id})`
    : Prisma.sql`TRUE`;

/**
 * Given rows fetched with `take: limit + 1`, returns the first `limit` rows and
 * a cursor for the last returned row when more rows exist (else `null`).
 */
export function sliceWithCursor<T>(
  items: T[],
  limit: number,
  toCursor: (item: T) => string,
): { items: T[]; nextCursor: string | null } {
  if (items.length <= limit) return { items, nextCursor: null };
  const page = items.slice(0, limit);
  return { items: page, nextCursor: toCursor(page[page.length - 1]) };
}
