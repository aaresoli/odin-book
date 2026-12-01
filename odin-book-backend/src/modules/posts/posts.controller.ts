import type { Request, Response } from "express";
import { Prisma } from "@prisma/client";
import { z } from "zod";
import { MAX_POST_LENGTH, type EditPostInput } from "../../../../shared/schemas/posts.js";
import cloudinary from "../../config/cloudinary.js";
import prisma from "../../db/prisma.js";
import { AppError } from "../../lib/AppError.js";
import logger from "../../lib/logger.js";
import { param } from "../../lib/params.js";
import { publishRealtimeEvent } from "../../lib/realtime.js";
import { getCommandClient } from "../../lib/redis.js";
import { uploadMediaFromBuffer } from "../../lib/upload.js";

const authorSelect = {
  id: true,
  username: true,
  avatar: true,
  handler: true,
  banner: true,
} as const;

const MIN_SEARCH_QUERY_LENGTH = 2;

// Legacy multipart create-post fields (gif as a URL string). Replaced by the
// shared createPostSchema v2 when W2-A moves post creation to JSON.
const legacyCreatePostSchema = z
  .object({
    content: z
      .string()
      .max(MAX_POST_LENGTH, `Posts cannot exceed ${MAX_POST_LENGTH} characters`)
      .optional(),
    parentId: z.string().uuid().optional(),
    quotedPostId: z.string().uuid().optional(),
    gif: z.string().url().optional(),
  })
  .refine(
    (value) =>
      (value.content && value.content.trim().length > 0) ||
      Boolean(value.quotedPostId) ||
      Boolean(value.gif),
    { message: "Posts must include content, media, or a quoted post" },
  );
const TRENDING_CACHE_TTL_SECONDS = 60;
const MAX_LIMIT = 50;
const SEARCH_CURSOR_PREFIX = "offset:";

const buildQuotedPostInclude = (userIds: string[]) =>
  ({
    author: { select: authorSelect },
    media: true,
    _count: {
      select: { likes: true, replies: true, reposts: true, bookmarks: true },
    },
    likes: { where: { userId: { in: userIds } }, select: { userId: true } },
    reposts: {
      where: { userId: { in: userIds } },
      select: { userId: true, user: { select: authorSelect } },
    },
    bookmarks: { where: { userId: { in: userIds } }, select: { userId: true } },
  }) satisfies Prisma.PostInclude;

const buildPostInclude = (userIds: string[]) =>
  ({
    author: { select: authorSelect },
    media: true,
    quotedPost: { include: buildQuotedPostInclude(userIds) },
    _count: {
      select: { likes: true, replies: true, reposts: true, bookmarks: true },
    },
    likes: { where: { userId: { in: userIds } }, select: { userId: true } },
    reposts: {
      where: { userId: { in: userIds } },
      select: { userId: true, user: { select: authorSelect } },
    },
    bookmarks: { where: { userId: { in: userIds } }, select: { userId: true } },
  }) satisfies Prisma.PostInclude;

const buildVisibilityWhere = (viewerId: string) => ({
  author: {
    blockedByUsers: { none: { blockerId: viewerId } },
    blockedUsers: { none: { blockedUserId: viewerId } },
    mutedByUsers: { none: { muterId: viewerId } },
  },
});

const buildCursorPagination = (cursor?: string, limit = 20) => ({
  take: limit + 1,
  ...(cursor ? { cursor: { id: cursor }, skip: 1 } : {}),
});

const withCursorResponse = <T extends { id: string }>(items: T[], limit: number) => {
  const hasMore = items.length > limit;
  const slicedItems = hasMore ? items.slice(0, limit) : items;
  return { items: slicedItems, nextCursor: hasMore ? slicedItems.at(-1)?.id ?? null : null };
};

const parseOffsetCursor = (cursor?: string) => {
  if (!cursor || !cursor.startsWith(SEARCH_CURSOR_PREFIX)) return 0;
  const offset = Number(cursor.slice(SEARCH_CURSOR_PREFIX.length));
  return Number.isFinite(offset) && offset >= 0 ? offset : 0;
};

const makeOffsetCursor = (offset: number) => `${SEARCH_CURSOR_PREFIX}${offset}`;

