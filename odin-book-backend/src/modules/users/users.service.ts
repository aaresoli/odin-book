/**
 * Read side of the users module: profiles, follow/mute/block lists, search and suggestions.
 * All lists hide users in a block relationship with the viewer (D8).
 */
import type { UserListItem } from "../../../../shared/types.js";
import prisma from "../../db/prisma.js";
import { AppError } from "../../lib/AppError.js";
import { decodeDateIdCursor, encodeDateIdCursor, keysetWhere, sliceWithCursor } from "../../lib/pagination.js";
import { isUniqueViolation } from "../../lib/prismaErrors.js";
import { assertUserExists, isBlockedEitherWay, userVisibilityWhere } from "../../lib/relationships.js";
import { toUserListItems, userListItemSelect } from "../../lib/serializers/user.js";

export interface UserPage {
  users: UserListItem[];
  nextCursor: string | null;
}

const HANDLE_PATTERN = /^[A-Za-z0-9_]{1,30}$/;

/** Resolves a handle (leading "@" ignored, case-insensitive) to a user id; 404 when unknown. */
export async function resolveHandle(rawHandle: string): Promise<string> {
  const handler = rawHandle.trim().replace(/^@+/, "");
  if (!HANDLE_PATTERN.test(handler)) throw AppError.notFound("User not found");
  const user = await prisma.user.findUnique({ where: { handler }, select: { id: true } });
  if (!user) throw AppError.notFound("User not found");
  return user.id;
}

/**
 * Followers (`side = "followers"`) or followed accounts (`"following"`) of the user with
 * `handle`, newest follow first (keyset on the follow's `(createdAt, userId)`). When the viewer
 * and the profile owner are in a block relationship the list is empty.
 */
export async function listFollows(
  viewerId: string,
  handle: string,
  side: "followers" | "following",
  cursor: string | undefined,
  limit: number,
): Promise<UserPage> {
  const ownerId = await resolveHandle(handle);
  if (await isBlockedEitherWay(viewerId, ownerId)) return { users: [], nextCursor: null };

  const after = decodeDateIdCursor(cursor);
  const visible = userVisibilityWhere(viewerId);

  if (side === "followers") {
    const rows = await prisma.follows.findMany({
      where: { followingId: ownerId, follower: visible, ...keysetWhere(after, "createdAt", "followerId") },
      orderBy: [{ createdAt: "desc" }, { followerId: "desc" }],
      take: limit + 1,
      select: { createdAt: true, followerId: true, follower: { select: userListItemSelect } },
    });
    const page = sliceWithCursor(rows, limit, (r) => encodeDateIdCursor({ date: r.createdAt, id: r.followerId }));
    return {
      users: await toUserListItems(
        viewerId,
        page.items.map((r) => r.follower),
      ),
      nextCursor: page.nextCursor,
    };
  }

  const rows = await prisma.follows.findMany({
    where: { followerId: ownerId, following: visible, ...keysetWhere(after, "createdAt", "followingId") },
    orderBy: [{ createdAt: "desc" }, { followingId: "desc" }],
    take: limit + 1,
    select: { createdAt: true, followingId: true, following: { select: userListItemSelect } },
  });
  const page = sliceWithCursor(rows, limit, (r) => encodeDateIdCursor({ date: r.createdAt, id: r.followingId }));
  return {
    users: await toUserListItems(
      viewerId,
      page.items.map((r) => r.following),
    ),
    nextCursor: page.nextCursor,
  };
}

/** The viewer's muted accounts, most recently muted first. */
export async function listMuted(viewerId: string, cursor: string | undefined, limit: number): Promise<UserPage> {
  const after = decodeDateIdCursor(cursor);
  const rows = await prisma.mute.findMany({
    where: { muterId: viewerId, ...keysetWhere(after, "createdAt", "mutedUserId") },
    orderBy: [{ createdAt: "desc" }, { mutedUserId: "desc" }],
    take: limit + 1,
    select: { createdAt: true, mutedUserId: true, mutedUser: { select: userListItemSelect } },
  });
  const page = sliceWithCursor(rows, limit, (r) => encodeDateIdCursor({ date: r.createdAt, id: r.mutedUserId }));
  return {
    users: await toUserListItems(
      viewerId,
      page.items.map((r) => r.mutedUser),
    ),
    nextCursor: page.nextCursor,
  };
}

/** The accounts the viewer blocks, most recently blocked first. */
export async function listBlocked(viewerId: string, cursor: string | undefined, limit: number): Promise<UserPage> {
  const after = decodeDateIdCursor(cursor);
  const rows = await prisma.block.findMany({
    where: { blockerId: viewerId, ...keysetWhere(after, "createdAt", "blockedUserId") },
    orderBy: [{ createdAt: "desc" }, { blockedUserId: "desc" }],
    take: limit + 1,
    select: { createdAt: true, blockedUserId: true, blockedUser: { select: userListItemSelect } },
  });
  const page = sliceWithCursor(rows, limit, (r) => encodeDateIdCursor({ date: r.createdAt, id: r.blockedUserId }));
  return {
    users: await toUserListItems(
      viewerId,
      page.items.map((r) => r.blockedUser),
    ),
    nextCursor: page.nextCursor,
  };
}

/** Loads users by id and returns them as list items in the order of `ids`. */
async function listItemsInOrder(viewerId: string, ids: string[]): Promise<UserListItem[]> {
  if (ids.length === 0) return [];
  const rows = await prisma.user.findMany({ where: { id: { in: ids } }, select: userListItemSelect });
  const byId = new Map(rows.map((row) => [row.id, row]));
  const ordered = ids.flatMap((id) => {
    const row = byId.get(id);
    return row ? [row] : [];
  });
  return toUserListItems(viewerId, ordered);
}

