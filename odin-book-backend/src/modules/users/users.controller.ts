import type { Request, Response } from "express";
import { Prisma } from "@prisma/client";
import cloudinary from "../../config/cloudinary.js";
import prisma from "../../db/prisma.js";
import { AppError } from "../../lib/AppError.js";
import logger from "../../lib/logger.js";
import { param } from "../../lib/params.js";
import { publishRealtimeEvent } from "../../lib/realtime.js";
import { uploadMediaFromBuffer } from "../../lib/upload.js";

const publicUserSelect = (viewerId: string) =>
  ({
    id: true,
    username: true,
    handler: true,
    avatar: true,
    about: true,
    createdAt: true,
    _count: {
      select: { followers: true, following: true, posts: true },
    },
    followers: {
      where: { followerId: viewerId },
      select: { followerId: true },
    },
  }) satisfies Prisma.UserSelect;

const visibleUsersWhere = (viewerId: string): Prisma.UserWhereInput => ({
  id: { not: viewerId },
  blockedByUsers: { none: { blockerId: viewerId } },
  blockedUsers: { none: { blockedUserId: viewerId } },
});

const normalizeSearchQuery = (query: string) =>
  query.trim().replace(/\s+/g, " ").replace(/^@+/, "");

const cleanHandlerForStorage = (raw: string) => raw.replace(/^@+/, "");

export const editProfile = async (req: Request, res: Response): Promise<void> => {
  const username = typeof req.body.username === "string" ? req.body.username : undefined;
  const about = typeof req.body.about === "string" ? req.body.about : undefined;

  const files = req.files as
    | { avatar?: Express.Multer.File[]; banner?: Express.Multer.File[] }
    | undefined;

  let avatarUrl: string | undefined;
  let avatarPublicId: string | undefined;
  let bannerUrl: string | undefined;
  let bannerPublicId: string | undefined;

  if (files?.avatar?.[0]) {
    const result = await uploadMediaFromBuffer(files.avatar[0], "social_media_profile");
    if (req.user.avatarPublicId) {
      try {
        await cloudinary.uploader.destroy(req.user.avatarPublicId);
      } catch (error) {
        logger.warn({ err: error }, "Failed to remove old avatar");
      }
    }
    avatarUrl = result.secure_url;
    avatarPublicId = result.public_id;
  }

  if (files?.banner?.[0]) {
    const result = await uploadMediaFromBuffer(files.banner[0], "social_media_profile");
    if (req.user.bannerPublicId) {
      try {
        await cloudinary.uploader.destroy(req.user.bannerPublicId);
      } catch (error) {
        logger.warn({ err: error }, "Failed to remove old banner");
      }
    }
    bannerUrl = result.secure_url;
    bannerPublicId = result.public_id;
  }

  const updated = await prisma.user.update({
    where: { id: req.user.id },
    data: {
      ...(username && username !== req.user.username ? { username } : {}),
      ...(about !== undefined && about !== req.user.about ? { about } : {}),
      ...(avatarUrl ? { avatar: avatarUrl, avatarPublicId } : {}),
      ...(bannerUrl ? { banner: bannerUrl, bannerPublicId } : {}),
    },
  });

  res.json(updated);
};

export const getAllUsers = async (req: Request, res: Response): Promise<void> => {
  const users = await prisma.user.findMany({
    where: visibleUsersWhere(req.user.id),
    select: publicUserSelect(req.user.id),
    orderBy: { createdAt: "desc" },
    take: 10,
  });
  res.json(users);
};

export const getNotifications = async (req: Request, res: Response): Promise<void> => {
  const cursor = typeof req.query.cursor === "string" ? req.query.cursor : undefined;
  const requestedLimit = Number(req.query.limit);
  const limit = Number.isFinite(requestedLimit)
    ? Math.min(Math.max(Math.trunc(requestedLimit), 1), 50)
    : 20;
  const type = req.query.type === "MENTION" ? "MENTION" : undefined;

  const [notifications, unreadNotification] = await Promise.all([
    prisma.notification.findMany({
      where: { userId: req.user.id, ...(type ? { type } : {}) },
      orderBy: [{ createdAt: "desc" }, { id: "desc" }],
      take: limit + 1,
      ...(cursor ? { cursor: { id: cursor }, skip: 1 } : {}),
      include: {
        actor: { select: { id: true, username: true, handler: true, avatar: true } },
        post: { select: { id: true, content: true } },
      },
    }),
    prisma.notification.findFirst({
      where: { userId: req.user.id, isRead: false },
      select: { id: true },
    }),
  ]);

  const hasMore = notifications.length > limit;
  const sliced = hasMore ? notifications.slice(0, limit) : notifications;
  const allRead = !unreadNotification;

  res.json({
    allRead,
    notifications: sliced,
    nextCursor: hasMore ? sliced.at(-1)?.id ?? null : null,
  });
};

export const markAllNotifications = async (req: Request, res: Response): Promise<void> => {
  await prisma.notification.updateMany({
    where: { userId: req.user.id },
    data: { isRead: true },
  });
  res.json({ success: true });
};

