/**
 * Read paths for posts: timelines (D10), for-you, replies, bookmarks, hashtag feed, profile tabs.
 * Every list uses opaque keyset cursors (D7) and the shared visibility rules (D3, D8), and is a
 * single SQL statement (page selection + hydration, see `post.serializer.ts`).
 */
import { sql } from "../../../db/sql.js";
import { Prisma } from "@prisma/client";
import type { FeedItem, Post, ProfileTab, ProfileUser, PublicUserSummary } from "../../../../../shared/types.js";
import { AppError } from "../../../lib/AppError.js";
import {
  decodeDateIdCursor,
  encodeDateIdCursor,
  keysetSqlCondition,
  sliceWithCursor,
} from "../../../lib/pagination.js";
import { getProfileUserByHandler } from "../../../lib/serializers/user.js";
import { normalizeHandle } from "../../users/users.service.js";
import {
  queryPosts,
  toPostFeedItem,
  toRepostFeedItem,
  userSummaryJsonSql,
  visibleAuthorSql,
  visiblePostSql,
} from "../post.serializer.js";
import { limitSql } from "../../../lib/sql.js";

export interface Page {
  cursor?: string;
  limit: number;
}

export interface PostPage {
  posts: Post[];
  nextCursor: string | null;
}

export interface FeedPage {
  posts: FeedItem[];
  nextCursor: string | null;
}

/** Sort keys every keyset `src` exposes: newest first, ties by id. */
type SortKeys = { sortAt: Date; sortId: string };
const BY_SORT_KEYS = Prisma.sql`src."sortAt" DESC, src."sortId" DESC`;

/** Runs a keyset page: `src` selects `"postId"`, `"sortAt"`, `"sortId"` (and extras), limit + 1 rows. */
async function keysetPage<Extra extends object = Record<string, never>>(
  viewerId: string,
  src: Prisma.Sql,
  page: Page,
): Promise<{ rows: Array<Extra & SortKeys & { post: Post }>; nextCursor: string | null }> {
  const rows = await queryPosts<Extra & SortKeys>(viewerId, src, BY_SORT_KEYS);
  const { items, nextCursor } = sliceWithCursor(rows, page.limit, (row) =>
    encodeDateIdCursor({ date: row.sortAt, id: row.sortId }),
  );
  return { rows: items, nextCursor };
}

/** A visible (live, not block/mute-hidden) post by id, or 404. */
export async function getVisiblePost(viewerId: string, postId: string): Promise<Post> {
  const [row] = await queryPosts(
    viewerId,
    Prisma.sql`SELECT p.id AS "postId" FROM "Post" p WHERE p.id = ${postId} AND ${visiblePostSql(viewerId)}`,
    Prisma.sql`src."postId"`,
  );
  if (!row) throw AppError.notFound("Post not found");
  return row.post;
}

/** 404 unless the post is live and visible to the viewer (id only, no hydration). */
export async function getVisiblePostId(viewerId: string, postId: string): Promise<string> {
  const rows = await sql<{ id: string }>(Prisma.sql`
    SELECT p.id FROM "Post" p WHERE p.id = ${postId} AND ${visiblePostSql(viewerId)}`);
  if (rows.length === 0) throw AppError.notFound("Post not found");
  return postId;
}

// ---------------------------------------------------------------------------
// Timelines: posts + reposts by event time (D10, BE-14)
// ---------------------------------------------------------------------------

interface TimelineOptions {
  viewerId: string;
  /**
   * Whose posts and reposts form the timeline: one user id (a profile), or SQL returning one
   * text column `id` (a set of users).
   */
  sources: string | Prisma.Sql;
  /** Apply the viewer's mutes to the sources' own posts/reposts (off for a profile the viewer opened). */
  muteSources: boolean;
  page: Page;
}

/** Timelines over at most this many users read each user's rows; larger ones walk the time indexes. */
const SPARSE_SOURCES = 100;

type TimelineExtra = { feedItemId: string; repostId: string | null; reposter: PublicUserSummary | null };

