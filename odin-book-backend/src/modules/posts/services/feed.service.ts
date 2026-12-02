/**
 * Read paths for posts: timelines (D10), for-you, replies, bookmarks, hashtag feed, profile tabs.
 * Every list uses opaque keyset cursors (D7) and the shared visibility rules (D3, D8).
 */
import { Prisma } from "@prisma/client";
import type { FeedItem, Post, ProfileTab, ProfileUser } from "../../../../../shared/types.js";
import prisma from "../../../db/prisma.js";
import { AppError } from "../../../lib/AppError.js";
import {
  CREATED_AT_ID_DESC,
  createdAtIdKeysetWhere,
  decodeDateIdCursor,
  encodeDateIdCursor,
  keysetSqlCondition,
  keysetWhere,
  sliceWithCursor,
} from "../../../lib/pagination.js";
import { postVisibilityWhere } from "../../../lib/relationships.js";
import {
  getProfileUserByHandler,
  publicUserSummarySelect,
  toPublicUserSummary,
} from "../../../lib/serializers/user.js";
import {
  loadPostsByIds,
  postSelect,
  serializePost,
  serializePosts,
  toPostFeedItem,
  toRepostFeedItem,
} from "../post.serializer.js";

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

/** A visible (live, not block/mute-hidden) post by id, or 404. */
export async function getVisiblePost(viewerId: string, postId: string): Promise<Post> {
  const row = await prisma.post.findFirst({
    where: { AND: [{ id: postId }, postVisibilityWhere(viewerId)] },
    select: postSelect(viewerId),
  });
  if (!row) throw AppError.notFound("Post not found");
  return serializePost(viewerId, row);
}

// ---------------------------------------------------------------------------
// Timelines: posts + reposts by event time (D10, BE-14)
// ---------------------------------------------------------------------------

interface TimelineRow {
  feedItemId: string;
  postId: string;
  eventAt: Date;
  repostId: string | null;
  reposterId: string | null;
}

/** SQL: the viewer can see content by `userColumn` (no block either way, not muted). */
const visibleAuthorSql = (viewerId: string, userColumn: Prisma.Sql, includeMute = true): Prisma.Sql => Prisma.sql`
  NOT EXISTS (
    SELECT 1 FROM "Block" b
    WHERE (b."blockerId" = ${viewerId} AND b."blockedUserId" = ${userColumn})
       OR (b."blockerId" = ${userColumn} AND b."blockedUserId" = ${viewerId})
  )
  ${includeMute ? Prisma.sql`AND NOT EXISTS (SELECT 1 FROM "Mute" m WHERE m."muterId" = ${viewerId} AND m."mutedUserId" = ${userColumn})` : Prisma.empty}`;

interface TimelineOptions {
  viewerId: string;
  /** SQL returning one text column `id`: whose posts and reposts form the timeline. */
  sources: Prisma.Sql;
  /** Apply the viewer's mutes to the sources' own posts/reposts (off for a profile the viewer opened). */
  muteSources: boolean;
  page: Page;
}