export const toggleFollow = async (req: Request, res: Response): Promise<void> => {
  const userId = param(req, "userId");

  if (userId === req.user.id) throw AppError.badRequest("You cannot follow yourself");

  const [targetUser, isBlocked, isFollowing] = await Promise.all([
    prisma.user.findUnique({
      where: { id: userId },
      select: { id: true, username: true, handler: true },
    }),
    prisma.block.findFirst({
      where: {
        OR: [
          { blockerId: req.user.id, blockedUserId: userId },
          { blockerId: userId, blockedUserId: req.user.id },
        ],
      },
    }),
    prisma.follows.findFirst({
      where: { followerId: req.user.id, followingId: userId },
    }),
  ]);

  if (!targetUser) throw AppError.notFound("User not found");
  if (isBlocked) throw AppError.forbidden("Following is unavailable for this user");

  if (isFollowing) {
    await prisma.follows.delete({
      where: { followerId_followingId: { followerId: req.user.id, followingId: userId } },
    });
    await prisma.notification.deleteMany({
      where: { userId, type: "FOLLOW", relatedUserId: req.user.id },
    });
    res.json({ success: true, following: false });
    return;
  }

  await prisma.follows.create({
    data: { followerId: req.user.id, followingId: userId },
  });

  const notification = await prisma.notification.create({
    data: {
      userId,
      type: "FOLLOW",
      content: `${req.user.username} followed you`,
      relatedUserId: req.user.id,
    },
  });

  await publishRealtimeEvent(userId, "notification", {
    notificationId: notification.id,
    type: notification.type,
  });

  res.json({ success: true, following: true });
};

export const searchUsers = async (req: Request, res: Response): Promise<void> => {
  const query = typeof req.query.query === "string" ? req.query.query : "";
  const normalizedQuery = normalizeSearchQuery(query);
  const limit = Math.min(Number(req.query.limit) || 10, 20);

  if (normalizedQuery.length < 2) {
    res.json({ users: [] });
    return;
  }

  try {
    const rawResults = await prisma.$queryRaw<Array<{ id: string }>>`
      WITH ranked_users AS (
        SELECT
          u."id",
          (
            ts_rank_cd(
              setweight(to_tsvector('simple', COALESCE(u."username", '')), 'A') ||
              setweight(to_tsvector('simple', COALESCE(u."handler", '')), 'A'),
              websearch_to_tsquery('simple', ${normalizedQuery})
            )
            + (
              GREATEST(
                similarity(COALESCE(u."username", ''), ${normalizedQuery}),
                similarity(COALESCE(u."handler", ''), ${normalizedQuery})
              ) * 2.5
            )
            + (
              (SELECT COUNT(*) FROM "Follows" f WHERE f."followingId" = u."id") * 0.02
            )
          ) AS score,
          u."createdAt"
        FROM "User" u
        LEFT JOIN "Block" viewer_block
          ON viewer_block."blockerId" = ${req.user.id}
          AND viewer_block."blockedUserId" = u."id"
        LEFT JOIN "Block" author_block
          ON author_block."blockerId" = u."id"
          AND author_block."blockedUserId" = ${req.user.id}
        WHERE u."id" <> ${req.user.id}
          AND viewer_block."blockedUserId" IS NULL
          AND author_block."blockedUserId" IS NULL
          AND (
            (
              setweight(to_tsvector('simple', COALESCE(u."username", '')), 'A') ||
              setweight(to_tsvector('simple', COALESCE(u."handler", '')), 'A')
            ) @@ websearch_to_tsquery('simple', ${normalizedQuery})
            OR similarity(COALESCE(u."username", ''), ${normalizedQuery}) > 0.12
            OR similarity(COALESCE(u."handler", ''), ${normalizedQuery}) > 0.12
          )
      )
      SELECT "id"
      FROM ranked_users
      ORDER BY score DESC, "createdAt" DESC, "id" DESC
      LIMIT ${limit}
    `;

    const orderedIds = rawResults.map((row) => row.id);
    if (orderedIds.length === 0) {
      res.json({ users: [] });
      return;
    }

    const users = await prisma.user.findMany({
      where: { id: { in: orderedIds } },
      select: publicUserSelect(req.user.id),
    });
    const usersById = new Map(users.map((user) => [user.id, user]));
    const ranked = orderedIds.map((id) => usersById.get(id)).filter(Boolean);
    res.json({ users: ranked });
  } catch (error) {
    logger.warn({ err: error }, "Full-text user search failed; using fallback");
    const users = await prisma.user.findMany({
      where: {
        ...visibleUsersWhere(req.user.id),
        OR: [
          { username: { contains: normalizedQuery, mode: "insensitive" } },
          { handler: { contains: normalizedQuery, mode: "insensitive" } },
        ],
      },
      select: publicUserSelect(req.user.id),
      orderBy: [{ followers: { _count: "desc" } }, { createdAt: "desc" }],
      take: limit,
    });
    res.json({ users, fallback: true });
  }
};

export const getSuggestedUsers = async (req: Request, res: Response): Promise<void> => {
  const limit = Math.min(Number(req.query.limit) || 5, 10);
  const users = await prisma.user.findMany({
    where: visibleUsersWhere(req.user.id),
    select: publicUserSelect(req.user.id),
    orderBy: [{ followers: { _count: "desc" } }, { createdAt: "desc" }],
    take: limit,
  });
  res.json({ users });
};

