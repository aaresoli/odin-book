/**
 * Post search (SEC-06): index-usable predicates only, bounded work per request.
 *
 * - Content: full-text on the exact indexed expression `to_tsvector('simple', COALESCE(content,''))`
 *   (`Post_content_search_idx`) OR a substring `ILIKE` on `COALESCE(content,'')`
 *   (`Post_content_trgm_idx`, trigram GIN).
 * - Authors: `handler::text` / `username` `ILIKE` (trigram indexes on User), joined by id.
 * - Ranking uses the counter columns; pages are offset-based (relevance order has no keyset),
 *   capped at offset 500; each request runs with `statement_timeout = 2s`.
 */
import { Prisma } from "@prisma/client";
import { z } from "zod";
import prisma from "../../../db/prisma.js";
import { AppError } from "../../../lib/AppError.js";
import { decodeCursor, encodeCursor } from "../../../lib/pagination.js";
import { loadPostsByIds } from "../post.serializer.js";
import type { Page, PostPage } from "./feed.service.js";

export const MAX_SEARCH_OFFSET = 500;
const SEARCH_TIMEOUT_MS = 2000;

const offsetCursorSchema = z.object({ o: z.number().int().min(1).max(MAX_SEARCH_OFFSET) });

const escapeLike = (value: string) => value.replace(/[\\%_]/g, (char) => `\\${char}`);

/** Collapses whitespace and strips leading `@`/`#` (so "@alice" and "#tag" search naturally). */
export const normalizeSearchQuery = (query: string) =>
  query
    .trim()
    .replace(/\s+/g, " ")
    .replace(/^[@#]+/, "");

const isQueryCanceled = (error: unknown) =>
  error instanceof Prisma.PrismaClientKnownRequestError &&
  error.code === "P2010" &&
  /57014|statement timeout|canceling statement/i.test(JSON.stringify(error.meta ?? {}) + error.message);

export async function searchPosts(viewerId: string, rawQuery: string, page: Page): Promise<PostPage> {
  const query = normalizeSearchQuery(rawQuery);
  if (query.length < 2) return { posts: [], nextCursor: null };
  const offset = decodeCursor(page.cursor, offsetCursorSchema)?.o ?? 0;
  const like = `%${escapeLike(query)}%`;

  let rows: Array<{ id: string }>;
  try {
    rows = await prisma.$transaction(async (tx) => {
      await tx.$executeRawUnsafe(`SET LOCAL statement_timeout = ${SEARCH_TIMEOUT_MS}`);
      // Inline tsquery + `= ANY(ARRAY(…))` let the planner BitmapOr the content full-text,
      // content trigram and Post(authorId, …) indexes (verified with EXPLAIN on 50k posts).
      const tsquery = Prisma.sql`websearch_to_tsquery('simple', ${query})`;
      const document = Prisma.sql`to_tsvector('simple', COALESCE(p."content", ''))`;
      return tx.$queryRaw<Array<{ id: string }>>`
        SELECT p.id
        FROM "Post" p
        WHERE p."deletedAt" IS NULL
          AND p."parentId" IS NULL
          AND (
            ${document} @@ ${tsquery}
            OR COALESCE(p."content", '') ILIKE ${like}
            OR p."authorId" = ANY (ARRAY(
              SELECT u.id FROM "User" u
              WHERE u."handler"::text ILIKE ${like} OR u."username" ILIKE ${like}
              LIMIT 200
            ))
          )
          AND NOT EXISTS (
            SELECT 1 FROM "Block" b
            WHERE (b."blockerId" = ${viewerId} AND b."blockedUserId" = p."authorId")
               OR (b."blockerId" = p."authorId" AND b."blockedUserId" = ${viewerId})
          )
          AND NOT EXISTS (
            SELECT 1 FROM "Mute" m WHERE m."muterId" = ${viewerId} AND m."mutedUserId" = p."authorId"
          )
        ORDER BY
          (
            ts_rank_cd(${document}, ${tsquery})
            + CASE WHEN COALESCE(p."content", '') ILIKE ${like} THEN 0.3 ELSE 0 END
            + LEAST(p."likeCount" * 0.015 + p."repostCount" * 0.03 + p."replyCount" * 0.01 + p."bookmarkCount" * 0.015, 1.5)
            - GREATEST(0, EXTRACT(EPOCH FROM (NOW() - p."createdAt")) / 3600) * 0.002
          ) DESC,
          p."createdAt" DESC,
          p.id DESC
        LIMIT ${page.limit + 1}
        OFFSET ${offset}`;
    });
  } catch (error) {
    if (isQueryCanceled(error)) {
      throw AppError.badRequest("Search took too long; try a more specific query");
    }
    throw error;
  }

  const hasMore = rows.length > page.limit;
  const ids = rows.slice(0, page.limit).map((row) => row.id);
  const nextOffset = offset + page.limit;
  const nextCursor = hasMore && nextOffset <= MAX_SEARCH_OFFSET ? encodeCursor({ o: nextOffset }) : null;
  return { posts: await loadPostsByIds(viewerId, ids), nextCursor };
}
