/**
 * Read side of the users module: profiles, follow/mute/block lists, search and suggestions.
 * All lists hide users in a block relationship with the viewer (D8).
 */
import { rethrowSearchError, sql } from "../../db/sql.js";
import { Prisma } from "@prisma/client";
import type { UserListItem } from "../../../../shared/types.js";
import prisma from "../../db/prisma.js";
import { AppError } from "../../lib/AppError.js";
import { decodeDateIdCursor, encodeDateIdCursor, keysetSqlCondition, sliceWithCursor } from "../../lib/pagination.js";
import { isUniqueViolation } from "../../lib/prismaErrors.js";
import { assertUserExists, userVisibilityWhere } from "../../lib/relationships.js";
import { queryUsers, toUserListItems, userListItemSelect } from "../../lib/serializers/user.js";
import { limitSql, notBlockedSql } from "../../lib/sql.js";

export interface UserPage {
  users: UserListItem[];
  nextCursor: string | null;
}

const HANDLE_PATTERN = /^[A-Za-z0-9_]{1,30}$/;

/** A well-formed handle without `@`, or 404 (no DB access). */
export function normalizeHandle(rawHandle: string): string {
  const handler = rawHandle.trim().replace(/^@+/, "");
  if (!HANDLE_PATTERN.test(handler)) throw AppError.notFound("User not found");
  return handler;
}

/** Resolves a handle (leading "@" ignored, case-insensitive) to a user id; 404 when unknown. */
export async function resolveHandle(rawHandle: string): Promise<string> {
  const handler = normalizeHandle(rawHandle);
  const user = await prisma.user.findUnique({ where: { handler }, select: { id: true } });
  if (!user) throw AppError.notFound("User not found");
  return user.id;
}

type SortKeys = { sortAt: Date; sortId: string };
const BY_SORT_KEYS = Prisma.sql`src."sortAt" DESC, src."sortId" DESC`;

/** One-statement keyset page of users: `src` selects `"userId"`, `"sortAt"`, `"sortId"`, limit + 1 rows. */
async function userPage(viewerId: string, src: Prisma.Sql, limit: number): Promise<UserPage> {
  const rows = await queryUsers<SortKeys>(viewerId, src, BY_SORT_KEYS);
  const page = sliceWithCursor(rows, limit, (r) => encodeDateIdCursor({ date: r.sortAt, id: r.sortId }));
  return { users: page.items.map((r) => r.user), nextCursor: page.nextCursor };
}

/**
 * Followers (`side = "followers"`) or followed accounts (`"following"`) of the user with
 * `handle`, newest follow first (keyset on the follow's `(createdAt, userId)`). When the viewer
 * and the profile owner are in a block relationship the list is empty. The handle check (404)
 * and the page load concurrently.
 */
export async function listFollows(
  viewerId: string,
  handle: string,
  side: "followers" | "following",
  cursor: string | undefined,
  limit: number,
): Promise<UserPage> {
  const handler = normalizeHandle(handle);
  const after = decodeDateIdCursor(cursor);
  const owner = Prisma.sql`(SELECT o.id FROM "User" o WHERE o.handler = ${handler}::citext)`;
  const [ownCol, otherCol] =
    side === "followers"
      ? [Prisma.sql`f."followingId"`, Prisma.sql`f."followerId"`]
      : [Prisma.sql`f."followerId"`, Prisma.sql`f."followingId"`];
  const [, page] = await Promise.all([
    resolveHandle(handler),
    userPage(
      viewerId,
      Prisma.sql`
        SELECT ${otherCol} AS "userId", f."createdAt" AS "sortAt", ${otherCol} AS "sortId"
        FROM "Follows" f
        WHERE ${ownCol} = ${owner}
          AND ${notBlockedSql(viewerId, owner)}
          AND ${notBlockedSql(viewerId, otherCol)}
          AND ${keysetSqlCondition(Prisma.sql`f."createdAt"`, otherCol, after)}
        ORDER BY f."createdAt" DESC, ${otherCol} DESC
        LIMIT ${limitSql(limit + 1)}`,
      limit,
    ),
  ]);
  return page;
}

