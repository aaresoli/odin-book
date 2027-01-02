/**
 * Post writes: create (K2, BE-10/11, SEC-01/14), edit (SEC-32, BE-22), soft delete (D3, K6,
 * BE-15, SEC-25) and reports (SEC-15, BE-26). Notifications (REPLY, QUOTE, MENTION) are written
 * in the same transaction and published after commit; counters and hashtags are trigger-owned.
 */
import type { MediaType } from "@prisma/client";
import { extractMentions } from "../../../../../shared/schemas/common.js";
import type { CreatePostInput } from "../../../../../shared/schemas/posts.js";
import type { Post } from "../../../../../shared/types.js";
import prisma from "../../../db/prisma.js";
import { AppError } from "../../../lib/AppError.js";
import {
  assertOwnedPublicId,
  deliveryUrl,
  destroyAssetsInBackground,
  isGiphyUrl,
  postMediaTargets,
} from "../../../lib/media.js";
import { isUniqueViolation } from "../../../lib/prismaErrors.js";
import { assertCanInteract, type Db, lockUserPairs, postVisibilityWhere } from "../../../lib/relationships.js";
import {
  createNotifications,
  removePostNotifications,
  runWithRealtime,
  type NotificationInput,
  type RealtimeOutbox,
} from "../../notifications/notify.js";
import { loadPostsByIds } from "../post.serializer.js";
import { enqueuePostEmbedding, removePostEmbedding } from "./semantic/embeddingQueue.js";

/** The actor's post as returned after a write (one statement). */
const loadOwnPost = async (actorId: string, postId: string): Promise<Post> => {
  const [post] = await loadPostsByIds(actorId, [postId]);
  if (!post) throw AppError.notFound("Post not found");
  return post;
};

/** At most this many distinct @handles per post are notified (SEC-21). */
export const MAX_MENTIONS = 10;

interface Actor {
  id: string;
  username: string;
}

/** A post the viewer may reply to / quote: visible, live, author not in a block relationship. */
const loadReferencedPost = async (viewerId: string, postId: string, label: string) => {
  const post = await prisma.post.findFirst({
    where: { AND: [{ id: postId }, postVisibilityWhere(viewerId)] },
    select: { id: true, authorId: true },
  });
  if (!post) throw AppError.notFound(`${label} not found`);
  await assertCanInteract(viewerId, post.authorId);
  return post;
};

interface MediaRecord {
  url: string;
  type: MediaType;
  urlPublicId: string | null;
  alt: string | null;
  width: number | null;
  height: number | null;
}

const buildMediaRecords = (authorId: string, input: CreatePostInput): MediaRecord[] => {
  const records: MediaRecord[] = [];
  const seen = new Set<string>();
  for (const item of input.media ?? []) {
    assertOwnedPublicId(item.publicId, authorId, "post");
    if (seen.has(item.publicId)) throw AppError.badRequest("The same media can't be attached twice");
    seen.add(item.publicId);
    records.push({
      url: deliveryUrl(item.publicId, item.type === "VIDEO" ? "video" : "image"),
      type: item.type,
      urlPublicId: item.publicId,
      alt: item.alt || null,
      width: item.width ?? null,
      height: item.height ?? null,
    });
  }
  if (input.gif) {
    if (!isGiphyUrl(input.gif.url)) throw AppError.badRequest("GIF must be a Giphy URL");
    records.push({
      url: input.gif.url,
      type: "GIF",
      urlPublicId: null,
      alt: input.gif.alt || null,
      width: input.gif.width ?? null,
      height: input.gif.height ?? null,
    });
  }
  return records;
};

/** MENTION notifications for `handles` (≤ MAX_MENTIONS), skipping users in `exclude`. */
const notifyMentions = async (
  db: Db,
  outbox: RealtimeOutbox,
  actor: Actor,
  postId: string,
  handles: readonly string[],
  exclude: ReadonlySet<string>,
): Promise<void> => {
  if (handles.length === 0) return;
  const users = await db.user.findMany({ where: { handler: { in: [...handles] } }, select: { id: true } });
  await createNotifications(
    db,
    outbox,
    users
      .filter((user) => !exclude.has(user.id))
      .map((user) => ({
        type: "MENTION" as const,
        recipientId: user.id,
        actorId: actor.id,
        postId,
        content: `${actor.username} mentioned you in a post`,
      })),
  );
};

