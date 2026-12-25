/**
 * Post serialization (API contract v2, PLAN.md §3), built in Postgres.
 *
 * Every post list is ONE SQL statement: the caller supplies a `src` query that selects the page
 * (ids + sort keys + any extra columns), and {@link queryPosts} joins it to the post, its author,
 * media, the viewer's like/repost/bookmark flags and the quoted post, building each post's JSON
 * in the database. Compared to Prisma nested selects (one query per relation level, ~15 per
 * feed page) this is a single round trip.
 *
 * - Counters come from the trigger-maintained columns (BE-04), exposed as `_count`.
 * - `viewer` flags only describe the viewer's own rows (bookmarks never leak, D9).
 * - Internal fields (`urlPublicId`, `deletedAt`, `updatedAt`, counter columns) are never sent.
 * - A quoted post that is deleted or hidden from the viewer (block either way / mute) becomes
 *   `quotedPost: null, quoteUnavailable: true` (D3, SEC-04).
 * - `viewCount` is the flushed column: pending views (Redis) are flushed every few seconds
 *   (`lib/jobs.ts`), so reads never wait on Redis.
 */
import { sql, type SqlOptions } from "../../db/sql.js";
import { Prisma } from "@prisma/client";
import type { FeedItem, Post, PublicUserSummary } from "../../../../shared/types.js";
import type { Db } from "../../lib/relationships.js";
import { publicUserSummarySelect } from "../../lib/serializers/user.js";
import { isoSql, userSummaryJsonSql, visibleAuthorSql, visiblePostSql } from "../../lib/sql.js";

export { isoSql, userSummaryJsonSql, visibleAuthorSql, visiblePostSql };

/** JSON for one post (without `quotedPost`/`quoteUnavailable`) from Post alias `p` + User alias `a`. */
const postJsonSql = (viewerId: string, p: string, a: string): Prisma.Sql => {
  const P = Prisma.raw(p);
  return Prisma.sql`json_build_object(
    'id', ${P}.id,
    'content', ${P}.content,
    'createdAt', ${isoSql(Prisma.sql`${P}."createdAt"`)},
    'editedAt', ${isoSql(Prisma.sql`${P}."editedAt"`)},
    'authorId', ${P}."authorId",
    'author', ${userSummaryJsonSql(a)},
    'parentId', ${P}."parentId",
    'quotedPostId', ${P}."quotedPostId",
    'media', COALESCE((
      SELECT json_agg(json_build_object('id', md.id, 'url', md.url, 'type', md.type, 'alt', md.alt,
                                        'width', md.width, 'height', md.height)
                      ORDER BY md."createdAt", md.id)
      FROM "Media" md WHERE md."postId" = ${P}.id), '[]'::json),
    'viewCount', ${P}."viewCount",
    '_count', json_build_object('likes', ${P}."likeCount", 'replies', ${P}."replyCount",
                                'reposts', ${P}."repostCount", 'bookmarks', ${P}."bookmarkCount",
                                'quotes', ${P}."quoteCount"),
    'viewer', json_build_object(
      'liked', EXISTS (SELECT 1 FROM "Like" vl WHERE vl."userId" = ${viewerId} AND vl."postId" = ${P}.id),
      'reposted', EXISTS (SELECT 1 FROM "Repost" vr WHERE vr."userId" = ${viewerId} AND vr."postId" = ${P}.id),
      'bookmarked', EXISTS (SELECT 1 FROM "Bookmark" vb WHERE vb."userId" = ${viewerId} AND vb."postId" = ${P}.id))
  )`;
};

type RawPost = Omit<Post, "quotedPost" | "quoteUnavailable"> & Partial<Pick<Post, "quotedPost" | "quoteUnavailable">>;
type HydratedRow = { __post: RawPost; __quoted: RawPost | null; __quoteVisible: boolean };

/**
 * Runs `WITH src AS (<src>)` joined to the hydrated posts, ordered by `orderBy` (over `src`
 * columns). `src` must select a `"postId"` column; its other columns come back unchanged next to
 * `post`. Callers apply visibility to the listed posts; quoted posts are checked here.
 */
export async function queryPosts<Extra extends object = Record<string, never>>(
  viewerId: string,
  src: Prisma.Sql,
  orderBy: Prisma.Sql,
  options: SqlOptions = {},
): Promise<Array<Extra & { post: Post }>> {
  const rows = await sql<Extra & HydratedRow>(
    Prisma.sql`
    WITH src AS (${src})
    SELECT src.*,
           ${postJsonSql(viewerId, "p", "a")} AS "__post",
           CASE WHEN q.id IS NOT NULL AND ${visiblePostSql(viewerId, "q")}
                THEN ${postJsonSql(viewerId, "q", "qa")} END AS "__quoted",
           (q.id IS NOT NULL AND ${visiblePostSql(viewerId, "q")}) AS "__quoteVisible"
    FROM src
    JOIN "Post" p ON p.id = src."postId"
    JOIN "User" a ON a.id = p."authorId"
    LEFT JOIN "Post" q ON q.id = p."quotedPostId"
    LEFT JOIN "User" qa ON qa.id = q."authorId"
    ORDER BY ${orderBy}`,
    options,
  );
  return rows.map((row) => {
    const { __post: post, __quoted: quoted, __quoteVisible: visible, ...extra } = row;
    post.quotedPost = null;
    post.quoteUnavailable = false;
    if (post.quotedPostId) {
      if (visible && quoted) {
        quoted.quotedPost = null; // one level only: a quote inside a quote is reported by id
        quoted.quoteUnavailable = false;
        post.quotedPost = quoted as Post;
      } else {
        post.quoteUnavailable = true;
      }
    }
    return { ...(extra as unknown as Extra), post: post as Post };
  });
}

/**
 * Loads posts by id and serializes them in the order of `ids` (ids that no longer exist are
 * skipped). Callers have already applied visibility.
 */
export async function loadPostsByIds(viewerId: string, ids: readonly string[], db?: Db): Promise<Post[]> {
  if (ids.length === 0) return [];
  const rows = await queryPosts<{ ord: bigint }>(
    viewerId,
    Prisma.sql`SELECT t.id AS "postId", t.ord FROM unnest(${[...ids]}::text[]) WITH ORDINALITY AS t(id, ord)`,
    Prisma.sql`src.ord`,
    { db },
  );
  const seen = new Set<string>();
  return rows.flatMap(({ post }) => (seen.has(post.id) ? [] : (seen.add(post.id), [post])));
}

/** A plain post as a timeline entry (no repost attribution). */
export const toPostFeedItem = (post: Post): FeedItem => ({
  ...post,
  feedItemId: `post:${post.id}`,
  eventAt: post.createdAt,
  repostedBy: null,
});

/** A repost event as a timeline entry. */
export const toRepostFeedItem = (
  post: Post,
  repost: { id: string; createdAt: Date | string },
  repostedBy: PublicUserSummary,
): FeedItem => ({
  ...post,
  feedItemId: `repost:${repost.id}`,
  eventAt: typeof repost.createdAt === "string" ? repost.createdAt : repost.createdAt.toISOString(),
  repostedBy,
});

export { publicUserSummarySelect };
