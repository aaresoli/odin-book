/**
 * Post search (SEC-06): index-usable predicates only, bounded work per request.
 *
 * - Content: full-text on the stored generated `searchVector` column (`Post_searchVector_idx`) OR a substring `ILIKE` on `COALESCE(content,'')`
 *   (`Post_content_trgm_idx`, trigram GIN).
 * - Authors: `handler::text` / `username` `ILIKE` (trigram indexes on User), joined by id.
 * - Bounded ranking: only the newest {@link SEARCH_CANDIDATES} matches are ranked (relevance +
 *   engagement + recency), so the cost no longer grows with how common the term is (ranking
 *   every match of a common word cost ~6 µs per matching row). Recency decay already makes old
 *   matches rank low.
 * - Term relevance is `ts_rank` (frequency): cover density (`ts_rank_cd`) cost ~8 µs per
 *   candidate, as much as finding the candidates, for no visible difference on short posts.
 * - Pages are offset-based (relevance order has no keyset), capped at offset 500.
 * - Runs on the `search` pool: a small bulkhead whose connections carry
 *   `statement_timeout = 2s`, in one statement (ranking + hydration).
 */
import { Prisma } from "@prisma/client";
import { z } from "zod";
import { isStatementTimeout } from "../../../db/sql.js";
import { AppError } from "../../../lib/AppError.js";
import { decodeCursor, encodeCursor } from "../../../lib/pagination.js";
import { limitSql, visibleAuthorSql } from "../../../lib/sql.js";
import { queryPosts } from "../post.serializer.js";
import type { Page, PostPage } from "./feed.service.js";

export const MAX_SEARCH_OFFSET = 500;
/** Newest matches considered for ranking; covers every reachable page (offset ≤ 500 + limit). */
export const SEARCH_CANDIDATES = 600;

const offsetCursorSchema = z.object({ o: z.number().int().min(1).max(MAX_SEARCH_OFFSET) });

const escapeLike = (value: string) => value.replace(/[\\%_]/g, (char) => `\\${char}`);

/** Collapses whitespace and strips leading `@`/`#` (so "@alice" and "#tag" search naturally). */
export const normalizeSearchQuery = (query: string) =>
  query
    .trim()
    .replace(/\s+/g, " ")
    .replace(/^[@#]+/, "");

export async function searchPosts(viewerId: string, rawQuery: string, page: Page): Promise<PostPage> {
  const query = normalizeSearchQuery(rawQuery);
  if (query.length < 2) return { posts: [], nextCursor: null };
  const offset = decodeCursor(page.cursor, offsetCursorSchema)?.o ?? 0;
  const like = `%${escapeLike(query)}%`;
  const tsquery = Prisma.sql`websearch_to_tsquery('simple', ${query})`;

  let rows: Array<{ post: PostPage["posts"][number] }>;
  try {
    rows = await queryPosts(
      viewerId,
      Prisma.sql`
        WITH candidates AS MATERIALIZED (
          -- Inline tsquery + \`= ANY(ARRAY(…))\` let the planner BitmapOr the content full-text,
          -- content trigram and Post(authorId, …) indexes.
          SELECT p.id, p."content", p."searchVector", p."createdAt", p."likeCount", p."repostCount", p."replyCount", p."bookmarkCount"
          FROM "Post" p
          WHERE p."deletedAt" IS NULL
            AND p."parentId" IS NULL
            AND (
              p."searchVector" @@ ${tsquery}
              OR COALESCE(p."content", '') ILIKE ${like}
              OR p."authorId" = ANY (ARRAY(
                SELECT u.id FROM "User" u
                WHERE u."handler"::text ILIKE ${like} OR u."username" ILIKE ${like}
                LIMIT 200
              ))
            )
            AND ${visibleAuthorSql(viewerId, Prisma.sql`p."authorId"`)}
          ORDER BY p."createdAt" DESC, p.id DESC
          LIMIT ${limitSql(SEARCH_CANDIDATES)}
        )
        SELECT c.id AS "postId",
               row_number() OVER (ORDER BY
                 (
                   ts_rank(c."searchVector", ${tsquery})
                   + CASE WHEN COALESCE(c."content", '') ILIKE ${like} THEN 0.3 ELSE 0 END
                   + LEAST(c."likeCount" * 0.015 + c."repostCount" * 0.03 + c."replyCount" * 0.01 + c."bookmarkCount" * 0.015, 1.5)
                   - GREATEST(0, EXTRACT(EPOCH FROM (NOW() - c."createdAt")) / 3600) * 0.002
                 ) DESC,
                 c."createdAt" DESC,
                 c.id DESC) AS rank
        FROM candidates c
        ORDER BY rank
        LIMIT ${limitSql(page.limit + 1)}
        OFFSET ${limitSql(offset)}`,
      Prisma.sql`src.rank`,
      // Match counts vary by orders of magnitude between terms: plan for the actual query.
      { pool: "search", prepare: false },
    );
  } catch (error) {
    if (isStatementTimeout(error)) {
      throw AppError.badRequest("Search took too long; try a more specific query");
    }
    throw error;
  }

  const hasMore = rows.length > page.limit;
  const nextOffset = offset + page.limit;
  const nextCursor = hasMore && nextOffset <= MAX_SEARCH_OFFSET ? encodeCursor({ o: nextOffset }) : null;
  return { posts: rows.slice(0, page.limit).map((row) => row.post), nextCursor };
}