/** The viewer's muted accounts, most recently muted first. */
export async function listMuted(viewerId: string, cursor: string | undefined, limit: number): Promise<UserPage> {
  const after = decodeDateIdCursor(cursor);
  return userPage(
    viewerId,
    Prisma.sql`
      SELECT m."mutedUserId" AS "userId", m."createdAt" AS "sortAt", m."mutedUserId" AS "sortId"
      FROM "Mute" m
      WHERE m."muterId" = ${viewerId}
        AND ${keysetSqlCondition(Prisma.sql`m."createdAt"`, Prisma.sql`m."mutedUserId"`, after)}
      ORDER BY m."createdAt" DESC, m."mutedUserId" DESC
      LIMIT ${limitSql(limit + 1)}`,
    limit,
  );
}

/** The accounts the viewer blocks, most recently blocked first. */
export async function listBlocked(viewerId: string, cursor: string | undefined, limit: number): Promise<UserPage> {
  const after = decodeDateIdCursor(cursor);
  return userPage(
    viewerId,
    Prisma.sql`
      SELECT b."blockedUserId" AS "userId", b."createdAt" AS "sortAt", b."blockedUserId" AS "sortId"
      FROM "Block" b
      WHERE b."blockerId" = ${viewerId}
        AND ${keysetSqlCondition(Prisma.sql`b."createdAt"`, Prisma.sql`b."blockedUserId"`, after)}
      ORDER BY b."createdAt" DESC, b."blockedUserId" DESC
      LIMIT ${limitSql(limit + 1)}`,
    limit,
  );
}

const escapeLike = (value: string) => value.replace(/[\\%_]/g, (c) => `\\${c}`);

/**
 * Extra candidates per index branch beyond `limit`: room for the viewer and blocked users, who
 * are filtered out after the branches' limits.
 */
const SEARCH_CANDIDATE_SLACK = 30;

/**
 * User search by handle or display name. Candidates are, per column, the users most similar to
 * the query (pg_trgm `%`), those containing it (`ILIKE '%q%'`) and those starting with it, each
 * branch read from a GiST trigram index in similarity order (`<->`, `User_*_trgm_gist_idx`) and
 * cut at `limit` + slack, so a common query never scores every match. They are ranked by exact
 * handle match, prefix match, similarity, then follower count: the prefix branches guarantee
 * the best prefix matches are candidates even when many closer non-prefix matches exist, and
 * when there are `limit` + slack of them the other branches (whose fuzzy `%` scans cost ~1 ms
 * each) are skipped, as nothing they find could rank in the top `limit`.
 * Excludes the viewer and anyone in a block relationship with them.
 * `< 2` chars → no users. One statement (ranking + hydration) on the `search` pool, like post search.
 */
