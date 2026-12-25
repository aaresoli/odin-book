/**
 * User serializers shared by the posts, users, notifications and messages
 * modules (API contract v2, PLAN.md §3).
 *
 * - Selects are minimal and never include `email`, `password` or public ids.
 * - Follower/following counts are the trigger-maintained `User.followerCount` /
 *   `followingCount` columns (migration 20261203000100_user_follow_counters).
 * - Viewer relationships for a whole list come from one statement.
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
import { sql, type SqlOptions } from "../../db/sql.js";
import { Prisma } from "@prisma/client";
import type { ProfileUser, PublicUserSummary, UserListItem } from "../../../../shared/types.js";
import prisma from "../../db/prisma.js";
import { AppError } from "../AppError.js";
import type { Db } from "../relationships.js";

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
  followerCount: true,
  followingCount: true,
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

/** Follower/following counts for each id (missing ids → zeros). One indexed lookup. */
export async function getFollowCounts(userIds: readonly string[], db: Db = prisma): Promise<Map<string, FollowCounts>> {
  const ids = [...new Set(userIds)];
  const counts = new Map<string, FollowCounts>(ids.map((id) => [id, { followers: 0, following: 0 }]));
  if (ids.length === 0) return counts;
  const rows = await db.user.findMany({
    where: { id: { in: ids } },
    select: { id: true, followerCount: true, followingCount: true },
  });
  for (const row of rows) counts.set(row.id, { followers: row.followerCount, following: row.followingCount });
  return counts;
}

/** Number of live (non-deleted) top-level posts authored by the user. */
export const countTopLevelPosts = (userId: string, db: Db = prisma): Promise<number> =>
  db.post.count({ where: { authorId: userId, parentId: null, deletedAt: null } });

/**
 * Serializes rows selected with {@link userListItemSelect} into `UserListItem`s,
 * preserving the input order. Includes the legacy viewer-only `followers` array.
 * Counts and the viewer relationship for the whole list come from one statement.
 */
export async function toUserListItems(
  viewerId: string,
  rows: readonly UserListItemRow[],
  db?: Db,
): Promise<UserListItem[]> {
  if (rows.length === 0) return [];
  const ids = [...new Set(rows.map((row) => row.id))];
  const stats = await sql<{ id: string; isFollowing: boolean; followedBy: boolean }>(
    Prisma.sql`
    SELECT t.id,
           (t.id <> ${viewerId} AND EXISTS (SELECT 1 FROM "Follows" f WHERE f."followerId" = ${viewerId} AND f."followingId" = t.id)) AS "isFollowing",
           (t.id <> ${viewerId} AND EXISTS (SELECT 1 FROM "Follows" f WHERE f."followerId" = t.id AND f."followingId" = ${viewerId})) AS "followedBy"
    FROM unnest(${ids}::text[]) AS t(id)`,
    { db },
  );
  const byId = new Map(stats.map((row) => [row.id, row]));

  return rows.map((row) => {
    const stat = byId.get(row.id);
    const following = stat?.isFollowing ?? false;
    return {
      ...toPublicUserSummary(row),
      about: row.about,
      _count: { followers: row.followerCount, following: row.followingCount },
      relationship: { following, followedBy: stat?.followedBy ?? false },
      followers: following ? [{ followerId: viewerId }] : [],
    };
  });
}

/**
 * One-statement user lists: `WITH src AS (<src>)` (must select `"userId"`) joined to each user's
 * `UserListItem` JSON (counts + the viewer's follow relationship), ordered by `orderBy` over
 * `src` columns. Other `src` columns come back next to `user`. Callers apply visibility.
 */
export async function queryUsers<Extra extends object = Record<string, never>>(
  viewerId: string,
  src: Prisma.Sql,
  orderBy: Prisma.Sql,
  options: SqlOptions = {},
): Promise<Array<Extra & { user: UserListItem }>> {
  const rows = await sql<Extra & { __user: UserListItem }>(
    Prisma.sql`
    WITH src AS (${src})
    SELECT src.*, json_build_object(
             'id', u.id, 'username', u.username, 'handler', u.handler, 'avatar', u.avatar, 'about', u.about,
             '_count', json_build_object('followers', u."followerCount", 'following', u."followingCount"),
             'relationship', json_build_object(
               'following', (u.id <> ${viewerId} AND EXISTS (SELECT 1 FROM "Follows" f WHERE f."followerId" = ${viewerId} AND f."followingId" = u.id)),
               'followedBy', (u.id <> ${viewerId} AND EXISTS (SELECT 1 FROM "Follows" f WHERE f."followerId" = u.id AND f."followingId" = ${viewerId})))
           ) AS "__user"
    FROM src
    JOIN "User" u ON u.id = src."userId"
    ORDER BY ${orderBy}`,
    options,
  );
  return rows.map(({ __user: user, ...extra }) => {
    user.followers = user.relationship.following ? [{ followerId: viewerId }] : [];
    return { ...(extra as unknown as Extra), user };
  });
}

