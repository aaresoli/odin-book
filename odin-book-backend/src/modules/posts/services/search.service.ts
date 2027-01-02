/**
 * Post search (SEC-06, ADR-002, ADR-018): index-usable predicates only, bounded work per request.
 *
 * Lexical branch (always available; sole path when `SEMANTIC_SEARCH_ENABLED=false`):
 * - Content: full-text on the stored generated `searchVector` column (`Post_searchVector_idx`) OR a
 *   substring `ILIKE` on `COALESCE(content,'')` (`Post_content_trgm_idx`, trigram GIN).
 * - Authors: `handler::text` / `username` `ILIKE` (trigram indexes on User), joined by id.
 * - Bounded ranking: only the newest {@link SEARCH_CANDIDATES} matches are ranked (relevance +
 *   engagement + recency), so the cost does not grow with how common the term is.
 * - Term relevance is `ts_rank` (frequency).
 *
 * Hybrid semantic branch (opt-in via `SEMANTIC_SEARCH_ENABLED=true`):
 * - Embeds the query on a CPU worker thread with a strict timeout and bounded LRU cache.
 * - Runs an HNSW cosine similarity scan over `odin_semantic.post_embedding` filtered to the
 *   current model, live top-level posts, visible authors, and minimum similarity.
 * - Merges the lexical and semantic ranks in one SQL statement via Reciprocal Rank Fusion (RRF).
 * - On embedding timeout/error or missing pgvector schema, falls back transparently to lexical.
 *
 * Both paths share the `search` pool (`statement_timeout = 2s`, `prepare: false`), the visibility
 * rules (soft delete, bidirectional blocks, mutes), and the offset cursor contract (capped at 500).
 */
import { Prisma } from "@prisma/client";
import { z } from "zod";
import { getEnv } from "../../../config/env.js";
import { rethrowSearchError, withSqlClient } from "../../../db/sql.js";
import logger from "../../../lib/logger.js";
import { decodeCursor, encodeCursor } from "../../../lib/pagination.js";
import { limitSql, visibleAuthorSql } from "../../../lib/sql.js";
import { queryPosts } from "../post.serializer.js";
import type { Page, PostPage } from "./feed.service.js";
import { embedQuery, recordSemanticFallback } from "./semantic/embedder.js";
import {
  buildHnswLocalSettingsSql,
  getHnswCapabilities,
  hasSemanticSearchSchema,
  isSemanticSchemaError,
  resetSemanticSchemaCache,
  toPgVectorLiteral,
} from "./semantic/schema.js";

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

/** Pure Reciprocal Rank Fusion score helper (1-indexed ranks; null if absent from a branch). */
export const computeRrfScore = (lexRank: number | null, semRank: number | null, rrfK = 60, semWeight = 1.0): number => {
  const lexPart = lexRank !== null ? 1.0 / (rrfK + lexRank) : 0.0;
  const semPart = semRank !== null ? semWeight / (rrfK + semRank) : 0.0;
  return lexPart + semPart;
};

/** Shared lexical candidate CTE + ranking expression used by both lexical-only and hybrid search. */
const lexicalRankedCteSql = (viewerId: string, like: string, tsquery: Prisma.Sql): Prisma.Sql => Prisma.sql`
  lex_candidates AS MATERIALIZED (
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
  ),
  lex_ranked AS (
    SELECT c.id,
           c."createdAt",
           row_number() OVER (ORDER BY
             (
               ts_rank(c."searchVector", ${tsquery})
               + CASE WHEN COALESCE(c."content", '') ILIKE ${like} THEN 0.3 ELSE 0 END
               + LEAST(c."likeCount" * 0.015 + c."repostCount" * 0.03 + c."replyCount" * 0.01 + c."bookmarkCount" * 0.015, 1.5)
               - GREATEST(0, EXTRACT(EPOCH FROM (NOW() - c."createdAt")) / 3600) * 0.002
             ) DESC,
             c."createdAt" DESC,
             c.id DESC) AS rnk
    FROM lex_candidates c
  )`;

const buildPage = (rows: Array<{ post: PostPage["posts"][number] }>, offset: number, limit: number): PostPage => {
  const hasMore = rows.length > limit;
  const nextOffset = offset + limit;
  const nextCursor = hasMore && nextOffset <= MAX_SEARCH_OFFSET ? encodeCursor({ o: nextOffset }) : null;
  return { posts: rows.slice(0, limit).map((row) => row.post), nextCursor };
};

export async function searchPostsLexical(
  viewerId: string,
  query: string,
  offset: number,
  limit: number,
): Promise<PostPage> {
  const like = `%${escapeLike(query)}%`;
  const tsquery = Prisma.sql`websearch_to_tsquery('simple', ${query})`;

  let rows: Array<{ post: PostPage["posts"][number] }>;
  try {
    rows = await queryPosts(
      viewerId,
      Prisma.sql`
        WITH ${lexicalRankedCteSql(viewerId, like, tsquery)}
        SELECT l.id AS "postId", l.rnk AS rank
        FROM lex_ranked l
        ORDER BY l.rnk
        LIMIT ${limitSql(limit + 1)}
        OFFSET ${limitSql(offset)}`,
      Prisma.sql`src.rank`,
      // Match counts vary by orders of magnitude between terms: plan for the actual query.
      { pool: "search", prepare: false },
    );
  } catch (error) {
    return rethrowSearchError(error);
  }

  return buildPage(rows, offset, limit);
}

export type HybridSearchParams = {
  model: string;
  vector: ArrayLike<number>;
  dimensions: number;
  minSimilarity: number;
  rrfK: number;
  semWeight: number;
  vectorCandidates: number;
  maxScanTuples?: number;
  /** Test helper: forces HNSW index usage via `SET LOCAL enable_seqscan = off`. */
  forceHnswIndex?: boolean;
};