async function fetchTimeline({ viewerId, sources, muteSources, page }: TimelineOptions): Promise<FeedPage> {
  const key = decodeDateIdCursor(page.cursor);
  const take = page.limit + 1;

  // Each branch: the newest `take` posts / reposts whose author / reposter passes `isSource`.
  const postsWhere = (isSource: Prisma.Sql) => Prisma.sql`
    SELECT 'post:' || p.id AS "feedItemId", p.id AS "postId", p."createdAt" AS "sortAt",
           NULL::text AS "repostId", NULL::text AS "reposterId"
    FROM "Post" p
    WHERE ${isSource}
      AND p."parentId" IS NULL
      AND p."deletedAt" IS NULL
      AND ${visibleAuthorSql(viewerId, Prisma.sql`p."authorId"`, muteSources)}
      AND ${keysetSqlCondition(Prisma.sql`p."createdAt"`, Prisma.sql`('post:' || p.id)`, key)}
    ORDER BY p."createdAt" DESC, p.id DESC
    LIMIT ${limitSql(take)}`;
  const repostsWhere = (isSource: Prisma.Sql) => Prisma.sql`
    SELECT 'repost:' || r.id AS "feedItemId", r."postId", r."createdAt" AS "sortAt",
           r.id AS "repostId", r."userId" AS "reposterId"
    FROM "Repost" r
    JOIN "Post" p ON p.id = r."postId"
    WHERE ${isSource}
      AND p."deletedAt" IS NULL
      AND ${visibleAuthorSql(viewerId, Prisma.sql`p."authorId"`)}
      AND ${visibleAuthorSql(viewerId, Prisma.sql`r."userId"`, muteSources)}
      AND ${keysetSqlCondition(Prisma.sql`r."createdAt"`, Prisma.sql`('repost:' || r.id)`, key)}
    ORDER BY r."createdAt" DESC, r.id DESC
    LIMIT ${limitSql(take)}`;

  // One user (a profile): equality, served by the (author, time) and (reposter, time) indexes.
  // A set (following): the strategy depends on its size, decided at run time by one-time filters
  // so only one of each pair runs:
  // - up to SPARSE_SOURCES users: each user's newest rows from those indexes (LATERAL), merged;
  // - more: walk the global time indexes, testing membership with a hashed subplan. The
  //   `(… IN …) IS TRUE` form (same meaning in WHERE) keeps it hashed; a plain `IN` becomes a semi
  //   join that re-scans the whole set for every row walked (8 ms → 1 ms with 400 follows).
  //   Walking alone would read most of the index when few, quiet users are followed (~40 ms).
  let branches: Prisma.Sql;
  if (typeof sources === "string") {
    branches = Prisma.sql`
      (${postsWhere(Prisma.sql`p."authorId" = ${sources}`)})
      UNION ALL
      (${repostsWhere(Prisma.sql`r."userId" = ${sources}`)})`;
  } else {
    const sparse = Prisma.sql`(SELECT count(*) FROM srcs) <= ${SPARSE_SOURCES}`;
    const dense = Prisma.sql`(SELECT count(*) FROM srcs) > ${SPARSE_SOURCES}`;
    branches = Prisma.sql`
      (SELECT x.* FROM srcs s CROSS JOIN LATERAL (${postsWhere(Prisma.sql`p."authorId" = s.id`)}) x WHERE ${sparse})
      UNION ALL
      (SELECT x.* FROM srcs s CROSS JOIN LATERAL (${repostsWhere(Prisma.sql`r."userId" = s.id`)}) x WHERE ${sparse})
      UNION ALL
      (SELECT x.* FROM (${postsWhere(Prisma.sql`(p."authorId" IN (SELECT id FROM srcs)) IS TRUE`)}) x WHERE ${dense})
      UNION ALL
      (SELECT x.* FROM (${repostsWhere(Prisma.sql`(r."userId" IN (SELECT id FROM srcs)) IS TRUE`)}) x WHERE ${dense})`;
  }

  const { rows, nextCursor } = await keysetPage<TimelineExtra>(
    viewerId,
    Prisma.sql`
      ${typeof sources === "string" ? Prisma.empty : Prisma.sql`WITH srcs AS MATERIALIZED (${sources})`}
      SELECT t."postId", t."sortAt", t."feedItemId" AS "sortId", t."feedItemId", t."repostId",
             CASE WHEN t."reposterId" IS NULL THEN NULL ELSE ${userSummaryJsonSql("ru")} END AS reposter
      FROM (${branches}) t
      LEFT JOIN "User" ru ON ru.id = t."reposterId"
      ORDER BY t."sortAt" DESC, t."feedItemId" DESC
      LIMIT ${limitSql(take)}`,
    page,
  );

  const feed = rows.map((row) =>
    row.repostId && row.reposter
      ? toRepostFeedItem(row.post, { id: row.repostId, createdAt: row.sortAt }, row.reposter)
      : toPostFeedItem(row.post),
  );
  return { posts: feed, nextCursor };
}

/** Following feed: the viewer's and followed users' posts and reposts, newest event first. */
export const getFollowingFeed = (viewerId: string, page: Page): Promise<FeedPage> =>
  fetchTimeline({
    viewerId,
    sources: Prisma.sql`SELECT ${viewerId}::text AS id UNION SELECT "followingId" FROM "Follows" WHERE "followerId" = ${viewerId}`,
    muteSources: true,
    page,
  });

// ---------------------------------------------------------------------------
// For-you: chronological keyset pages, ranked within the page (K1, FE-12)
// ---------------------------------------------------------------------------

