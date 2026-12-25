/**
 * Shared raw-SQL fragments for the one-statement read paths (posts, users, notifications,
 * messages). Aliases passed as strings are trusted identifiers from our own code, never input.
 */
import { Prisma } from "@prisma/client";

/** `timestamp(3)` (UTC) → the exact `Date#toISOString()` format, or NULL. */
/**
 * A `LIMIT`/`OFFSET` count inlined as a literal instead of a bind parameter, so a cached generic
 * plan still knows how many rows the query wants (with `LIMIT $n` the planner assumes a large
 * fraction of the table and abandons index-ordered scans). Only non-negative safe integers.
 */
export const limitSql = (count: number): Prisma.Sql => {
  if (!Number.isSafeInteger(count) || count < 0) throw new Error(`Invalid LIMIT/OFFSET: ${count}`);
  return Prisma.raw(String(count));
};

export const isoSql = (column: Prisma.Sql): Prisma.Sql =>
  Prisma.sql`to_char(${column}, 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"')`;

/** JSON for a `PublicUserSummary` from a "User" alias. */
export const userSummaryJsonSql = (alias: string): Prisma.Sql => {
  const a = Prisma.raw(alias);
  return Prisma.sql`json_build_object('id', ${a}.id, 'username', ${a}.username, 'handler', ${a}.handler, 'avatar', ${a}.avatar)`;
};

/** SQL: no block in either direction between the viewer and the user in `userColumn`. */
export const notBlockedSql = (viewerId: string, userColumn: Prisma.Sql): Prisma.Sql => Prisma.sql`NOT EXISTS (
  SELECT 1 FROM "Block" b
  WHERE (b."blockerId" = ${viewerId} AND b."blockedUserId" = ${userColumn})
     OR (b."blockerId" = ${userColumn} AND b."blockedUserId" = ${viewerId}))`;

/** SQL: the viewer has not muted the user in `userColumn`. */
export const notMutedSql = (viewerId: string, userColumn: Prisma.Sql): Prisma.Sql =>
  Prisma.sql`NOT EXISTS (SELECT 1 FROM "Mute" m WHERE m."muterId" = ${viewerId} AND m."mutedUserId" = ${userColumn})`;

/** SQL: content by `userColumn` is visible to the viewer (no block either way; not muted). */
export const visibleAuthorSql = (viewerId: string, userColumn: Prisma.Sql, includeMute = true): Prisma.Sql =>
  includeMute
    ? Prisma.sql`${notBlockedSql(viewerId, userColumn)} AND ${notMutedSql(viewerId, userColumn)}`
    : notBlockedSql(viewerId, userColumn);

/** SQL: a live post visible to the viewer (Post alias `p`). */
export const visiblePostSql = (viewerId: string, p = "p"): Prisma.Sql =>
  Prisma.sql`${Prisma.raw(p)}."deletedAt" IS NULL AND ${visibleAuthorSql(viewerId, Prisma.raw(`${p}."authorId"`))}`;