/**
 * Runs lexical + semantic candidate retrieval and merges them with Reciprocal Rank Fusion in one
 * Postgres statement on the `search` bulkhead pool.
 *
 * Uses a short transaction so `SET LOCAL hnsw.ef_search` (and `hnsw.iterative_scan` /
 * `hnsw.max_scan_tuples` when supported by pgvector) are strictly scoped to this query and
 * cannot leak onto pooled connections. `sem_ranked` re-sorts by exact distance after `relaxed_order`.
 */
export async function searchPostsHybridWithVector(
  viewerId: string,
  query: string,
  offset: number,
  limit: number,
  params: HybridSearchParams,
): Promise<PostPage> {
  const like = `%${escapeLike(query)}%`;
  const tsquery = Prisma.sql`websearch_to_tsquery('simple', ${query})`;
  const vecLiteral = toPgVectorLiteral(params.vector, params.dimensions);
  const caps = await getHnswCapabilities();
  const localSettings = buildHnswLocalSettingsSql(params.vectorCandidates, caps, {
    maxScanTuples: params.maxScanTuples,
  });
  if (params.forceHnswIndex) {
    localSettings.push("SET LOCAL enable_seqscan = off", "SET LOCAL enable_sort = off");
  }

  const rows = await withSqlClient("search", async (client) => {
    await client.query(["BEGIN", ...localSettings].join("; "));
    try {
      const result = await queryPosts(
        viewerId,
        Prisma.sql`
          WITH ${lexicalRankedCteSql(viewerId, like, tsquery)},
          sem_raw AS MATERIALIZED (
            SELECT e."postId" AS id,
                   p."createdAt",
                   (e."embedding" <=> ${vecLiteral}::vector) AS dist
            FROM odin_semantic.post_embedding e
            JOIN "Post" p ON p.id = e."postId"
            WHERE e."model" = ${params.model}
              AND p."deletedAt" IS NULL
              AND p."parentId" IS NULL
              AND ${visibleAuthorSql(viewerId, Prisma.sql`p."authorId"`)}
            ORDER BY e."embedding" <=> ${vecLiteral}::vector ASC
            LIMIT ${limitSql(params.vectorCandidates)}
          ),
          sem_ranked AS (
            SELECT s.id,
                   s."createdAt",
                   row_number() OVER (ORDER BY s.dist ASC, s."createdAt" DESC, s.id DESC) AS rnk
            FROM sem_raw s
            WHERE (1.0 - s.dist) >= ${params.minSimilarity}::double precision
          ),
          fused AS (
            SELECT COALESCE(l.id, s.id) AS id,
                   COALESCE(l."createdAt", s."createdAt") AS "createdAt",
                   (
                     COALESCE(1.0 / (${params.rrfK}::double precision + l.rnk), 0.0)
                     + COALESCE(${params.semWeight}::double precision / (${params.rrfK}::double precision + s.rnk), 0.0)
                   ) AS score
            FROM lex_ranked l
            FULL OUTER JOIN sem_ranked s ON s.id = l.id
          )
          SELECT f.id AS "postId",
                 row_number() OVER (ORDER BY f.score DESC, f."createdAt" DESC, f.id DESC) AS rank
          FROM fused f
          ORDER BY rank
          LIMIT ${limitSql(limit + 1)}
          OFFSET ${limitSql(offset)}`,
        Prisma.sql`src.rank`,
        { client, prepare: false },
      );
      await client.query("COMMIT");
      return result;
    } catch (error) {
      await client.query("ROLLBACK").catch(() => undefined);
      throw error;
    }
  });

  return buildPage(rows, offset, limit);
}

export async function searchPosts(viewerId: string, rawQuery: string, page: Page): Promise<PostPage> {
  const query = normalizeSearchQuery(rawQuery);
  if (query.length < 2) return { posts: [], nextCursor: null };
  const offset = decodeCursor(page.cursor, offsetCursorSchema)?.o ?? 0;
  const env = getEnv();

  if (!env.semanticSearchEnabled) {
    return searchPostsLexical(viewerId, query, offset, page.limit);
  }

  if (!(await hasSemanticSearchSchema())) {
    recordSemanticFallback("schema_unavailable");
    return searchPostsLexical(viewerId, query, offset, page.limit);
  }

  let vector: number[];
  try {
    vector = await embedQuery(query, { timeoutMs: env.EMBEDDING_QUERY_TIMEOUT_MS });
  } catch (error) {
    const reason = error instanceof Error && /timed out/i.test(error.message) ? "embed_timeout" : "embed_error";
    recordSemanticFallback(reason);
    logger.warn({ err: error, reason }, "Semantic query embedding failed; falling back to lexical search");
    return searchPostsLexical(viewerId, query, offset, page.limit);
  }

  try {
    return await searchPostsHybridWithVector(viewerId, query, offset, page.limit, {
      model: env.EMBEDDING_MODEL,
      vector,
      dimensions: env.EMBEDDING_DIMENSIONS,
      minSimilarity: env.SEMANTIC_SEARCH_MIN_SIMILARITY,
      rrfK: env.SEMANTIC_SEARCH_RRF_K,
      semWeight: env.SEMANTIC_SEARCH_WEIGHT,
      vectorCandidates: env.SEMANTIC_SEARCH_VECTOR_CANDIDATES,
    });
  } catch (error) {
    if (isSemanticSchemaError(error)) {
      resetSemanticSchemaCache();
      recordSemanticFallback("schema_error");
      logger.warn({ err: error }, "Semantic schema unavailable during search; falling back to lexical search");
      return searchPostsLexical(viewerId, query, offset, page.limit);
    }
    return rethrowSearchError(error);
  }
}