const escapeLike = (value: string) => value.replace(/[\\%_]/g, (c) => `\\${c}`);

/** How many trigram/substring candidates are ranked before the final `limit` is applied. */
const SEARCH_CANDIDATES = 200;

/**
 * User search by handle or display name. Candidates come from the trigram indexes
 * (`User_handler_trgm_idx`, `User_username_trgm_idx`: `ILIKE '%q%'` and `%` similarity); they
 * are ranked by exact handle match, prefix match, similarity, then follower count.
 * Excludes the viewer and anyone in a block relationship with them. `< 2` chars → no users.
 */
export async function searchUsers(viewerId: string, rawQuery: string, limit: number): Promise<UserListItem[]> {
  const query = rawQuery.trim().replace(/\s+/g, " ").replace(/^@+/, "");
  if (query.length < 2) return [];

  const contains = `%${escapeLike(query)}%`;
  const prefix = `${escapeLike(query)}%`;

  const rows = await prisma.$queryRaw<{ id: string }[]>`
    WITH candidates AS (
      SELECT u."id", u."handler"::text AS handle, u."username", u."createdAt"
      FROM "User" u
      WHERE (
          u."handler"::text ILIKE ${contains}
          OR u."username" ILIKE ${contains}
          OR u."handler"::text % ${query}
          OR u."username" % ${query}
        )
        AND u."id" <> ${viewerId}
        AND NOT EXISTS (
          SELECT 1 FROM "Block" b
          WHERE (b."blockerId" = ${viewerId} AND b."blockedUserId" = u."id")
             OR (b."blockerId" = u."id" AND b."blockedUserId" = ${viewerId})
        )
      ORDER BY GREATEST(similarity(u."handler"::text, ${query}), similarity(u."username", ${query})) DESC,
               u."id"
      LIMIT ${SEARCH_CANDIDATES}
    )
    SELECT c."id"
    FROM candidates c
    ORDER BY
      (lower(c.handle) = lower(${query})) DESC,
      (c.handle ILIKE ${prefix} OR c."username" ILIKE ${prefix}) DESC,
      GREATEST(similarity(c.handle, ${query}), similarity(c."username", ${query})) DESC,
      (SELECT count(*) FROM "Follows" f WHERE f."followingId" = c."id") DESC,
      c."createdAt" DESC,
      c."id" DESC
    LIMIT ${limit}`;

  return listItemsInOrder(
    viewerId,
    rows.map((row) => row.id),
  );
}

/**
 * Who to follow: excludes the viewer, accounts they follow, mute, or are in a block
 * relationship with. Ranked by mutual connections (followed by people the viewer follows),
 * then follower count, then newest.
 */
export async function suggestedUsers(viewerId: string, limit: number): Promise<UserListItem[]> {
  const rows = await prisma.$queryRaw<{ id: string }[]>`
    WITH mutuals AS (
      SELECT f."followingId" AS id, count(*) AS n
      FROM "Follows" mine
      JOIN "Follows" f ON f."followerId" = mine."followingId"
      WHERE mine."followerId" = ${viewerId}
      GROUP BY f."followingId"
    ),
    popularity AS (
      SELECT f."followingId" AS id, count(*) AS n
      FROM "Follows" f
      GROUP BY f."followingId"
    )
    SELECT u."id"
    FROM "User" u
    LEFT JOIN mutuals m ON m.id = u."id"
    LEFT JOIN popularity p ON p.id = u."id"
    WHERE u."id" <> ${viewerId}
      AND NOT EXISTS (
        SELECT 1 FROM "Follows" f WHERE f."followerId" = ${viewerId} AND f."followingId" = u."id"
      )
      AND NOT EXISTS (
        SELECT 1 FROM "Mute" mu WHERE mu."muterId" = ${viewerId} AND mu."mutedUserId" = u."id"
      )
      AND NOT EXISTS (
        SELECT 1 FROM "Block" b
        WHERE (b."blockerId" = ${viewerId} AND b."blockedUserId" = u."id")
           OR (b."blockerId" = u."id" AND b."blockedUserId" = ${viewerId})
      )
    ORDER BY COALESCE(m.n, 0) DESC, COALESCE(p.n, 0) DESC, u."createdAt" DESC, u."id" DESC
    LIMIT ${limit}`;

  return listItemsInOrder(
    viewerId,
    rows.map((row) => row.id),
  );
}

/** Legacy `GET /api/user` (one release): newest visible accounts, bare array. */
export async function latestUsers(viewerId: string, limit = 10): Promise<UserListItem[]> {
  const rows = await prisma.user.findMany({
    where: { id: { not: viewerId }, ...userVisibilityWhere(viewerId) },
    select: userListItemSelect,
    orderBy: [{ createdAt: "desc" }, { id: "desc" }],
    take: limit,
  });
  return toUserListItems(viewerId, rows);
}

export const DEFAULT_USER_REPORT_REASON = "User report";

/** One report per (reporter, user); repeats are no-ops (SEC-15). */
export async function reportUser(reporterId: string, targetUserId: string, reason?: string): Promise<void> {
  if (reporterId === targetUserId) throw AppError.badRequest("You cannot report yourself");
  await assertUserExists(targetUserId);
  try {
    await prisma.report.upsert({
      where: { reporterId_targetUserId: { reporterId, targetUserId } },
      create: { reporterId, targetUserId, reason: reason ?? DEFAULT_USER_REPORT_REASON },
      update: {},
    });
  } catch (error) {
    // A concurrent identical report won the insert race: the report exists, which is the goal.
    if (!isUniqueViolation(error)) throw error;
  }
}
