/**
 * Follow / mute / block state changes (D6, D8).
 *
 * Every setter is idempotent and race-free: writes use `createMany({ skipDuplicates })` /
 * `deleteMany`, so parallel identical requests never 500 and always converge on the requested
 * state. Realtime events are published only after the transaction commits.
 */
import { AppError } from "../../lib/AppError.js";
import { releaseThrottle, throttle } from "../../lib/locks.js";
import { assertCanInteract, assertUserExists, lockUserPairs, type Db } from "../../lib/relationships.js";
import {
  createNotifications,
  removeNotifications,
  removeNotificationsBetween,
  runWithRealtime,
} from "../notifications/notify.js";

/**
 * A pair gets at most one FOLLOW notification per window, so follow → unfollow → follow loops
 * can't spam the target (BE-31). The DB dedupe index already prevents duplicate rows.
 */
export const FOLLOW_NOTIFICATION_WINDOW_MS = 24 * 60 * 60 * 1000;

export interface Actor {
  id: string;
  username: string;
}

const assertNotSelf = (actorId: string, targetId: string, verb: string) => {
  if (actorId === targetId) throw AppError.badRequest(`You cannot ${verb} yourself`);
};

/** Trigger-maintained `User.followerCount` (read after the write, inside the transaction). */
const countFollowers = async (db: Db, userId: string) =>
  (await db.user.findUnique({ where: { id: userId }, select: { followerCount: true } }))?.followerCount ?? 0;

export interface FollowState {
  following: boolean;
  followerCount: number;
}

/** `PUT /user/:id/follow`: 400 self, 404 missing, 403 block either way. */
export async function follow(actor: Actor, targetId: string): Promise<FollowState> {
  assertNotSelf(actor.id, targetId, "follow");
  return runWithRealtime(async (tx, outbox) => {
    // Serialise with a concurrent block of the same pair, then re-check (R1-03).
    await lockUserPairs(tx, actor.id, [targetId]);
    await assertCanInteract(actor.id, targetId, tx);
    const { count } = await tx.follows.createMany({
      data: [{ followerId: actor.id, followingId: targetId }],
      skipDuplicates: true,
    });
    const throttleKey = `follow-notify:${actor.id}:${targetId}`;
    if (count > 0 && (await throttle(throttleKey, FOLLOW_NOTIFICATION_WINDOW_MS))) {
      const created = await createNotifications(tx, outbox, [
        {
          type: "FOLLOW",
          recipientId: targetId,
          actorId: actor.id,
          content: `${actor.username} followed you`,
        },
      ]);
      // Muted/blocked recipients get nothing; don't spend the pair's window on that (R1-07).
      if (created.length === 0) await releaseThrottle(throttleKey);
    }
    return { following: true, followerCount: await countFollowers(tx, targetId) };
  });
}

/** `DELETE /user/:id/follow`: 404 missing; otherwise always succeeds. */
export async function unfollow(actor: Actor, targetId: string): Promise<FollowState> {
  assertNotSelf(actor.id, targetId, "unfollow");
  return runWithRealtime(async (tx) => {
    await assertUserExists(targetId, tx);
    await tx.follows.deleteMany({ where: { followerId: actor.id, followingId: targetId } });
    await removeNotifications(tx, { type: "FOLLOW", actorId: actor.id, recipientId: targetId });
    return { following: false, followerCount: await countFollowers(tx, targetId) };
  });
}

export async function isFollowing(actorId: string, targetId: string, db: Db): Promise<boolean> {
  const row = await db.follows.findUnique({
    where: { followerId_followingId: { followerId: actorId, followingId: targetId } },
    select: { followerId: true },
  });
  return row !== null;
}

/** `PUT|DELETE /user/:id/mute` → the resulting `muting` state. */
export async function setMute(actorId: string, targetId: string, muting: boolean): Promise<boolean> {
  assertNotSelf(actorId, targetId, muting ? "mute" : "unmute");
  return runWithRealtime(async (tx) => {
    await assertUserExists(targetId, tx);
    if (muting) {
      await tx.mute.createMany({
        data: [{ muterId: actorId, mutedUserId: targetId }],
        skipDuplicates: true,
      });
    } else {
      await tx.mute.deleteMany({ where: { muterId: actorId, mutedUserId: targetId } });
    }
    return muting;
  });
}

/**
 * `PUT|DELETE /user/:id/block` → the resulting `blocking` state.
 * Blocking removes follows and notifications between the pair in both directions (D8); the
 * clean-up runs on every PUT so a retried request still converges.
 */
export async function setBlock(actorId: string, targetId: string, blocking: boolean): Promise<boolean> {
  assertNotSelf(actorId, targetId, blocking ? "block" : "unblock");
  return runWithRealtime(async (tx) => {
    await lockUserPairs(tx, actorId, [targetId]);
    await assertUserExists(targetId, tx);
    if (!blocking) {
      await tx.block.deleteMany({ where: { blockerId: actorId, blockedUserId: targetId } });
      return false;
    }
    await tx.block.createMany({
      data: [{ blockerId: actorId, blockedUserId: targetId }],
      skipDuplicates: true,
    });
    await tx.follows.deleteMany({
      where: {
        OR: [
          { followerId: actorId, followingId: targetId },
          { followerId: targetId, followingId: actorId },
        ],
      },
    });
    await removeNotificationsBetween(tx, actorId, targetId);
    return true;
  });
}

export async function isMuting(actorId: string, targetId: string, db: Db): Promise<boolean> {
  const row = await db.mute.findUnique({
    where: { muterId_mutedUserId: { muterId: actorId, mutedUserId: targetId } },
    select: { muterId: true },
  });
  return row !== null;
}

export async function isBlocking(actorId: string, targetId: string, db: Db): Promise<boolean> {
  const row = await db.block.findUnique({
    where: { blockerId_blockedUserId: { blockerId: actorId, blockedUserId: targetId } },
    select: { blockerId: true },
  });
  return row !== null;
}