interface RelationshipArgs {
  req: Request;
  res: Response;
  relationName: string;
  relationModel: "mute" | "block";
  sourceKey: "muterId" | "blockerId";
  targetKey: "mutedUserId" | "blockedUserId";
  successMessage: string;
}

const toggleUserRelationship = async ({
  req,
  res,
  relationName,
  relationModel,
  sourceKey,
  targetKey,
}: RelationshipArgs) => {
  const userId = param(req, "userId");
  if (userId === req.user.id) throw AppError.badRequest(`You cannot ${relationName} yourself`);

  const model = prisma[relationModel] as unknown as {
    findUnique: (args: { where: Record<string, unknown> }) => Promise<unknown>;
    delete: (args: { where: Record<string, unknown> }) => Promise<unknown>;
    create: (args: { data: Record<string, unknown> }) => Promise<unknown>;
  };

  const compoundKey = `${sourceKey}_${targetKey}`;
  const existing = await model.findUnique({
    where: {
      [compoundKey]: {
        [sourceKey]: req.user.id,
        [targetKey]: userId,
      },
    },
  });

  if (existing) {
    await model.delete({
      where: {
        [compoundKey]: {
          [sourceKey]: req.user.id,
          [targetKey]: userId,
        },
      },
    });
    res.json({ success: true, active: false });
    return;
  }

  await model.create({
    data: { [sourceKey]: req.user.id, [targetKey]: userId },
  });

  if (relationModel === "block") {
    await prisma.follows.deleteMany({
      where: {
        OR: [
          { followerId: req.user.id, followingId: userId },
          { followerId: userId, followingId: req.user.id },
        ],
      },
    });
  }

  res.json({ success: true, active: true });
};

export const toggleMute = (req: Request, res: Response) =>
  toggleUserRelationship({
    req,
    res,
    relationName: "mute",
    relationModel: "mute",
    sourceKey: "muterId",
    targetKey: "mutedUserId",
    successMessage: "User muted",
  });

export const toggleBlock = (req: Request, res: Response) =>
  toggleUserRelationship({
    req,
    res,
    relationName: "block",
    relationModel: "block",
    sourceKey: "blockerId",
    targetKey: "blockedUserId",
    successMessage: "User blocked",
  });

export const reportUser = async (req: Request, res: Response): Promise<void> => {
  const userId = param(req, "userId");
  const reason = (req.body?.reason as string) || "User report";

  const report = await prisma.report.create({
    data: { reporterId: req.user.id, targetUserId: userId, reason },
  });

  res.status(201).json(report);
};

const buildRelationshipList = async (
  handler: string,
  viewerId: string,
  side: "followers" | "following",
  limit: number,
  cursor?: string,
) => {
  const target = await prisma.user.findUnique({
    where: { handler },
    select: { id: true },
  });

  if (!target) throw AppError.notFound("User not found");

  const where = side === "followers" ? { followingId: target.id } : { followerId: target.id };
  const userSelect = {
    id: true,
    username: true,
    handler: true,
    avatar: true,
    about: true,
    _count: { select: { followers: true, following: true } },
    followers: { where: { followerId: viewerId }, select: { followerId: true } },
  } as const;

  const rows = await prisma.follows.findMany({
    where,
    take: limit + 1,
    ...(cursor
      ? {
          cursor: {
            followerId_followingId:
              side === "followers"
                ? { followerId: cursor, followingId: target.id }
                : { followerId: target.id, followingId: cursor },
          },
          skip: 1,
        }
      : {}),
    include:
      side === "followers"
        ? { follower: { select: userSelect } }
        : { following: { select: userSelect } },
  });

  const hasMore = rows.length > limit;
  const sliced = hasMore ? rows.slice(0, limit) : rows;

  const users = sliced.map((row) =>
    side === "followers"
      ? (row as unknown as { follower: unknown }).follower
      : (row as unknown as { following: unknown }).following,
  );

  const lastRow = sliced.at(-1);
  const nextCursor = hasMore
    ? side === "followers"
      ? (lastRow as { followerId: string } | undefined)?.followerId ?? null
      : (lastRow as { followingId: string } | undefined)?.followingId ?? null
    : null;

  return { users, nextCursor };
};

export const getFollowers = async (req: Request, res: Response): Promise<void> => {
  const handler = param(req, "handler");
  const cursor = typeof req.query.cursor === "string" ? req.query.cursor : undefined;
  const limit = Math.min(Number(req.query.limit) || 20, 50);
  const data = await buildRelationshipList(handler, req.user.id, "followers", limit, cursor);
  res.json(data);
};

export const getFollowing = async (req: Request, res: Response): Promise<void> => {
  const handler = param(req, "handler");
  const cursor = typeof req.query.cursor === "string" ? req.query.cursor : undefined;
  const limit = Math.min(Number(req.query.limit) || 20, 50);
  const data = await buildRelationshipList(handler, req.user.id, "following", limit, cursor);
  res.json(data);
};
