/**
 * Relationship & visibility helpers (D8).
 *
 * Block (either direction) ⇒ no interaction and content hidden both ways.
 * Mute (viewer → target) ⇒ target's posts/notifications hidden from the viewer
 * only. Soft-deleted posts (D3) are never visible.
 *
 * Every helper accepts an optional Prisma client so it can run inside
 * `prisma.$transaction(async (tx) => …)`.
 */
import type { Prisma, PrismaClient } from "@prisma/client";
import type { Relationship } from "../../../shared/types.js";
import prisma from "../db/prisma.js";
import { AppError } from "./AppError.js";

export type Db = PrismaClient | Prisma.TransactionClient;
export type { Relationship };

const NO_RELATIONSHIP: Omit<Relationship, "isSelf"> = {
  following: false,
  followedBy: false,
  muting: false,
  blocking: false,
  blockedBy: false,
};

/**
 * Relationships from `viewerId` to each of `targetIds` in 4 indexed queries
 * (use for lists). Unknown ids just get all-false flags.
 */
export async function getRelationships(
  viewerId: string,
  targetIds: readonly string[],
  db: Db = prisma,
): Promise<Map<string, Relationship>> {
  const ids = [...new Set(targetIds)].filter((id) => id !== viewerId);
  const result = new Map<string, Relationship>();
  for (const id of new Set(targetIds)) {
    result.set(id, { isSelf: id === viewerId, ...NO_RELATIONSHIP });
  }
  if (ids.length === 0) return result;

  const [following, followedBy, muting, blocks] = await Promise.all([
    db.follows.findMany({
      where: { followerId: viewerId, followingId: { in: ids } },
      select: { followingId: true },
    }),
    db.follows.findMany({
      where: { followingId: viewerId, followerId: { in: ids } },
      select: { followerId: true },
    }),
    db.mute.findMany({
      where: { muterId: viewerId, mutedUserId: { in: ids } },
      select: { mutedUserId: true },
    }),
    db.block.findMany({
      where: {
        OR: [
          { blockerId: viewerId, blockedUserId: { in: ids } },
          { blockedUserId: viewerId, blockerId: { in: ids } },
        ],
      },
      select: { blockerId: true, blockedUserId: true },
    }),
  ]);

  const get = (id: string) => result.get(id) as Relationship;
  for (const row of following) get(row.followingId).following = true;
  for (const row of followedBy) get(row.followerId).followedBy = true;
  for (const row of muting) get(row.mutedUserId).muting = true;
  for (const row of blocks) {
    if (row.blockerId === viewerId) get(row.blockedUserId).blocking = true;
    else get(row.blockerId).blockedBy = true;
  }
  return result;
}

/** Relationship from `viewerId` to `targetId` (`isSelf` when equal). */
export async function getRelationship(viewerId: string, targetId: string, db: Db = prisma): Promise<Relationship> {
  const map = await getRelationships(viewerId, [targetId], db);
  return map.get(targetId) as Relationship;
}

/** True when either user blocks the other. */
export async function isBlockedEitherWay(a: string, b: string, db: Db = prisma): Promise<boolean> {
  if (a === b) return false;
  const block = await db.block.findFirst({
    where: {
      OR: [
        { blockerId: a, blockedUserId: b },
        { blockerId: b, blockedUserId: a },
      ],
    },
    select: { blockerId: true },
  });
  return block !== null;
}

/** Throws 404 `not_found` unless the user exists. */
export async function assertUserExists(userId: string, db: Db = prisma): Promise<void> {
  const user = await db.user.findUnique({ where: { id: userId }, select: { id: true } });
  if (!user) throw AppError.notFound("User not found");
}

/**
 * Guard for any interaction of `viewerId` with `targetUserId` or their content
 * (like, repost, bookmark, reply, quote, follow, DM, typing…):
 * missing user → 404 `not_found`; block in either direction → 403 `forbidden`.
 * Interacting with yourself is allowed (self-follow etc. are endpoint rules).
 */
export async function assertCanInteract(viewerId: string, targetUserId: string, db: Db = prisma): Promise<void> {
  await assertUserExists(targetUserId, db);
  if (await isBlockedEitherWay(viewerId, targetUserId, db)) {
    throw AppError.forbidden("You can't interact with this account");
  }
}

/** Users not in a block relationship (either way) with the viewer. */
export const userVisibilityWhere = (viewerId: string): Prisma.UserWhereInput => ({
  blockedByUsers: { none: { blockerId: viewerId } },
  blockedUsers: { none: { blockedUserId: viewerId } },
});

/**
 * Posts the viewer may see: not soft-deleted, author not blocked either way,
 * author not muted by the viewer. Combine with other filters via `AND`.
 * Nested relations (quotedPost) are NOT filtered by this; use
 * {@link getHiddenUserIds} / {@link isPostHiddenFor} for those.
 */
export const postVisibilityWhere = (viewerId: string): Prisma.PostWhereInput => ({
  deletedAt: null,
  author: {
    ...userVisibilityWhere(viewerId),
    mutedByUsers: { none: { muterId: viewerId } },
  },
});

/**
 * Ids of users whose content is hidden from the viewer: blocked by the
 * viewer, blocking the viewer, or muted by the viewer.
 */
export async function getHiddenUserIds(viewerId: string, db: Db = prisma): Promise<Set<string>> {
  const [blocks, mutes] = await Promise.all([
    db.block.findMany({
      where: { OR: [{ blockerId: viewerId }, { blockedUserId: viewerId }] },
      select: { blockerId: true, blockedUserId: true },
    }),
    db.mute.findMany({ where: { muterId: viewerId }, select: { mutedUserId: true } }),
  ]);
  const hidden = new Set<string>();
  for (const b of blocks) hidden.add(b.blockerId === viewerId ? b.blockedUserId : b.blockerId);
  for (const m of mutes) hidden.add(m.mutedUserId);
  return hidden;
}

/**
 * For nested posts already loaded (e.g. a quoted post): hidden when missing,
 * soft-deleted, or authored by someone in `hiddenUserIds`.
 */
export const isPostHiddenFor = (
  post: { authorId: string; deletedAt: Date | null } | null | undefined,
  hiddenUserIds: ReadonlySet<string>,
): boolean => !post || post.deletedAt !== null || hiddenUserIds.has(post.authorId);

/** Advisory-lock namespace for user-pair locks (`pg_advisory_xact_lock(int, int)`). */
const USER_PAIR_LOCK_NAMESPACE = 4_203_001;

/**
 * Serialises, until the transaction ends, every write whose validity depends on the block
 * relationship between `actorId` and each of `otherIds` (follow vs block, like/repost/bookmark,
 * reply/quote and DM vs block — R1-03). Under READ COMMITTED a concurrent block and follow could
 * otherwise both commit and leave a blocked follower. Call it first inside the transaction, then
 * re-check the relationship. Locks are taken in a stable order so two transactions locking
 * overlapping pairs can't deadlock; uncontended locks are cheap.
 */
export async function lockUserPairs(
  tx: Prisma.TransactionClient,
  actorId: string,
  otherIds: readonly string[],
): Promise<void> {
  const keys = [...new Set(otherIds.filter((id) => id !== actorId))]
    .map((id) => (actorId < id ? `${actorId}|${id}` : `${id}|${actorId}`))
    .sort();
  for (const key of keys) {
    await tx.$executeRaw`SELECT pg_advisory_xact_lock(${USER_PAIR_LOCK_NAMESPACE}::int, hashtext(${key}))`;
  }
}