const scorePost = (post: Post, viewerId: string, followsAuthor: boolean, now: number): number => {
  const ageHours = Math.max(0, (now - Date.parse(post.createdAt)) / 3_600_000);
  let score = 0;
  if (post.authorId === viewerId) score += 40;
  if (followsAuthor) score += 30;
  score += post._count.likes * 3 + post._count.reposts * 4 + post._count.replies * 2 + post._count.bookmarks * 2;
  score += post._count.quotes * 3;
  if (post.media.length > 0) score += 6;
  if (post.quotedPostId) score += 4;
  return score - ageHours * 1.5;
};

/**
 * Every live, visible top-level post exactly once: pages are fetched by (createdAt, id) and only
 * the order *within* a page is ranked, so no post is ever skipped across pages.
 */
export async function getForYouFeed(viewerId: string, page: Page): Promise<FeedPage> {
  const key = decodeDateIdCursor(page.cursor);
  const { rows, nextCursor } = await keysetPage<{ followsAuthor: boolean }>(
    viewerId,
    Prisma.sql`
      SELECT p.id AS "postId", p."createdAt" AS "sortAt", p.id AS "sortId",
             EXISTS (SELECT 1 FROM "Follows" f WHERE f."followerId" = ${viewerId} AND f."followingId" = p."authorId") AS "followsAuthor"
      FROM "Post" p
      WHERE p."parentId" IS NULL
        AND ${visiblePostSql(viewerId)}
        AND ${keysetSqlCondition(Prisma.sql`p."createdAt"`, Prisma.sql`p.id`, key)}
      ORDER BY p."createdAt" DESC, p.id DESC
      LIMIT ${limitSql(page.limit + 1)}`,
    page,
  );

  const now = Date.now();
  const ranked = rows
    .map(({ post, followsAuthor }, index) => ({ post, index, score: scorePost(post, viewerId, followsAuthor, now) }))
    .sort((a, b) => b.score - a.score || a.index - b.index)
    .map(({ post }) => toPostFeedItem(post));

  return { posts: ranked, nextCursor };
}

// ---------------------------------------------------------------------------
// Replies, bookmarks, hashtag
// ---------------------------------------------------------------------------

/** Live, visible replies to a visible post, newest first. Parent and page load concurrently. */
export async function getReplies(
  viewerId: string,
  postId: string,
  page: Page,
): Promise<{ parentPost: Post } & PostPage> {
  const key = decodeDateIdCursor(page.cursor);
  const [parentPost, replies] = await Promise.all([
    getVisiblePost(viewerId, postId),
    keysetPage(
      viewerId,
      Prisma.sql`
        SELECT p.id AS "postId", p."createdAt" AS "sortAt", p.id AS "sortId"
        FROM "Post" p
        WHERE p."parentId" = ${postId}
          AND ${visiblePostSql(viewerId)}
          AND ${keysetSqlCondition(Prisma.sql`p."createdAt"`, Prisma.sql`p.id`, key)}
        ORDER BY p."createdAt" DESC, p.id DESC
        LIMIT ${limitSql(page.limit + 1)}`,
      page,
    ),
  ]);
  return { parentPost, posts: replies.rows.map((row) => row.post), nextCursor: replies.nextCursor };
}

const escapeLike = (value: string) => value.replace(/[\\%_]/g, (char) => `\\${char}`);

/** The viewer's bookmarks (replies included), newest bookmark first; hidden authors excluded. */
export async function getBookmarks(viewerId: string, page: Page, query?: string): Promise<PostPage> {
  const key = decodeDateIdCursor(page.cursor);
  const { rows, nextCursor } = await keysetPage(
    viewerId,
    Prisma.sql`
      SELECT b."postId", b."createdAt" AS "sortAt", b."postId" AS "sortId"
      FROM "Bookmark" b
      JOIN "Post" p ON p.id = b."postId"
      WHERE b."userId" = ${viewerId}
        AND ${visiblePostSql(viewerId)}
        ${query ? Prisma.sql`AND p.content ILIKE ${`%${escapeLike(query)}%`}` : Prisma.empty}
        AND ${keysetSqlCondition(Prisma.sql`b."createdAt"`, Prisma.sql`b."postId"`, key)}
      ORDER BY b."createdAt" DESC, b."postId" DESC
      LIMIT ${limitSql(page.limit + 1)}`,
    page,
  );
  return { posts: rows.map((row) => row.post), nextCursor };
}