async function fetchTimeline({ viewerId, sources, muteSources, page }: TimelineOptions): Promise<FeedPage> {
  const key = decodeDateIdCursor(page.cursor);
  const take = page.limit + 1;
  const rows = await prisma.$queryRaw<TimelineRow[]>`
    WITH src AS (${sources})
    SELECT t.* FROM (
      (
        SELECT 'post:' || p.id AS "feedItemId", p.id AS "postId", p."createdAt" AS "eventAt",
               NULL::text AS "repostId", NULL::text AS "reposterId"
        FROM "Post" p
        WHERE p."authorId" IN (SELECT id FROM src)
          AND p."parentId" IS NULL
          AND p."deletedAt" IS NULL
          AND ${visibleAuthorSql(viewerId, Prisma.sql`p."authorId"`, muteSources)}
          AND ${keysetSqlCondition(Prisma.sql`p."createdAt"`, Prisma.sql`('post:' || p.id)`, key)}
        ORDER BY p."createdAt" DESC, p.id DESC
        LIMIT ${take}
      )
      UNION ALL
      (
        SELECT 'repost:' || r.id, r."postId", r."createdAt", r.id, r."userId"
        FROM "Repost" r
        JOIN "Post" p ON p.id = r."postId"
        WHERE r."userId" IN (SELECT id FROM src)
          AND p."deletedAt" IS NULL
          AND ${visibleAuthorSql(viewerId, Prisma.sql`p."authorId"`)}
          AND ${visibleAuthorSql(viewerId, Prisma.sql`r."userId"`, muteSources)}
          AND ${keysetSqlCondition(Prisma.sql`r."createdAt"`, Prisma.sql`('repost:' || r.id)`, key)}
        ORDER BY r."createdAt" DESC, r.id DESC
        LIMIT ${take}
      )
    ) t
    ORDER BY t."eventAt" DESC, t."feedItemId" DESC
    LIMIT ${take}`;

  const { items, nextCursor } = sliceWithCursor(rows, page.limit, (row) =>
    encodeDateIdCursor({ date: row.eventAt, id: row.feedItemId }),
  );

  const reposterIds = [...new Set(items.flatMap((row) => (row.reposterId ? [row.reposterId] : [])))];
  const [posts, reposters] = await Promise.all([
    loadPostsByIds(viewerId, [...new Set(items.map((row) => row.postId))]),
    reposterIds.length > 0
      ? prisma.user.findMany({ where: { id: { in: reposterIds } }, select: publicUserSummarySelect })
      : Promise.resolve([]),
  ]);
  const postsById = new Map(posts.map((post) => [post.id, post]));
  const reposterById = new Map(reposters.map((user) => [user.id, toPublicUserSummary(user)]));

  const feed: FeedItem[] = [];
  for (const row of items) {
    const post = postsById.get(row.postId);
    if (!post) continue; // deleted between the two queries
    if (row.repostId && row.reposterId) {
      const reposter = reposterById.get(row.reposterId);
      if (!reposter) continue;
      feed.push(toRepostFeedItem(post, { id: row.repostId, createdAt: row.eventAt }, reposter));
    } else {
      feed.push(toPostFeedItem(post));
    }
  }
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

const scorePost = (post: Post, viewerId: string, followed: ReadonlySet<string>, now: number): number => {
  const ageHours = Math.max(0, (now - Date.parse(post.createdAt)) / 3_600_000);
  let score = 0;
  if (post.authorId === viewerId) score += 40;
  if (followed.has(post.authorId)) score += 30;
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
  const rows = await prisma.post.findMany({
    where: { AND: [{ parentId: null }, postVisibilityWhere(viewerId), createdAtIdKeysetWhere(key)] },
    orderBy: CREATED_AT_ID_DESC,
    take: page.limit + 1,
    select: postSelect(viewerId),
  });
  const { items, nextCursor } = sliceWithCursor(rows, page.limit, (row) =>
    encodeDateIdCursor({ date: row.createdAt, id: row.id }),
  );
  const posts = await serializePosts(viewerId, items);

  const authorIds = [...new Set(posts.map((post) => post.authorId))];
  const follows = await prisma.follows.findMany({
    where: { followerId: viewerId, followingId: { in: authorIds } },
    select: { followingId: true },
  });
  const followed = new Set(follows.map((f) => f.followingId));
  const now = Date.now();
  const ranked = posts
    .map((post, index) => ({ post, index, score: scorePost(post, viewerId, followed, now) }))
    .sort((a, b) => b.score - a.score || a.index - b.index)
    .map(({ post }) => toPostFeedItem(post));

  return { posts: ranked, nextCursor };
}

// ---------------------------------------------------------------------------
// Replies, bookmarks, hashtag
// ---------------------------------------------------------------------------

/** Live, visible replies to a visible post, newest first. */
export async function getReplies(
  viewerId: string,
  postId: string,
  page: Page,
): Promise<{ parentPost: Post } & PostPage> {
  const parentPost = await getVisiblePost(viewerId, postId);
  const key = decodeDateIdCursor(page.cursor);
  const rows = await prisma.post.findMany({
    where: { AND: [{ parentId: postId }, postVisibilityWhere(viewerId), createdAtIdKeysetWhere(key)] },
    orderBy: CREATED_AT_ID_DESC,
    take: page.limit + 1,
    select: postSelect(viewerId),
  });
  const { items, nextCursor } = sliceWithCursor(rows, page.limit, (row) =>
    encodeDateIdCursor({ date: row.createdAt, id: row.id }),
  );
  return { parentPost, posts: await serializePosts(viewerId, items), nextCursor };
}

/** The viewer's bookmarks (replies included), newest bookmark first; hidden authors excluded. */
export async function getBookmarks(viewerId: string, page: Page, query?: string): Promise<PostPage> {
  const key = decodeDateIdCursor(page.cursor);
  const rows = await prisma.bookmark.findMany({
    where: {
      AND: [
        { userId: viewerId },
        { post: postVisibilityWhere(viewerId) },
        query ? { post: { content: { contains: query, mode: "insensitive" } } } : {},
        keysetWhere(key, "createdAt", "postId"),
      ],
    },
    orderBy: [{ createdAt: "desc" }, { postId: "desc" }],
    take: page.limit + 1,
    select: { createdAt: true, postId: true, post: { select: postSelect(viewerId) } },
  });
  const { items, nextCursor } = sliceWithCursor(rows, page.limit, (row) =>
    encodeDateIdCursor({ date: row.createdAt, id: row.postId }),
  );
  return {
    posts: await serializePosts(
      viewerId,
      items.map((row) => row.post),
    ),
    nextCursor,
  };
}

/** Live, visible posts (replies included) carrying exactly `tag` (via `PostHashtag`), newest first. */
export async function getHashtagPosts(viewerId: string, tag: string, page: Page): Promise<PostPage> {
  const key = decodeDateIdCursor(page.cursor);
  const rows = await prisma.postHashtag.findMany({
    where: { AND: [{ tag }, { post: postVisibilityWhere(viewerId) }, keysetWhere(key, "createdAt", "postId")] },
    orderBy: [{ createdAt: "desc" }, { postId: "desc" }],
    take: page.limit + 1,
    select: { createdAt: true, postId: true, post: { select: postSelect(viewerId) } },
  });
  const { items, nextCursor } = sliceWithCursor(rows, page.limit, (row) =>
    encodeDateIdCursor({ date: row.createdAt, id: row.postId }),
  );
  return {
    posts: await serializePosts(
      viewerId,
      items.map((row) => row.post),
    ),
    nextCursor,
  };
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

/** Posts written by the profile owner (live). The owner's own posts ignore the viewer's mute. */
async function getAuthoredPosts(
  viewerId: string,
  ownerId: string,
  where: Prisma.PostWhereInput,
  page: Page,
): Promise<PostPage> {
  const key = decodeDateIdCursor(page.cursor);
  const rows = await prisma.post.findMany({
    where: { AND: [{ authorId: ownerId, deletedAt: null }, where, createdAtIdKeysetWhere(key)] },
    orderBy: CREATED_AT_ID_DESC,
    take: page.limit + 1,
    select: postSelect(viewerId),
  });
  const { items, nextCursor } = sliceWithCursor(rows, page.limit, (row) =>
    encodeDateIdCursor({ date: row.createdAt, id: row.id }),
  );
  return { posts: await serializePosts(viewerId, items), nextCursor };
}

/** Posts the owner liked (only the owner may ask, D9), newest like first. */
async function getLikedPosts(viewerId: string, page: Page): Promise<PostPage> {
  const key = decodeDateIdCursor(page.cursor);
  const rows = await prisma.like.findMany({
    where: {
      AND: [{ userId: viewerId }, { post: postVisibilityWhere(viewerId) }, keysetWhere(key, "createdAt", "postId")],
    },
    orderBy: [{ createdAt: "desc" }, { postId: "desc" }],
    take: page.limit + 1,
    select: { createdAt: true, postId: true, post: { select: postSelect(viewerId) } },
  });
  const { items, nextCursor } = sliceWithCursor(rows, page.limit, (row) =>
    encodeDateIdCursor({ date: row.createdAt, id: row.postId }),
  );
  return {
    posts: await serializePosts(
      viewerId,
      items.map((row) => row.post),
    ),
    nextCursor,
  };
}

/**
 * `GET /api/post/user/:handler?tab=…`. Any block relationship → `posts: []` (the
 * `user.relationship` says why). Likes of another user → 403 `likes_private`.
 */
export async function getProfilePosts(
  viewerId: string,
  handler: string,
  tab: ProfileTab,
  page: Page,
): Promise<ProfilePostsResult> {
  const user = await getProfileUserByHandler(viewerId, handler);
  if (tab === "likes" && user.id !== viewerId) throw AppError.likesPrivate();
  if (user.relationship.blocking || user.relationship.blockedBy) {
    return { user, posts: [], nextCursor: null, tab };
  }

  let result: FeedPage | PostPage;
  switch (tab) {
    case "posts":
      result = await fetchTimeline({
        viewerId,
        sources: Prisma.sql`SELECT ${user.id}::text AS id`,
        muteSources: false,
        page,
      });
      break;
    case "replies":
      result = await getAuthoredPosts(viewerId, user.id, { parentId: { not: null } }, page);
      break;
    case "media":
      result = await getAuthoredPosts(viewerId, user.id, { parentId: null, media: { some: {} } }, page);
      break;
    case "likes":
      result = await getLikedPosts(viewerId, page);
      break;
  }
  return { user, posts: result.posts, nextCursor: result.nextCursor, tab };
}
