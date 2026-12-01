/**
 * User serializers shared by the posts, users, notifications and messages
 * modules (API contract v2, PLAN.md §3).
 *
 * - Selects are minimal and never include `email`, `password` or public ids.
 * - Follower/following counts come from targeted, indexed `groupBy` queries
 *   instead of Prisma `_count` (which aggregates whole tables; BE-04).
 * - Viewer relationships are batched (4 queries per list, not per row).
 *
 * Usage:
 *   const rows = await prisma.user.findMany({ where, select: userListItemSelect });
 *   res.json({ users: await toUserListItems(req.user.id, rows), nextCursor });
 *
 *   const author = await prisma.user.findUnique({ where: { id }, select: publicUserSummarySelect });
 *   toPublicUserSummary(author);
 *
 *   res.json(await getProfileUserByHandler(req.user.id, handle)); // 404 when missing
 */
import type { Prisma } from "@prisma/client";
import type {
  ProfileUser,
  PublicUserSummary,
  UserListItem,
} from "../../../../shared/types.js";
import prisma from "../../db/prisma.js";
import { AppError } from "../AppError.js";
import { getRelationship, getRelationships, type Db } from "../relationships.js";

export const publicUserSummarySelect = {
  id: true,
  username: true,
  handler: true,
  avatar: true,
} satisfies Prisma.UserSelect;

export type PublicUserSummaryRow = Prisma.UserGetPayload<{
  select: typeof publicUserSummarySelect;
}>;

export const toPublicUserSummary = (row: PublicUserSummaryRow): PublicUserSummary => ({
  id: row.id,
  username: row.username,
  handler: row.handler,
  avatar: row.avatar,
});

export const userListItemSelect = {
  ...publicUserSummarySelect,
  about: true,
} satisfies Prisma.UserSelect;

export type UserListItemRow = Prisma.UserGetPayload<{ select: typeof userListItemSelect }>;

export const profileUserSelect = {
  ...publicUserSummarySelect,
  banner: true,
  about: true,
  createdAt: true,
} satisfies Prisma.UserSelect;

export type ProfileUserRow = Prisma.UserGetPayload<{ select: typeof profileUserSelect }>;

export interface FollowCounts {
  followers: number;
  following: number;
}

/** Follower/following counts for each id (missing ids → zeros). 2 indexed queries. */
export async function getFollowCounts(
  userIds: readonly string[],
  db: Db = prisma,
): Promise<Map<string, FollowCounts>> {
  const ids = [...new Set(userIds)];
  const counts = new Map<string, FollowCounts>(ids.map((id) => [id, { followers: 0, following: 0 }]));
  if (ids.length === 0) return counts;

  const [followers, following] = await Promise.all([
    db.follows.groupBy({
      by: ["followingId"],
      where: { followingId: { in: ids } },
      _count: { _all: true },
    }),
    db.follows.groupBy({
      by: ["followerId"],
      where: { followerId: { in: ids } },
      _count: { _all: true },
    }),
  ]);

  for (const row of followers) {
    const entry = counts.get(row.followingId);
    if (entry) entry.followers = row._count._all;
  }
  for (const row of following) {
    const entry = counts.get(row.followerId);
    if (entry) entry.following = row._count._all;
  }
  return counts;
}

/** Number of live (non-deleted) top-level posts authored by the user. */
export const countTopLevelPosts = (userId: string, db: Db = prisma): Promise<number> =>
  db.post.count({ where: { authorId: userId, parentId: null, deletedAt: null } });

/**
 * Serializes rows selected with {@link userListItemSelect} into `UserListItem`s,
 * preserving the input order. Includes the legacy viewer-only `followers` array.
 */
export async function toUserListItems(
  viewerId: string,
  rows: readonly UserListItemRow[],
  db: Db = prisma,
): Promise<UserListItem[]> {
  if (rows.length === 0) return [];
  const ids = rows.map((row) => row.id);
  const [counts, relationships] = await Promise.all([
    getFollowCounts(ids, db),
    getRelationships(viewerId, ids, db),
  ]);

  return rows.map((row) => {
    const relationship = relationships.get(row.id);
    const following = relationship?.following ?? false;
    return {
      ...toPublicUserSummary(row),
      about: row.about,
      _count: counts.get(row.id) ?? { followers: 0, following: 0 },
      relationship: { following, followedBy: relationship?.followedBy ?? false },
      followers: following ? [{ followerId: viewerId }] : [],
    };
  });
}

/**
 * Serializes a row selected with {@link profileUserSelect} into a `ProfileUser`
 * (counts + full viewer relationship + legacy viewer-only arrays).
 * Callers decide what to hide when `relationship.blocking`/`blockedBy` is set.
 */
export async function toProfileUser(
  viewerId: string,
  row: ProfileUserRow,
  db: Db = prisma,
): Promise<ProfileUser> {
  const [counts, relationship, posts] = await Promise.all([
    getFollowCounts([row.id], db),
    getRelationship(viewerId, row.id, db),
    countTopLevelPosts(row.id, db),
  ]);
  const follow = counts.get(row.id) ?? { followers: 0, following: 0 };

  return {
    ...toPublicUserSummary(row),
    banner: row.banner,
    about: row.about,
    createdAt: row.createdAt.toISOString(),
    _count: { followers: follow.followers, following: follow.following, posts },
    relationship,
    followers: relationship.following ? [{ followerId: viewerId }] : [],
    following: relationship.followedBy ? [{ followingId: viewerId }] : [],
  };
}

/** Loads a profile by handle (case-insensitive via citext). 404 when missing. */
export async function getProfileUserByHandler(
  viewerId: string,
  handler: string,
  db: Db = prisma,
): Promise<ProfileUser> {
  const row = await db.user.findUnique({
    where: { handler: handler.replace(/^@+/, "") },
    select: profileUserSelect,
  });
  if (!row) throw AppError.notFound("User not found");
  return toProfileUser(viewerId, row, db);
}