/** Live, visible posts (replies included) carrying exactly `tag` (via `PostHashtag`), newest first. */
export async function getHashtagPosts(viewerId: string, tag: string, page: Page): Promise<PostPage> {
  const key = decodeDateIdCursor(page.cursor);
  const { rows, nextCursor } = await keysetPage(
    viewerId,
    Prisma.sql`
      SELECT h."postId", h."createdAt" AS "sortAt", h."postId" AS "sortId"
      FROM "PostHashtag" h
      JOIN "Post" p ON p.id = h."postId"
      WHERE h.tag = ${tag}
        AND ${visiblePostSql(viewerId)}
        AND ${keysetSqlCondition(Prisma.sql`h."createdAt"`, Prisma.sql`h."postId"`, key)}
      ORDER BY h."createdAt" DESC, h."postId" DESC
      LIMIT ${limitSql(page.limit + 1)}`,
    page,
  );
  return { posts: rows.map((row) => row.post), nextCursor };
}

// ---------------------------------------------------------------------------
// Profile tabs
// ---------------------------------------------------------------------------

export interface ProfilePostsResult {
  user: ProfileUser;
  posts: FeedItem[] | Post[];
  nextCursor: string | null;
  tab: ProfileTab;
}

/** SQL: the profile owner's id by handle (citext, case-insensitive). */
const ownerIdSql = (handler: string) => Prisma.sql`(SELECT u.id FROM "User" u WHERE u.handler = ${handler}::citext)`;

/** Posts written by the profile owner (live). The owner's own posts ignore the viewer's mute. */
async function getAuthoredPosts(
  viewerId: string,
  ownerId: Prisma.Sql,
  filter: Prisma.Sql,
  page: Page,
): Promise<PostPage> {
  const key = decodeDateIdCursor(page.cursor);
  const { rows, nextCursor } = await keysetPage(
    viewerId,
    Prisma.sql`
      SELECT p.id AS "postId", p."createdAt" AS "sortAt", p.id AS "sortId"
      FROM "Post" p
      WHERE p."authorId" = ${ownerId}
        AND p."deletedAt" IS NULL
        AND ${filter}
        AND ${keysetSqlCondition(Prisma.sql`p."createdAt"`, Prisma.sql`p.id`, key)}
      ORDER BY p."createdAt" DESC, p.id DESC
      LIMIT ${limitSql(page.limit + 1)}`,
    page,
  );
  return { posts: rows.map((row) => row.post), nextCursor };
}

/** Posts the owner liked (only the owner may ask, D9), newest like first. */
async function getLikedPosts(viewerId: string, page: Page): Promise<PostPage> {
  const key = decodeDateIdCursor(page.cursor);
  const { rows, nextCursor } = await keysetPage(
    viewerId,
    Prisma.sql`
      SELECT l."postId", l."createdAt" AS "sortAt", l."postId" AS "sortId"
      FROM "Like" l
      JOIN "Post" p ON p.id = l."postId"
      WHERE l."userId" = ${viewerId}
        AND ${visiblePostSql(viewerId)}
        AND ${keysetSqlCondition(Prisma.sql`l."createdAt"`, Prisma.sql`l."postId"`, key)}
      ORDER BY l."createdAt" DESC, l."postId" DESC
      LIMIT ${limitSql(page.limit + 1)}`,
    page,
  );
  return { posts: rows.map((row) => row.post), nextCursor };
}

const loadProfileTab = (
  viewerId: string,
  handler: string,
  tab: ProfileTab,
  page: Page,
): Promise<FeedPage | PostPage> => {
  const ownerId = ownerIdSql(handler);
  switch (tab) {
    case "posts":
      return fetchTimeline({ viewerId, sources: ownerId, muteSources: false, page });
    case "replies":
      return getAuthoredPosts(viewerId, ownerId, Prisma.sql`p."parentId" IS NOT NULL`, page);
    case "media":
      return getAuthoredPosts(
        viewerId,
        ownerId,
        Prisma.sql`p."parentId" IS NULL AND EXISTS (SELECT 1 FROM "Media" mm WHERE mm."postId" = p.id)`,
        page,
      );
    case "likes":
      return getLikedPosts(viewerId, page);
  }
};

/**
 * `GET /api/post/user/:handler?tab=…`. Any block relationship → `posts: []` (the
 * `user.relationship` says why). Likes of another user → 403 `likes_private`.
 *
 * The profile and the tab page load concurrently (one round trip); the page is only returned
 * once the profile checks pass, so a blocked or private result is never sent.
 */
export async function getProfilePosts(
  viewerId: string,
  rawHandler: string,
  tab: ProfileTab,
  page: Page,
): Promise<ProfilePostsResult> {
  const handler = normalizeHandle(rawHandler);
  const tabPage = loadProfileTab(viewerId, handler, tab, page);
  tabPage.catch(() => undefined); // awaited below unless the profile checks fail first
  const user = await getProfileUserByHandler(viewerId, handler);
  if (tab === "likes" && user.id !== viewerId) throw AppError.likesPrivate();
  if (user.relationship.blocking || user.relationship.blockedBy) {
    return { user, posts: [], nextCursor: null, tab };
  }
  const result = await tabPage;
  return { user, posts: result.posts, nextCursor: result.nextCursor, tab };
}
