/**
 * Post serialization (API contract v2, PLAN.md §3).
 *
 * - Counters come from the trigger-maintained columns (BE-04), exposed as `_count`.
 * - `viewer` flags and the legacy `likes`/`reposts`/`bookmarks` arrays only ever contain the
 *   viewer's own rows (bookmarks never leak, D9).
 * - Internal fields (`urlPublicId`, `deletedAt`, `updatedAt`, counter columns) are never sent.
 * - A quoted post that is deleted or hidden from the viewer (block either way / mute) becomes
 *   `quotedPost: null, quoteUnavailable: true` (D3, SEC-04).
 */
import type { Prisma } from "@prisma/client";
import type { FeedItem, Media, Post, PublicUserSummary } from "../../../../shared/types.js";
import prisma from "../../db/prisma.js";
import { getHiddenUserIds, isPostHiddenFor, type Db } from "../../lib/relationships.js";
import { publicUserSummarySelect, toPublicUserSummary } from "../../lib/serializers/user.js";
import { getPendingViewCounts } from "../../lib/views.js";

const mediaSelect = {
  id: true,
  url: true,
  type: true,
  alt: true,
  width: true,
  height: true,
  createdAt: true,
} satisfies Prisma.MediaSelect;

const viewerRows = (viewerId: string) => ({
  where: { userId: viewerId },
  select: { userId: true },
});

const basePostSelect = (viewerId: string) =>
  ({
    id: true,
    content: true,
    createdAt: true,
    editedAt: true,
    deletedAt: true,
    authorId: true,
    parentId: true,
    quotedPostId: true,
    viewCount: true,
    likeCount: true,
    replyCount: true,
    repostCount: true,
    bookmarkCount: true,
    quoteCount: true,
    author: { select: publicUserSummarySelect },
    media: { select: mediaSelect, orderBy: [{ createdAt: "asc" }, { id: "asc" }] },
    likes: viewerRows(viewerId),
    reposts: viewerRows(viewerId),
    bookmarks: viewerRows(viewerId),
  }) satisfies Prisma.PostSelect;

/** Prisma `select` for a full post as seen by `viewerId` (one level of quoted post). */
export const postSelect = (viewerId: string) =>
  ({
    ...basePostSelect(viewerId),
    quotedPost: { select: basePostSelect(viewerId) },
  }) satisfies Prisma.PostSelect;

export type PostRow = Prisma.PostGetPayload<{ select: ReturnType<typeof postSelect> }>;
type BasePostRow = Prisma.PostGetPayload<{ select: ReturnType<typeof basePostSelect> }>;

const toMedia = (row: BasePostRow["media"][number]): Media => ({
  id: row.id,
  url: row.url,
  type: row.type,
  alt: row.alt,
  width: row.width,
  height: row.height,
});

interface SerializeContext {
  hiddenUserIds: ReadonlySet<string>;
  pendingViews: ReadonlyMap<string, number>;
}

const serializeBase = (row: BasePostRow, ctx: SerializeContext): Post => {
  const liked = row.likes.length > 0;
  const reposted = row.reposts.length > 0;
  const bookmarked = row.bookmarks.length > 0;
  return {
    id: row.id,
    content: row.content,
    createdAt: row.createdAt.toISOString(),
    editedAt: row.editedAt ? row.editedAt.toISOString() : null,
    authorId: row.authorId,
    author: toPublicUserSummary(row.author),
    parentId: row.parentId,
    quotedPostId: row.quotedPostId,
    quotedPost: null,
    quoteUnavailable: false,
    media: row.media.map(toMedia),
    viewCount: row.viewCount + (ctx.pendingViews.get(row.id) ?? 0),
    _count: {
      likes: row.likeCount,
      replies: row.replyCount,
      reposts: row.repostCount,
      bookmarks: row.bookmarkCount,
      quotes: row.quoteCount,
    },
    viewer: { liked, reposted, bookmarked },
    likes: row.likes.map((l) => ({ userId: l.userId })),
    reposts: row.reposts.map((r) => ({ userId: r.userId })),
    bookmarks: row.bookmarks.map((b) => ({ userId: b.userId })),
  };
};

const serializeOne = (row: PostRow, ctx: SerializeContext): Post => {
  const post = serializeBase(row, ctx);
  if (row.quotedPostId) {
    if (row.quotedPost && !isPostHiddenFor(row.quotedPost, ctx.hiddenUserIds)) {
      // One level only: a quote inside a quote is reported by id, not embedded.
      post.quotedPost = serializeBase(row.quotedPost, ctx);
    } else {
      post.quoteUnavailable = true;
    }
  }
  return post;
};

/**
 * Serializes rows loaded with {@link postSelect}(viewerId), preserving order. One query for the
 * viewer's hidden users (quote sanitizing) and one Redis read for unflushed views.
 */
export async function serializePosts(
  viewerId: string,
  rows: readonly PostRow[],
  db: Db = prisma,
): Promise<Post[]> {
  if (rows.length === 0) return [];
  const ids = rows.flatMap((row) => (row.quotedPost ? [row.id, row.quotedPost.id] : [row.id]));
  const hasQuotes = rows.some((row) => row.quotedPostId);
  const [hiddenUserIds, pendingViews] = await Promise.all([
    hasQuotes ? getHiddenUserIds(viewerId, db) : Promise.resolve(new Set<string>()),
    getPendingViewCounts([...new Set(ids)]),
  ]);
  const ctx: SerializeContext = { hiddenUserIds, pendingViews };
  return rows.map((row) => serializeOne(row, ctx));
}

export async function serializePost(viewerId: string, row: PostRow, db: Db = prisma): Promise<Post> {
  const [post] = await serializePosts(viewerId, [row], db);
  return post;
}

/**
 * Loads posts by id with {@link postSelect} and serializes them in the order of `ids`
 * (ids that no longer exist are skipped). Callers have already applied visibility.
 */
export async function loadPostsByIds(viewerId: string, ids: readonly string[], db: Db = prisma): Promise<Post[]> {
  if (ids.length === 0) return [];
  const rows = await db.post.findMany({
    where: { id: { in: [...new Set(ids)] } },
    select: postSelect(viewerId),
  });
  const byId = new Map(rows.map((row) => [row.id, row]));
  const ordered = ids.map((id) => byId.get(id)).filter((row): row is PostRow => row !== undefined);
  const posts = await serializePosts(viewerId, ordered, db);
  return posts;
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
  repost: { id: string; createdAt: Date },
  repostedBy: PublicUserSummary,
): FeedItem => ({
  ...post,
  feedItemId: `repost:${repost.id}`,
  eventAt: repost.createdAt.toISOString(),
  repostedBy,
});

export { publicUserSummarySelect };