export async function createPost(actor: Actor, input: CreatePostInput): Promise<Post> {
  const media = buildMediaRecords(actor.id, input);
  const [parent, quoted] = await Promise.all([
    input.parentId ? loadReferencedPost(actor.id, input.parentId, "Parent post") : null,
    input.quotedPostId ? loadReferencedPost(actor.id, input.quotedPostId, "Quoted post") : null,
  ]);
  const content = input.content ? input.content : null;
  const mentions = extractMentions(content).slice(0, MAX_MENTIONS);
  const baseTime = Date.now();

  const postId = await runWithRealtime(async (tx, outbox) => {
    // Re-check the referenced authors under the pair locks (R1-03).
    const referencedAuthors = [parent?.authorId, quoted?.authorId].filter((id): id is string => Boolean(id));
    await lockUserPairs(tx, actor.id, referencedAuthors);
    for (const authorId of new Set(referencedAuthors)) {
      if (authorId !== actor.id) await assertCanInteract(actor.id, authorId, tx);
    }
    const post = await tx.post.create({
      data: {
        content,
        authorId: actor.id,
        parentId: parent?.id ?? null,
        quotedPostId: quoted?.id ?? null,
        // Explicit, increasing timestamps keep the attachment order stable.
        media: media.length
          ? { create: media.map((item, index) => ({ ...item, createdAt: new Date(baseTime + index) })) }
          : undefined,
      },
      select: { id: true },
    });

    const notifications: NotificationInput[] = [];
    const alreadyNotified = new Set<string>();
    if (parent) {
      notifications.push({
        type: "REPLY",
        recipientId: parent.authorId,
        actorId: actor.id,
        postId: post.id,
        content: `${actor.username} replied to your post`,
      });
      alreadyNotified.add(parent.authorId);
    }
    if (quoted && !alreadyNotified.has(quoted.authorId)) {
      notifications.push({
        type: "QUOTE",
        recipientId: quoted.authorId,
        actorId: actor.id,
        postId: post.id,
        content: `${actor.username} quoted your post`,
      });
      alreadyNotified.add(quoted.authorId);
    }
    await createNotifications(tx, outbox, notifications);
    await notifyMentions(tx, outbox, actor, post.id, mentions, alreadyNotified);
    return post.id;
  });

  if (!parent && content) {
    void enqueuePostEmbedding(postId);
  }

  return loadOwnPost(actor.id, postId);
}

/** Edits own live post content; sets `editedAt`; notifies only newly mentioned handles. */
export async function editPost(actor: Actor, postId: string, content: string): Promise<Post> {
  const existing = await prisma.post.findFirst({
    where: { id: postId, authorId: actor.id, deletedAt: null },
    select: { id: true, content: true, parentId: true, quotedPostId: true },
  });
  if (!existing) throw AppError.notFound("Post not found or you don't own it");

  if (existing.content !== content) {
    const before = extractMentions(existing.content).slice(0, MAX_MENTIONS);
    const after = extractMentions(content).slice(0, MAX_MENTIONS);
    const added = after.filter((handle) => !before.includes(handle));
    const removed = before.filter((handle) => !after.includes(handle));

    const [parent, quoted] = await Promise.all([
      existing.parentId
        ? prisma.post.findUnique({ where: { id: existing.parentId }, select: { authorId: true } })
        : null,
      existing.quotedPostId
        ? prisma.post.findUnique({ where: { id: existing.quotedPostId }, select: { authorId: true } })
        : null,
    ]);
    const exclude = new Set([parent?.authorId, quoted?.authorId].filter((id): id is string => Boolean(id)));

    await runWithRealtime(async (tx, outbox) => {
      await tx.post.update({ where: { id: postId }, data: { content, editedAt: new Date() } });
      if (removed.length > 0) {
        const users = await tx.user.findMany({ where: { handler: { in: removed } }, select: { id: true } });
        await tx.notification.deleteMany({
          where: { type: "MENTION", postId, relatedUserId: actor.id, userId: { in: users.map((u) => u.id) } },
        });
      }
      await notifyMentions(tx, outbox, actor, postId, added, exclude);
    });
    if (existing.parentId === null) {
      void enqueuePostEmbedding(postId);
    }
  }

  return loadOwnPost(actor.id, postId);
}

/**
 * Soft-deletes own post (D3): it disappears everywhere, replies by others survive, quotes of it
 * become `quoteUnavailable`. Notifications about it are removed; its uploaded media is destroyed
 * in the background after commit (only assets under the author's own prefix).
 */
export async function deletePost(actorId: string, postId: string): Promise<void> {
  const post = await prisma.post.findFirst({
    where: { id: postId, authorId: actorId, deletedAt: null },
    select: { id: true, media: { select: { urlPublicId: true, type: true } } },
  });
  if (!post) throw AppError.notFound("Post not found or you don't own it");

  const deleted = await prisma.$transaction(async (tx) => {
    const { count } = await tx.post.updateMany({
      where: { id: postId, deletedAt: null },
      data: { deletedAt: new Date() },
    });
    if (count > 0) await removePostNotifications(tx, postId);
    return count > 0;
  });
  if (!deleted) return;

  destroyAssetsInBackground(postMediaTargets(post.media, actorId));
  void removePostEmbedding(postId);
}

/** Idempotent report of a visible post by someone else. */
export async function reportPost(reporterId: string, postId: string, reason?: string): Promise<void> {
  const post = await prisma.post.findFirst({
    where: { AND: [{ id: postId }, postVisibilityWhere(reporterId)] },
    select: { authorId: true },
  });
  if (!post) throw AppError.notFound("Post not found");
  if (post.authorId === reporterId) throw AppError.badRequest("You can't report your own post");

  try {
    await prisma.report.upsert({
      where: { reporterId_postId: { reporterId, postId } },
      create: { reporterId, postId, reason: reason ?? "" },
      update: {},
    });
  } catch (error) {
    if (!isUniqueViolation(error)) throw error; // concurrent duplicate: already reported
  }
}