const normalizeSearchQuery = (query: string) =>
  query.trim().replace(/\s+/g, " ").replace(/^[@#]+/, "");

interface FeedPost {
  id: string;
  authorId: string;
  createdAt: Date;
  media: { length: number }[] | { length: number };
  quotedPostId: string | null;
  _count: { likes: number; replies: number; reposts: number; bookmarks: number };
}

const scoreFeedPost = (
  post: FeedPost,
  viewerId: string,
  followingIdsSet: Set<string>,
) => {
  const ageInHours = Math.max(
    0,
    (Date.now() - new Date(post.createdAt).getTime()) / (1000 * 60 * 60),
  );

  let score = 0;
  if (post.authorId === viewerId) score += 40;
  if (followingIdsSet.has(post.authorId)) score += 30;
  score += post._count.likes * 3;
  score += post._count.reposts * 4;
  score += post._count.replies * 2;
  score += post._count.bookmarks * 2;
  const mediaCount = Array.isArray(post.media) ? post.media.length : 0;
  if (mediaCount > 0) score += 6;
  if (post.quotedPostId) score += 4;
  return score - ageInHours * 1.5;
};

const sortPostsByScore = <T extends { createdAt: Date; id: string }>(
  posts: T[],
  getScore: (post: T) => number,
) =>
  [...posts].sort((left, right) => {
    const diff = getScore(right) - getScore(left);
    if (diff !== 0) return diff;
    const dateDiff = new Date(right.createdAt).getTime() - new Date(left.createdAt).getTime();
    if (dateDiff !== 0) return dateDiff;
    return right.id.localeCompare(left.id);
  });

const mapPostsById = <T extends { id: string }>(posts: T[], orderedIds: string[]) => {
  const byId = new Map(posts.map((post) => [post.id, post]));
  return orderedIds.map((id) => byId.get(id)).filter(Boolean) as T[];
};

const postSearchDocumentSql = Prisma.raw(`
  setweight(to_tsvector('simple', COALESCE(p."content", '')), 'A') ||
  setweight(to_tsvector('simple', COALESCE(u."username", '')), 'B') ||
  setweight(to_tsvector('simple', COALESCE(u."handler", '')), 'A')
`);

const buildSearchScoreSql = (normalizedQuery: string) => Prisma.sql`
  (
    ts_rank_cd(${postSearchDocumentSql}, websearch_to_tsquery('simple', ${normalizedQuery}))
    + (
      GREATEST(
        similarity(COALESCE(p."content", ''), ${normalizedQuery}),
        similarity(COALESCE(u."username", ''), ${normalizedQuery}),
        similarity(COALESCE(u."handler", ''), ${normalizedQuery})
      ) * 2
    )
    + (
      COALESCE(post_metrics."likesCount", 0) * 0.015
      + COALESCE(post_metrics."repostsCount", 0) * 0.03
      + COALESCE(post_metrics."repliesCount", 0) * 0.01
      + COALESCE(post_metrics."bookmarksCount", 0) * 0.015
    )
    - (
      GREATEST(0, EXTRACT(EPOCH FROM (NOW() - p."createdAt")) / 3600) * 0.002
    )
  )
`;

const normalizeMediaPayload = async (req: Request) => {
  const payload: Array<{ url: string; type: "IMAGE" | "VIDEO" | "GIF"; urlPublicId: string | null }> = [];

  if (req.body.media) {
    const rawMedia = Array.isArray(req.body.media)
      ? req.body.media
      : JSON.parse(req.body.media as string);

    for (const mediaItem of rawMedia) {
      if (!mediaItem?.url) continue;
      payload.push({
        url: mediaItem.url,
        type: (mediaItem.type as "IMAGE" | "VIDEO" | "GIF") || "IMAGE",
        urlPublicId: mediaItem.urlPublicId || null,
      });
    }
  }

  if (Array.isArray(req.files) && req.files.length > 0) {
    for (const file of req.files as Express.Multer.File[]) {
      const uploadResult = await uploadMediaFromBuffer(file, "social_media");
      payload.push({
        url: uploadResult.secure_url,
        type: file.mimetype.startsWith("video/") ? "VIDEO" : "IMAGE",
        urlPublicId: uploadResult.public_id,
      });
    }
  }

  if (req.body.gif) {
    payload.push({ url: req.body.gif, type: "GIF", urlPublicId: null });
  }

  return payload;
};

const getFollowingIds = async (userId: string) => {
  const follows = await prisma.follows.findMany({
    where: { followerId: userId },
    select: { followingId: true },
  });
  return follows.map((follow) => follow.followingId);
};

interface FeedWhereArgs {
  viewerId: string;
  feedType: "for-you" | "following";
  authorId?: string;
}

const getFeedWhere = async ({ viewerId, feedType, authorId }: FeedWhereArgs) => {
  const baseWhere: Prisma.PostWhereInput = {
    parentId: null,
    ...buildVisibilityWhere(viewerId),
  };

  if (authorId) return { ...baseWhere, authorId };

  if (feedType === "following") {
    const followingIds = await getFollowingIds(viewerId);
    const visibleFollowingIds = [...new Set([viewerId, ...followingIds])];

    return {
      ...baseWhere,
      OR: [
        { authorId: { in: visibleFollowingIds } },
        { reposts: { some: { userId: { in: visibleFollowingIds } } } },
      ],
    };
  }

  return baseWhere;
};

interface HashtagPost {
  content: string | null;
  authorId: string;
  createdAt: Date;
}

const getTrendingTopicsFromPosts = (posts: HashtagPost[]) => {
  const hashtagMap = new Map<string, { tag: string; count: number; score: number; authors: Set<string> }>();

  for (const post of posts) {
    const matches = post.content?.match(/#[a-z0-9_]+/gi) || [];
    const ageInHours = Math.max(
      0,
      (Date.now() - new Date(post.createdAt).getTime()) / (1000 * 60 * 60),
    );
    const recencyWeight = Math.max(1, 24 - ageInHours / 2);

    for (const hashtag of matches) {
      const normalized = hashtag.toLowerCase();
      const existing = hashtagMap.get(normalized) || {
        tag: normalized,
        count: 0,
        score: 0,
        authors: new Set<string>(),
      };
      existing.count += 1;
      existing.score += recencyWeight;
      existing.authors.add(post.authorId);
      hashtagMap.set(normalized, existing);
    }
  }

  return Array.from(hashtagMap.values())
    .sort((a, b) => b.score + b.authors.size * 2 - (a.score + a.authors.size * 2))
    .slice(0, 10)
    .map((topic) => ({ tag: topic.tag, count: topic.count }));
};

const handleMentions = async (post: { id: string; content: string | null }, author: { id: string; username: string }) => {
  if (!post.content) return;

  const matches = post.content.match(/@([a-zA-Z0-9_]{2,15})/g) || [];
  const uniqueHandles = [...new Set(matches.map((m) => m.slice(1).toLowerCase()))];

  if (uniqueHandles.length === 0) return;

  const mentionedUsers = await prisma.user.findMany({
    where: { handler: { in: uniqueHandles, mode: "insensitive" } },
    select: { id: true },
  });

  await Promise.all(
    mentionedUsers
      .filter((u) => u.id !== author.id)
      .map(async (user) => {
        const notification = await prisma.notification.create({
          data: {
            userId: user.id,
            type: "MENTION",
            content: `${author.username} mentioned you in a post`,
            relatedUserId: author.id,
            postId: post.id,
          },
        });
        await publishRealtimeEvent(user.id, "notification", {
          notificationId: notification.id,
          type: "MENTION",
        });
      }),
  );
};

export const getHomePosts = async (req: Request, res: Response): Promise<void> => {
  const cursor = typeof req.query.cursor === "string" ? req.query.cursor : undefined;
  const limit = Math.min(Number(req.query.limit) || 20, MAX_LIMIT);
  const userId = typeof req.query.userId === "string" ? req.query.userId : undefined;
  const feedType =
    (req.query.feedType as "for-you" | "following" | undefined) || "for-you";

  const candidateLimit = feedType === "for-you" && !userId ? limit * 3 : limit;
  const where = await getFeedWhere({ viewerId: req.user.id, feedType, authorId: userId });

  const posts = await prisma.post.findMany({
    where,
    orderBy: [{ createdAt: "desc" }, { id: "desc" }],
    ...buildCursorPagination(cursor, candidateLimit),
    include: buildPostInclude([req.user.id]),
  });

  let items = posts;
  let nextCursor: string | null = null;

  if (feedType === "for-you" && !userId) {
    const followingIds = await getFollowingIds(req.user.id);
    const followingIdsSet = new Set(followingIds);
    items = sortPostsByScore(items, (post) => scoreFeedPost(post as unknown as FeedPost, req.user.id, followingIdsSet));
    const rankedItems = items.slice(0, limit);
    nextCursor =
      posts.length > candidateLimit ? posts[candidateLimit - 1]?.id ?? null : null;
    items = rankedItems;
  } else {
    const response = withCursorResponse(posts, limit);
    items = response.items;
    nextCursor = response.nextCursor;
  }

  res.json({ posts: items, nextCursor, feedType });
};

export const getBookmarksFeed = async (req: Request, res: Response): Promise<void> => {
  const cursor = typeof req.query.cursor === "string" ? req.query.cursor : undefined;
  const limit = Math.min(Number(req.query.limit) || 20, MAX_LIMIT);
  const query = typeof req.query.query === "string" ? req.query.query : "";

  const posts = await prisma.post.findMany({
    where: {
      parentId: null,
      bookmarks: { some: { userId: req.user.id } },
      ...(query ? { content: { contains: query, mode: "insensitive" } } : {}),
    },
    orderBy: [{ createdAt: "desc" }, { id: "desc" }],
    ...buildCursorPagination(cursor, limit),
    include: buildPostInclude([req.user.id]),
  });

  const { items, nextCursor } = withCursorResponse(posts, limit);
  res.json({ posts: items, nextCursor });
};

export const getPostById = async (req: Request, res: Response): Promise<void> => {
  const postId = param(req, "postId");
  const post = await prisma.post.findFirst({
    where: { id: postId, ...buildVisibilityWhere(req.user.id) },
    include: buildPostInclude([req.user.id]),
  });

  if (!post) throw AppError.notFound("Post not found");

  void incrementViewCount(postId);

  res.json(post);
};

const incrementViewCount = async (postId: string): Promise<void> => {
  try {
    const client = await getCommandClient();
    if (!client) return;
    await client.hIncrBy("post:views:pending", postId, 1);
  } catch (error) {
    logger.warn({ err: error }, "Failed to increment view count");
  }
};

export const searchPosts = async (req: Request, res: Response): Promise<void> => {
  const query = typeof req.query.query === "string" ? req.query.query : "";
  const cursor = typeof req.query.cursor === "string" ? req.query.cursor : undefined;
  const limit = Math.min(Number(req.query.limit) || 20, MAX_LIMIT);
  const normalizedQuery = normalizeSearchQuery(query);

  if (normalizedQuery.length < MIN_SEARCH_QUERY_LENGTH) {
    res.json({ posts: [], nextCursor: null });
    return;
  }

  const offset = parseOffsetCursor(cursor);

  try {
    const rawResults = await prisma.$queryRaw<Array<{ id: string; score: number }>>`
      WITH ranked_posts AS (
        SELECT
          p."id",
          ${buildSearchScoreSql(normalizedQuery)} AS score,
          p."createdAt"
        FROM "Post" p
        INNER JOIN "User" u ON u."id" = p."authorId"
        LEFT JOIN "Block" viewer_block
          ON viewer_block."blockerId" = ${req.user.id}
          AND viewer_block."blockedUserId" = p."authorId"
        LEFT JOIN "Block" author_block
          ON author_block."blockerId" = p."authorId"
          AND author_block."blockedUserId" = ${req.user.id}
        LEFT JOIN "Mute" viewer_mute
          ON viewer_mute."muterId" = ${req.user.id}
          AND viewer_mute."mutedUserId" = p."authorId"
        LEFT JOIN LATERAL (
          SELECT
            (SELECT COUNT(*) FROM "Like" l WHERE l."postId" = p."id") AS "likesCount",
            (SELECT COUNT(*) FROM "Repost" r WHERE r."postId" = p."id") AS "repostsCount",
            (SELECT COUNT(*) FROM "Bookmark" b WHERE b."postId" = p."id") AS "bookmarksCount",
            (SELECT COUNT(*) FROM "Post" replies WHERE replies."parentId" = p."id") AS "repliesCount"
        ) post_metrics ON true
        WHERE p."parentId" IS NULL
          AND viewer_block."blockedUserId" IS NULL
          AND author_block."blockedUserId" IS NULL
          AND viewer_mute."mutedUserId" IS NULL
          AND (
            ${postSearchDocumentSql} @@ websearch_to_tsquery('simple', ${normalizedQuery})
            OR similarity(COALESCE(p."content", ''), ${normalizedQuery}) > 0.08
            OR similarity(COALESCE(u."username", ''), ${normalizedQuery}) > 0.12
            OR similarity(COALESCE(u."handler", ''), ${normalizedQuery}) > 0.12
          )
      )
      SELECT "id", score
      FROM ranked_posts
      ORDER BY score DESC, "createdAt" DESC, "id" DESC
      LIMIT ${limit + 1}
      OFFSET ${offset}
    `;

    const orderedIds = rawResults.slice(0, limit).map((row) => row.id);
    const nextCursor = rawResults.length > limit ? makeOffsetCursor(offset + limit) : null;

    if (orderedIds.length === 0) {
      res.json({ posts: [], nextCursor });
      return;
    }

    const posts = await prisma.post.findMany({
      where: { id: { in: orderedIds } },
      include: buildPostInclude([req.user.id]),
    });

    const items = mapPostsById(posts, orderedIds);
    res.json({ posts: items, nextCursor });
  } catch (error) {
    logger.warn({ err: error }, "Full-text post search failed; using fallback");

    const posts = await prisma.post.findMany({
      where: {
        parentId: null,
        ...buildVisibilityWhere(req.user.id),
        OR: [
          { content: { contains: normalizedQuery, mode: "insensitive" } },
          { author: { username: { contains: normalizedQuery, mode: "insensitive" } } },
          { author: { handler: { contains: normalizedQuery, mode: "insensitive" } } },
        ],
      },
      orderBy: [{ createdAt: "desc" }, { id: "desc" }],
      ...buildCursorPagination(cursor, limit),
      include: buildPostInclude([req.user.id]),
    });

    const { items, nextCursor } = withCursorResponse(posts, limit);
    res.json({ posts: items, nextCursor, fallback: true });
  }
};

export const getHashtagPosts = async (req: Request, res: Response): Promise<void> => {
  const rawTag = param(req, "tag").toLowerCase();
  const tag = rawTag.startsWith("#") ? rawTag : `#${rawTag}`;
  const cursor = typeof req.query.cursor === "string" ? req.query.cursor : undefined;
  const limit = Math.min(Number(req.query.limit) || 20, MAX_LIMIT);

  const posts = await prisma.post.findMany({
    where: {
      parentId: null,
      ...buildVisibilityWhere(req.user.id),
      content: { contains: tag, mode: "insensitive" },
    },
    orderBy: [{ createdAt: "desc" }, { id: "desc" }],
    ...buildCursorPagination(cursor, limit),
    include: buildPostInclude([req.user.id]),
  });

  const { items, nextCursor } = withCursorResponse(posts, limit);
  res.json({ tag, posts: items, nextCursor });
};

export const getTrendingTopics = async (req: Request, res: Response): Promise<void> => {
  const cacheKey = `trends:user:${req.user.id}`;

  try {
    const client = await getCommandClient();
    if (client) {
      const cached = await client.get(cacheKey);
      if (cached) {
        res.json({ topics: JSON.parse(cached), cached: true });
        return;
      }
    }
  } catch (error) {
    logger.warn({ err: error }, "Trending cache read failed");
  }

  const posts = await prisma.post.findMany({
    where: {
      parentId: null,
      createdAt: { gte: new Date(Date.now() - 1000 * 60 * 60 * 24 * 7) },
      ...buildVisibilityWhere(req.user.id),
    },
    select: { content: true, authorId: true, createdAt: true },
    take: 200,
    orderBy: { createdAt: "desc" },
  });

  const topics = getTrendingTopicsFromPosts(posts);

  try {
    const client = await getCommandClient();
    if (client) {
      await client.set(cacheKey, JSON.stringify(topics), {
        EX: TRENDING_CACHE_TTL_SECONDS,
      });
    }
  } catch (error) {
    logger.warn({ err: error }, "Trending cache write failed");
  }

  res.json({ topics });
};

export const createPost = async (req: Request, res: Response): Promise<void> => {
  const parsed = legacyCreatePostSchema.safeParse({
    content: req.body.content,
    parentId: req.body.parentId || undefined,
    quotedPostId: req.body.quotedPostId || undefined,
    gif: req.body.gif || undefined,
  });

  if (!parsed.success && !(req.files as Express.Multer.File[] | undefined)?.length) {
    throw AppError.badRequest(
      parsed.error.issues[0]?.message || "Posts require content, media, or a quoted post",
    );
  }

  const content: string | undefined = parsed.success ? parsed.data.content : req.body.content;
  const parentId: string | undefined = parsed.success ? parsed.data.parentId : req.body.parentId;
  const quotedPostId: string | undefined = parsed.success
    ? parsed.data.quotedPostId
    : req.body.quotedPostId;
  const authorId = req.user.id;

  const mediaItems = await normalizeMediaPayload(req);

  if (!content?.trim() && mediaItems.length === 0 && !quotedPostId) {
    throw AppError.badRequest("Content, media, or a quoted post is required");
  }

  const [parentPost, quotedPost] = await Promise.all([
    parentId
      ? prisma.post.findUnique({
          where: { id: parentId },
          select: { id: true, authorId: true },
        })
      : null,
    quotedPostId
      ? prisma.post.findUnique({ where: { id: quotedPostId }, select: { id: true } })
      : null,
  ]);

  if (parentId && !parentPost) throw AppError.notFound("Parent post not found");
  if (quotedPostId && !quotedPost) throw AppError.notFound("Quoted post not found");

  const post = await prisma.post.create({
    data: {
      content: content?.trim() || null,
      authorId,
      parentId: parentPost?.id,
      quotedPostId: quotedPost?.id,
      media: mediaItems.length > 0 ? { create: mediaItems } : undefined,
    },
    include: buildPostInclude([req.user.id]),
  });

  if (parentPost && parentPost.authorId !== req.user.id) {
    const notification = await prisma.notification.create({
      data: {
        userId: parentPost.authorId,
        type: "REPLY",
        content: `${req.user.username} replied to your post`,
        relatedUserId: req.user.id,
        postId: post.id,
      },
    });
    await publishRealtimeEvent(parentPost.authorId, "notification", {
      notificationId: notification.id,
      type: "REPLY",
    });
  }

  await handleMentions({ id: post.id, content: post.content }, {
    id: req.user.id,
    username: req.user.username,
  });

  res.status(201).json(post);
};

export const likePost = async (req: Request, res: Response): Promise<void> => {
  const postId = param(req, "postId");
  const userId = req.user.id;

  const post = await prisma.post.findUnique({
    where: { id: postId },
    select: { authorId: true },
  });

  if (!post) throw AppError.notFound("Post not found");

  await prisma.$transaction(async (tx) => {
    const existing = await tx.like.findUnique({
      where: { userId_postId: { userId, postId } },
    });

    if (existing) {
      await tx.like.delete({ where: { userId_postId: { userId, postId } } });
      await tx.notification.deleteMany({
        where: { userId: post.authorId, type: "LIKE", relatedUserId: userId, postId },
      });
      return;
    }

    await tx.like.create({ data: { userId, postId } });

    if (post.authorId !== userId) {
      const notification = await tx.notification.create({
        data: {
          userId: post.authorId,
          type: "LIKE",
          content: `${req.user.username} liked your post`,
          relatedUserId: userId,
          postId,
        },
      });
      await publishRealtimeEvent(post.authorId, "notification", {
        notificationId: notification.id,
        type: notification.type,
      });
    }
  });

  res.json({ success: true });
};

export const bookmarkPost = async (req: Request, res: Response): Promise<void> => {
  const postId = param(req, "postId");
  const userId = req.user.id;

  await prisma.$transaction(async (tx) => {
    const existing = await tx.bookmark.findUnique({
      where: { userId_postId: { userId, postId } },
    });

    if (existing) {
      await tx.bookmark.delete({ where: { userId_postId: { userId, postId } } });
      return;
    }

    await tx.bookmark.create({ data: { userId, postId } });
  });

  res.json({ success: true });
};

export const repostPost = async (req: Request, res: Response): Promise<void> => {
  const postId = param(req, "postId");
  const userId = req.user.id;

  const post = await prisma.post.findUnique({
    where: { id: postId },
    select: { authorId: true },
  });

  if (!post) throw AppError.notFound("Post not found");

  await prisma.$transaction(async (tx) => {
    const existing = await tx.repost.findUnique({
      where: { userId_postId: { userId, postId } },
    });

    if (existing) {
      await tx.repost.delete({ where: { id: existing.id } });
      await tx.notification.deleteMany({
        where: { userId: post.authorId, type: "REPOST", relatedUserId: userId, postId },
      });
      return;
    }

    await tx.repost.create({ data: { userId, postId } });

    if (post.authorId !== userId) {
      const notification = await tx.notification.create({
        data: {
          userId: post.authorId,
          type: "REPOST",
          content: `${req.user.username} reposted your post`,
          relatedUserId: userId,
          postId,
        },
      });
      await publishRealtimeEvent(post.authorId, "notification", {
        notificationId: notification.id,
        type: notification.type,
      });
    }
  });

  res.json({ success: true });
};

export const editPost = async (req: Request, res: Response): Promise<void> => {
  const postId = param(req, "postId");
  const { content } = req.body as EditPostInput;

  const existing = await prisma.post.findFirst({
    where: { id: postId, authorId: req.user.id },
    include: { media: true },
  });

  if (!existing) throw AppError.notFound("Post not found or you don't own it");

  if (!content && existing.media.length === 0 && !existing.quotedPostId) {
    throw AppError.badRequest("Content is required when the post has no media or quote");
  }

  const post = await prisma.post.update({
    where: { id: postId },
    data: { content: content || null },
    include: buildPostInclude([req.user.id]),
  });

  res.json(post);
};

export const deletePost = async (req: Request, res: Response): Promise<void> => {
  const postId = param(req, "postId");

  const post = await prisma.post.findFirst({
    where: { id: postId, authorId: req.user.id },
    include: { media: true },
  });

  if (!post) throw AppError.notFound("Post not found or you don't own it");

  await prisma.post.deleteMany({ where: { parentId: post.id } });

  for (const media of post.media) {
    if (!media.urlPublicId) continue;
    try {
      await cloudinary.uploader.destroy(media.urlPublicId, {
        resource_type: media.type === "VIDEO" ? "video" : "image",
      });
    } catch (error) {
      logger.warn({ err: error, mediaId: media.id }, "Cloudinary delete failed");
    }
  }

  await prisma.post.delete({ where: { id: postId } });
  res.json({ success: true });
};

export const getPostReplies = async (req: Request, res: Response): Promise<void> => {
  const cursor = typeof req.query.cursor === "string" ? req.query.cursor : undefined;
  const limit = Math.min(Number(req.query.limit) || 10, MAX_LIMIT);
  const postId = param(req, "postId");

  const parentPost = await prisma.post.findFirst({
    where: { id: postId, ...buildVisibilityWhere(req.user.id) },
    include: buildPostInclude([req.user.id]),
  });

  if (!parentPost) throw AppError.notFound("Post not found");

  const posts = await prisma.post.findMany({
    where: { parentId: postId, ...buildVisibilityWhere(req.user.id) },
    orderBy: [{ createdAt: "desc" }, { id: "desc" }],
    ...buildCursorPagination(cursor, limit),
    include: buildPostInclude([req.user.id]),
  });

  const { items, nextCursor } = withCursorResponse(posts, limit);
  res.json({ parentPost, posts: items, nextCursor });
};

const buildProfileWhere = (
  viewerId: string,
  profileUserId: string,
  tab: "posts" | "replies" | "media" | "likes",
): Prisma.PostWhereInput => {
  const visibility = buildVisibilityWhere(viewerId);

  if (tab === "replies") {
    return { authorId: profileUserId, parentId: { not: null }, ...visibility };
  }

  if (tab === "media") {
    return {
      authorId: profileUserId,
      parentId: null,
      media: { some: {} },
      ...visibility,
    };
  }

  if (tab === "likes") {
    return {
      parentId: null,
      likes: { some: { userId: profileUserId } },
      ...visibility,
    };
  }

  return {
    parentId: null,
    OR: [{ authorId: profileUserId }, { reposts: { some: { userId: profileUserId } } }],
    ...visibility,
  };
};

export const getUserPostsAndReposts = async (req: Request, res: Response): Promise<void> => {
  const handler = param(req, "handler");
  const cursor = typeof req.query.cursor === "string" ? req.query.cursor : undefined;
  const limit = Math.min(Number(req.query.limit) || 20, MAX_LIMIT);
  const tab = (req.query.tab as "posts" | "replies" | "media" | "likes" | undefined) || "posts";

  const user = await prisma.user.findUnique({
    where: { handler },
    select: {
      id: true,
      username: true,
      about: true,
      handler: true,
      createdAt: true,
      avatar: true,
      banner: true,
      _count: { select: { followers: true, following: true, posts: true } },
      followers: { where: { followerId: req.user.id } },
      following: { where: { followingId: req.user.id } },
    },
  });

  if (!user) throw AppError.notFound("User not found");

  const where = buildProfileWhere(req.user.id, user.id, tab);
  const viewerIds = [req.user.id, user.id];

  const posts = await prisma.post.findMany({
    where,
    orderBy: [{ createdAt: "desc" }, { id: "desc" }],
    ...buildCursorPagination(cursor, limit),
    include: buildPostInclude(viewerIds),
  });

  const { items, nextCursor } = withCursorResponse(posts, limit);
  res.json({ user, posts: items, nextCursor, tab });
};

export const reportPost = async (req: Request, res: Response): Promise<void> => {
  const postId = param(req, "postId");
  const reason = (req.body?.reason as string) || "Post report";

  // One report per (reporter, post): repeated reports are idempotent.
  const report = await prisma.report.upsert({
    where: { reporterId_postId: { reporterId: req.user.id, postId } },
    create: { reporterId: req.user.id, postId, reason },
    update: {},
  });

  res.status(201).json(report);
};

const interactingUsersHandler =
  (type: "likes" | "reposts" | "bookmarks") =>
  async (req: Request, res: Response): Promise<void> => {
    const postId = param(req, "postId");
    const limit = Math.min(Number(req.query.limit) || 20, MAX_LIMIT);
    const cursor = typeof req.query.cursor === "string" ? req.query.cursor : undefined;

    const post = await prisma.post.findUnique({ where: { id: postId }, select: { id: true } });
    if (!post) throw AppError.notFound("Post not found");

    const userSelect = {
      id: true,
      username: true,
      handler: true,
      avatar: true,
      about: true,
      _count: { select: { followers: true, following: true } },
      followers: { where: { followerId: req.user.id }, select: { followerId: true } },
    } as const;

    if (type === "likes") {
      const rows = await prisma.like.findMany({
        where: { postId },
        take: limit + 1,
        ...(cursor ? { cursor: { userId_postId: { userId: cursor, postId } }, skip: 1 } : {}),
        include: { user: { select: userSelect } },
      });
      const hasMore = rows.length > limit;
      const sliced = hasMore ? rows.slice(0, limit) : rows;
      res.json({
        users: sliced.map((row) => row.user),
        nextCursor: hasMore ? sliced.at(-1)?.userId ?? null : null,
      });
      return;
    }

    if (type === "reposts") {
      const rows = await prisma.repost.findMany({
        where: { postId },
        orderBy: { createdAt: "desc" },
        take: limit + 1,
        ...(cursor ? { cursor: { id: cursor }, skip: 1 } : {}),
        include: { user: { select: userSelect } },
      });
      const hasMore = rows.length > limit;
      const sliced = hasMore ? rows.slice(0, limit) : rows;
      res.json({
        users: sliced.map((row) => row.user),
        nextCursor: hasMore ? sliced.at(-1)?.id ?? null : null,
      });
      return;
    }

    const rows = await prisma.bookmark.findMany({
      where: { postId },
      orderBy: { createdAt: "desc" },
      take: limit + 1,
      ...(cursor ? { cursor: { userId_postId: { userId: cursor, postId } }, skip: 1 } : {}),
      include: { user: { select: userSelect } },
    });
    const hasMore = rows.length > limit;
    const sliced = hasMore ? rows.slice(0, limit) : rows;
    res.json({
      users: sliced.map((row) => row.user),
      nextCursor: hasMore ? sliced.at(-1)?.userId ?? null : null,
    });
  };

export const getPostLikers = interactingUsersHandler("likes");
export const getPostReposters = interactingUsersHandler("reposts");
export const getPostBookmarkers = interactingUsersHandler("bookmarks");