export async function searchUsers(viewerId: string, rawQuery: string, limit: number): Promise<UserListItem[]> {
  const query = rawQuery.trim().replace(/\s+/g, " ").replace(/^@+/, "");
  if (query.length < 2) return [];

  const contains = `%${escapeLike(query)}%`;
  const prefix = `${escapeLike(query)}%`;
  const candidates = limitSql(limit + SEARCH_CANDIDATE_SLACK);

  const rows = await queryUsers(
    viewerId,
    Prisma.sql`
      -- Prefix matches rank above every other match: with enough of them, the other branches
      -- can't reach the top LIMIT rows and are skipped (one-time filters on the count).
      WITH prefixed AS MATERIALIZED (
        (SELECT u."id", u."handler"::text AS handle, u."username", u."createdAt", u."followerCount" FROM "User" u
         WHERE u."handler"::text ILIKE ${prefix}
         ORDER BY u."handler"::text <-> ${query} LIMIT ${candidates})
        UNION
        (SELECT u."id", u."handler"::text AS handle, u."username", u."createdAt", u."followerCount" FROM "User" u
         WHERE u."username" ILIKE ${prefix}
         ORDER BY u."username" <-> ${query} LIMIT ${candidates})
      ),
      matches AS (
        SELECT * FROM prefixed
        UNION
        (SELECT u."id", u."handler"::text AS handle, u."username", u."createdAt", u."followerCount" FROM "User" u
         WHERE u."handler"::text % ${query} AND (SELECT count(*) FROM prefixed) < ${candidates}
         ORDER BY u."handler"::text <-> ${query} LIMIT ${candidates})
        UNION
        (SELECT u."id", u."handler"::text AS handle, u."username", u."createdAt", u."followerCount" FROM "User" u
         WHERE u."username" % ${query} AND (SELECT count(*) FROM prefixed) < ${candidates}
         ORDER BY u."username" <-> ${query} LIMIT ${candidates})
        UNION
        (SELECT u."id", u."handler"::text AS handle, u."username", u."createdAt", u."followerCount" FROM "User" u
         WHERE u."handler"::text ILIKE ${contains} AND (SELECT count(*) FROM prefixed) < ${candidates}
         ORDER BY u."handler"::text <-> ${query} LIMIT ${candidates})
        UNION
        (SELECT u."id", u."handler"::text AS handle, u."username", u."createdAt", u."followerCount" FROM "User" u
         WHERE u."username" ILIKE ${contains} AND (SELECT count(*) FROM prefixed) < ${candidates}
         ORDER BY u."username" <-> ${query} LIMIT ${candidates})
      ),
      candidates AS (
        SELECT m.* FROM matches m
        WHERE m."id" <> ${viewerId}
          AND ${notBlockedSql(viewerId, Prisma.sql`m."id"`)}
      )
      SELECT c."id" AS "userId",
             row_number() OVER (ORDER BY
               (lower(c.handle) = lower(${query})) DESC,
               (c.handle ILIKE ${prefix} OR c."username" ILIKE ${prefix}) DESC,
               GREATEST(similarity(c.handle, ${query}), similarity(c."username", ${query})) DESC,
               c."followerCount" DESC,
               c."createdAt" DESC,
               c."id" DESC) AS rank
      FROM candidates c
      ORDER BY rank
      LIMIT ${limitSql(limit)}`,
    Prisma.sql`src.rank`,
    // Similarity/ILIKE selectivity depends on the query string: plan for the actual one.
    { pool: "search", prepare: false },
  ).catch(rethrowSearchError);
  return rows.map((row) => row.user);
}

/** How many ranked suggestions are cached per viewer (exclusions are re-applied per request). */
const SUGGESTION_POOL = 50;
const SUGGESTION_TTL_MS = 5 * 60_000;
const MAX_CACHED_VIEWERS = 10_000;
const suggestionCache = new Map<string, { ids: string[]; expiresAt: number }>();

/** Test helper / invalidation hook. */
export const clearSuggestionCache = (): void => suggestionCache.clear();

/**
 * Ranked "who to follow" candidates: mutual connections (followed by people the viewer
 * follows), then follower count (`User_followerCount_createdAt_id_idx`), then newest.
 */
async function rankSuggestions(viewerId: string): Promise<string[]> {
  const rows = await sql<{ id: string }>(Prisma.sql`
    WITH mutuals AS (
      SELECT f."followingId" AS id, count(*) AS n
      FROM "Follows" mine
      JOIN "Follows" f ON f."followerId" = mine."followingId"
      WHERE mine."followerId" = ${viewerId}
      GROUP BY f."followingId"
    ),
    candidates AS (
      SELECT u.id, COALESCE(m.n, 0) AS mutual, u."followerCount", u."createdAt"
      FROM mutuals m JOIN "User" u ON u.id = m.id
      UNION
      (SELECT u.id, 0, u."followerCount", u."createdAt" FROM "User" u
       ORDER BY u."followerCount" DESC, u."createdAt" DESC, u.id DESC
       LIMIT ${limitSql(SUGGESTION_POOL * 4)})
    )
    SELECT c.id
    FROM (SELECT id, max(mutual) AS mutual, max("followerCount") AS "followerCount", max("createdAt") AS "createdAt"
          FROM candidates GROUP BY id) c
    WHERE c.id <> ${viewerId}
      AND NOT EXISTS (SELECT 1 FROM "Follows" f WHERE f."followerId" = ${viewerId} AND f."followingId" = c.id)
      AND NOT EXISTS (SELECT 1 FROM "Mute" mu WHERE mu."muterId" = ${viewerId} AND mu."mutedUserId" = c.id)
      AND ${notBlockedSql(viewerId, Prisma.sql`c.id`)}
    ORDER BY c.mutual DESC, c."followerCount" DESC, c."createdAt" DESC, c.id DESC
    LIMIT ${limitSql(SUGGESTION_POOL)}`);
  return rows.map((row) => row.id);
}