/** Users by id as list items, in the order of `ids` (unknown ids skipped). One statement. */
export async function loadUserListItems(viewerId: string, ids: readonly string[], db?: Db): Promise<UserListItem[]> {
  if (ids.length === 0) return [];
  const rows = await queryUsers(
    viewerId,
    Prisma.sql`SELECT t.id AS "userId", t.ord FROM unnest(${[...ids]}::text[]) WITH ORDINALITY AS t(id, ord)`,
    Prisma.sql`src.ord`,
    { db },
  );
  return rows.map((row) => row.user);
}

type ProfileSqlRow = ProfileUserRow & {
  followers: number;
  following: number;
  posts: number;
  isFollowing: boolean;
  followedBy: boolean;
  muting: boolean;
  blocking: boolean;
  blockedBy: boolean;
};

const toProfileFromSql = (viewerId: string, row: ProfileSqlRow): ProfileUser => {
  const relationship = {
    isSelf: row.id === viewerId,
    following: row.isFollowing,
    followedBy: row.followedBy,
    muting: row.muting,
    blocking: row.blocking,
    blockedBy: row.blockedBy,
  };
  return {
    ...toPublicUserSummary(row),
    banner: row.banner,
    about: row.about,
    createdAt: row.createdAt.toISOString(),
    _count: { followers: row.followers, following: row.following, posts: row.posts },
    relationship,
    followers: relationship.following ? [{ followerId: viewerId }] : [],
    following: relationship.followedBy ? [{ followingId: viewerId }] : [],
  };
};

/**
 * A `ProfileUser` (counts + full viewer relationship + legacy viewer-only arrays) in one
 * statement, matched by `where` (alias `u`). Callers decide what to hide when
 * `relationship.blocking`/`blockedBy` is set.
 */
async function queryProfileUser(viewerId: string, where: Prisma.Sql, db?: Db): Promise<ProfileUser | null> {
  const [row] = await sql<ProfileSqlRow>(
    Prisma.sql`
    SELECT u.id, u.username, u.handler, u.avatar, u.banner, u.about, u."createdAt",
           u."followerCount" AS followers, u."followingCount" AS following,
           (SELECT count(*) FROM "Post" p
             WHERE p."authorId" = u.id AND p."parentId" IS NULL AND p."deletedAt" IS NULL)::int AS posts,
           (u.id <> ${viewerId} AND EXISTS (SELECT 1 FROM "Follows" f WHERE f."followerId" = ${viewerId} AND f."followingId" = u.id)) AS "isFollowing",
           (u.id <> ${viewerId} AND EXISTS (SELECT 1 FROM "Follows" f WHERE f."followerId" = u.id AND f."followingId" = ${viewerId})) AS "followedBy",
           (u.id <> ${viewerId} AND EXISTS (SELECT 1 FROM "Mute" m WHERE m."muterId" = ${viewerId} AND m."mutedUserId" = u.id)) AS muting,
           (u.id <> ${viewerId} AND EXISTS (SELECT 1 FROM "Block" b WHERE b."blockerId" = ${viewerId} AND b."blockedUserId" = u.id)) AS blocking,
           (u.id <> ${viewerId} AND EXISTS (SELECT 1 FROM "Block" b WHERE b."blockerId" = u.id AND b."blockedUserId" = ${viewerId})) AS "blockedBy"
    FROM "User" u
    WHERE ${where}`,
    { db },
  );
  return row ? toProfileFromSql(viewerId, row) : null;
}

/** A user's `ProfileUser` by id, or 404. One statement. */
export async function getProfileUserById(viewerId: string, userId: string, db?: Db): Promise<ProfileUser> {
  const profile = await queryProfileUser(viewerId, Prisma.sql`u.id = ${userId}`, db);
  if (!profile) throw AppError.notFound("User not found");
  return profile;
}

/** Serializes a row selected with {@link profileUserSelect} into a `ProfileUser`. */
export const toProfileUser = (viewerId: string, row: ProfileUserRow, db?: Db): Promise<ProfileUser> =>
  getProfileUserById(viewerId, row.id, db);

/** Loads a profile by handle (case-insensitive via citext). 404 when missing. One statement. */
export async function getProfileUserByHandler(viewerId: string, handler: string, db?: Db): Promise<ProfileUser> {
  const profile = await queryProfileUser(viewerId, Prisma.sql`u.handler = ${handler.replace(/^@+/, "")}::citext`, db);
  if (!profile) throw AppError.notFound("User not found");
  return profile;
}
