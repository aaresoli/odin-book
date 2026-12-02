/**
 * Like / repost / bookmark (D6, K4, SEC-16, BE-30): idempotent set/unset that return the
 * resulting state and the trigger-maintained counter. Race-free (`createMany skipDuplicates` /
 * `deleteMany`), notifications deduped by unique indexes and published only after commit.
 */
import type { Prisma } from "@prisma/client";
import prisma from "../../../db/prisma.js";
import { AppError } from "../../../lib/AppError.js";
import { assertCanInteract, lockUserPairs, postVisibilityWhere, type Db } from "../../../lib/relationships.js";
import { createNotifications, removeNotifications, runWithRealtime } from "../../notifications/notify.js";

export type InteractionKind = "like" | "repost" | "bookmark";

export interface InteractionState {
  active: boolean;
  count: number;
}

const COUNTER: Record<InteractionKind, "likeCount" | "repostCount" | "bookmarkCount"> = {
  like: "likeCount",
  repost: "repostCount",
  bookmark: "bookmarkCount",
};

const readCount = async (db: Db, kind: InteractionKind, postId: string): Promise<number> => {
  const post = await db.post.findUnique({
    where: { id: postId },
    select: { likeCount: true, repostCount: true, bookmarkCount: true },
  });
  return post ? post[COUNTER[kind]] : 0;
};

const exists = async (db: Db, kind: InteractionKind, userId: string, postId: string): Promise<boolean> => {
  switch (kind) {
    case "like":
      return (await db.like.count({ where: { userId, postId } })) > 0;
    case "repost":
      return (await db.repost.count({ where: { userId, postId } })) > 0;
    case "bookmark":
      return (await db.bookmark.count({ where: { userId, postId } })) > 0;
  }
};

/** The target must be visible to the viewer and its author interactable (D8). */
const loadInteractablePost = async (viewerId: string, postId: string) => {
  const post = await prisma.post.findFirst({
    where: { AND: [{ id: postId }, postVisibilityWhere(viewerId)] },
    select: { id: true, authorId: true },
  });
  if (!post) throw AppError.notFound("Post not found");
  await assertCanInteract(viewerId, post.authorId);
  return post;
};

/** Sets the interaction (no-op when already set). */
export async function addInteraction(
  viewerId: string,
  postId: string,
  kind: InteractionKind,
): Promise<InteractionState> {
  const post = await loadInteractablePost(viewerId, postId);
  const data = { userId: viewerId, postId: post.id };

  return runWithRealtime(async (tx, outbox) => {
    // Re-check under the pair lock so a concurrent block can't slip in between (R1-03).
    await lockUserPairs(tx, viewerId, [post.authorId]);
    if (post.authorId !== viewerId) await assertCanInteract(viewerId, post.authorId, tx);
    let created = 0;
    if (kind === "like") created = (await tx.like.createMany({ data: [data], skipDuplicates: true })).count;
    else if (kind === "repost") created = (await tx.repost.createMany({ data: [data], skipDuplicates: true })).count;
    else created = (await tx.bookmark.createMany({ data: [data], skipDuplicates: true })).count;

    if (created > 0 && kind !== "bookmark") {
      const actor = await tx.user.findUnique({ where: { id: viewerId }, select: { username: true } });
      const name = actor?.username ?? "Someone";
      await createNotifications(tx, outbox, [
        {
          type: kind === "like" ? "LIKE" : "REPOST",
          recipientId: post.authorId,
          actorId: viewerId,
          postId: post.id,
          content: kind === "like" ? `${name} liked your post` : `${name} reposted your post`,
        },
      ]);
    }
    return { active: true, count: await readCount(tx, kind, post.id) };
  });
}

/**
 * Removes the interaction (no-op when absent). Allowed even when the post is now hidden
 * (e.g. after a block) so users can always undo; 404 only when the post does not exist.
 */
export async function removeInteraction(
  viewerId: string,
  postId: string,
  kind: InteractionKind,
): Promise<InteractionState> {
  const post = await prisma.post.findUnique({ where: { id: postId }, select: { id: true, deletedAt: true } });
  if (!post) throw AppError.notFound("Post not found");

  return runWithRealtime(async (tx) => {
    const where: Prisma.LikeWhereInput & Prisma.RepostWhereInput & Prisma.BookmarkWhereInput = {
      userId: viewerId,
      postId,
    };
    if (kind === "like") {
      await tx.like.deleteMany({ where });
      await removeNotifications(tx, { type: "LIKE", actorId: viewerId, postId });
    } else if (kind === "repost") {
      await tx.repost.deleteMany({ where });
      await removeNotifications(tx, { type: "REPOST", actorId: viewerId, postId });
    } else {
      await tx.bookmark.deleteMany({ where });
    }
    return { active: false, count: await readCount(tx, kind, postId) };
  });
}

/** Legacy toggle (`POST /:id/likes|reposts|bookmarks`): flips the current state idempotently. */
export async function toggleInteraction(
  viewerId: string,
  postId: string,
  kind: InteractionKind,
): Promise<InteractionState> {
  const active = await exists(prisma, kind, viewerId, postId);
  return active ? removeInteraction(viewerId, postId, kind) : addInteraction(viewerId, postId, kind);
}

/** Wire shapes: `{ liked, likeCount }`, `{ reposted, repostCount }`, `{ bookmarked, bookmarkCount }`. */
export const toInteractionResponse = (kind: InteractionKind, state: InteractionState) => {
  switch (kind) {
    case "like":
      return { liked: state.active, likeCount: state.count };
    case "repost":
      return { reposted: state.active, repostCount: state.count };
    case "bookmark":
      return { bookmarked: state.active, bookmarkCount: state.count };
  }
};