/**
 * Who to follow: excludes the viewer, accounts they follow, mute, or are in a block
 * relationship with. Ranked by mutual connections, then follower count, then newest.
 *
 * The ranking (an aggregate over the viewer's 2-hop follow graph) is cached per viewer for a few
 * minutes; exclusions are re-checked on every request, so a just-followed account disappears
 * immediately. One cheap statement on a cache hit.
 */
export async function suggestedUsers(viewerId: string, limit: number): Promise<UserListItem[]> {
  const now = Date.now();
  let cached = suggestionCache.get(viewerId);
  const fresh = cached && cached.expiresAt > now;
  if (!fresh) {
    cached = { ids: await rankSuggestions(viewerId), expiresAt: now + SUGGESTION_TTL_MS };
    if (suggestionCache.size >= MAX_CACHED_VIEWERS)
      suggestionCache.delete(suggestionCache.keys().next().value as string);
    suggestionCache.delete(viewerId);
    suggestionCache.set(viewerId, cached);
  }
  const ids = (cached as { ids: string[] }).ids;
  const rows = await queryUsers(
    viewerId,
    Prisma.sql`
      SELECT t.id AS "userId", t.ord
      FROM unnest(${ids}::text[]) WITH ORDINALITY AS t(id, ord)
      WHERE NOT EXISTS (SELECT 1 FROM "Follows" f WHERE f."followerId" = ${viewerId} AND f."followingId" = t.id)
        AND NOT EXISTS (SELECT 1 FROM "Mute" mu WHERE mu."muterId" = ${viewerId} AND mu."mutedUserId" = t.id)
        AND ${notBlockedSql(viewerId, Prisma.sql`t.id`)}
      ORDER BY t.ord
      LIMIT ${limitSql(limit)}`,
    Prisma.sql`src.ord`,
  );
  // Most of the cached pool got followed/muted since: rank again.
  if (fresh && rows.length < Math.min(limit, ids.length)) {
    suggestionCache.delete(viewerId);
    return suggestedUsers(viewerId, limit);
  }
  return rows.map((row) => row.user);
}

/** Legacy `GET /api/user` (one release): newest visible accounts, bare array. */
export async function latestUsers(viewerId: string, limit = 10): Promise<UserListItem[]> {
  const rows = await prisma.user.findMany({
    where: { id: { not: viewerId }, ...userVisibilityWhere(viewerId) },
    select: userListItemSelect,
    orderBy: [{ createdAt: "desc" }, { id: "desc" }],
    take: limit,
  });
  return toUserListItems(viewerId, rows);
}

export const DEFAULT_USER_REPORT_REASON = "User report";

/** One report per (reporter, user); repeats are no-ops (SEC-15). */
export async function reportUser(reporterId: string, targetUserId: string, reason?: string): Promise<void> {
  if (reporterId === targetUserId) throw AppError.badRequest("You cannot report yourself");
  await assertUserExists(targetUserId);
  try {
    await prisma.report.upsert({
      where: { reporterId_targetUserId: { reporterId, targetUserId } },
      create: { reporterId, targetUserId, reason: reason ?? DEFAULT_USER_REPORT_REASON },
      update: {},
    });
  } catch (error) {
    // A concurrent identical report won the insert race: the report exists, which is the goal.
    if (!isUniqueViolation(error)) throw error;
  }
}
