/**
 * Notification writes + realtime publish-after-commit.
 *
 * Pattern (race-free, no events for rolled-back writes):
 *
 *   const liked = await runWithRealtime(async (tx, outbox) => {
 *     await tx.like.createMany({ data: [{ userId: me, postId }], skipDuplicates: true });
 *     await createNotifications(tx, outbox, [
 *       { type: "LIKE", recipientId: post.authorId, actorId: me, postId, content: `${name} liked your post` },
 *     ]);
 *     return true;
 *   }); // events are published here, only after COMMIT
 *
 * Dedupe relies on the partial unique indexes from migration
 * 20261201001000_notification_dedupe (one row per recipient/type/actor/post,
 * one FOLLOW per recipient/actor): duplicates are silently skipped.
 */
import type { NotificationType } from "@prisma/client";
import prisma from "../../db/prisma.js";
import logger from "../../lib/logger.js";
import { publishRealtimeEvent, type RealtimeEvent } from "../../lib/realtime.js";
import type { Db } from "../../lib/relationships.js";

interface QueuedEvent {
  userId: string;
  event: RealtimeEvent;
  payload: unknown;
}

/** Collects realtime events during a transaction; {@link flush} publishes them. */
export class RealtimeOutbox {
  private events: QueuedEvent[] = [];

  add<T>(userId: string, event: RealtimeEvent, payload: T): void {
    this.events.push({ userId, event, payload });
  }

  get size(): number {
    return this.events.length;
  }

  /** Drops queued events (e.g. after a rollback). */
  clear(): void {
    this.events = [];
  }

  /** Publishes and clears queued events. Never throws; failures are logged. */
  async flush(): Promise<void> {
    const events = this.events;
    this.events = [];
    const results = await Promise.allSettled(events.map((e) => publishRealtimeEvent(e.userId, e.event, e.payload)));
    results.forEach((result, index) => {
      if (result.status === "rejected") {
        logger.warn({ err: result.reason, event: events[index].event }, "Realtime publish after commit failed");
      }
    });
  }
}

/**
 * Runs `work` in a Prisma interactive transaction and publishes the events it
 * queued only after the transaction commits. On error nothing is published
 * and the error is rethrown. The publishes are sent (in order) before this
 * resolves, but the response does not wait for Redis to acknowledge them.
 */
export async function runWithRealtime<T>(work: (tx: Db, outbox: RealtimeOutbox) => Promise<T>): Promise<T> {
  const outbox = new RealtimeOutbox();
  const result = await prisma.$transaction((tx) => work(tx, outbox));
  void outbox.flush();
  return result;
}

/**
 * Publish-after-commit for code that manages its own transaction or writes
 * without one: `work` gets an outbox; events are published after it resolves.
 */
export async function publishAfterCommit<T>(work: (outbox: RealtimeOutbox) => Promise<T>): Promise<T> {
  const outbox = new RealtimeOutbox();
  const result = await work(outbox);
  void outbox.flush(); // never throws; see runWithRealtime
  return result;
}

export interface NotificationInput {
  type: NotificationType;
  recipientId: string;
  actorId: string;
  /** LIKE/REPOST: the liked post. REPLY/MENTION/QUOTE: the acting post. FOLLOW: omit. */
  postId?: string | null;
  /** Compatibility text (D16); clients render from type + actor. */
  content: string;
}

/**
 * Inserts notifications, skipping: self-notifications, pairs in a block
 * relationship (either way), actors muted by the recipient, and duplicates.
 * Queues a `notification { notificationId, type }` event per created row.
 * Returns the created notification ids.
 */
export async function createNotifications(
  db: Db,
  outbox: RealtimeOutbox | null,
  inputs: readonly NotificationInput[],
): Promise<string[]> {
  const candidates = inputs.filter((n) => n.recipientId !== n.actorId);
  if (candidates.length === 0) return [];

  const recipientIds = [...new Set(candidates.map((n) => n.recipientId))];
  const actorIds = [...new Set(candidates.map((n) => n.actorId))];

  const [blocks, mutes] = await Promise.all([
    db.block.findMany({
      where: {
        OR: [
          { blockerId: { in: recipientIds }, blockedUserId: { in: actorIds } },
          { blockerId: { in: actorIds }, blockedUserId: { in: recipientIds } },
        ],
      },
      select: { blockerId: true, blockedUserId: true },
    }),
    db.mute.findMany({
      where: { muterId: { in: recipientIds }, mutedUserId: { in: actorIds } },
      select: { muterId: true, mutedUserId: true },
    }),
  ]);

  const pairKey = (a: string, b: string) => `${a}:${b}`;
  const blocked = new Set<string>();
  for (const b of blocks) {
    blocked.add(pairKey(b.blockerId, b.blockedUserId));
    blocked.add(pairKey(b.blockedUserId, b.blockerId));
  }
  const muted = new Set(mutes.map((m) => pairKey(m.muterId, m.mutedUserId)));

  const allowed = candidates.filter(
    (n) => !blocked.has(pairKey(n.recipientId, n.actorId)) && !muted.has(pairKey(n.recipientId, n.actorId)),
  );
  if (allowed.length === 0) return [];

  const created = await db.notification.createManyAndReturn({
    data: allowed.map((n) => ({
      userId: n.recipientId,
      type: n.type,
      relatedUserId: n.actorId,
      postId: n.postId ?? null,
      content: n.content,
    })),
    skipDuplicates: true,
    select: { id: true, userId: true, type: true },
  });

  for (const row of created) {
    outbox?.add(row.userId, "notification", { notificationId: row.id, type: row.type });
  }
  return created.map((row) => row.id);
}

/**
 * Removes notifications an actor caused, e.g. on unlike / unrepost / unfollow:
 *   removeNotifications(tx, { type: "LIKE", actorId: me, postId })
 *   removeNotifications(tx, { type: "FOLLOW", actorId: me, recipientId: target })
 * Returns the number of deleted rows.
 */
export async function removeNotifications(
  db: Db,
  filter: {
    type: NotificationType | NotificationType[];
    actorId: string;
    recipientId?: string;
    postId?: string;
  },
): Promise<number> {
  const { count } = await db.notification.deleteMany({
    where: {
      type: Array.isArray(filter.type) ? { in: filter.type } : filter.type,
      relatedUserId: filter.actorId,
      ...(filter.recipientId ? { userId: filter.recipientId } : {}),
      ...(filter.postId ? { postId: filter.postId } : {}),
    },
  });
  return count;
}

/**
 * Removes every notification about a post (use on soft delete; hard deletes
 * cascade).
 */
export async function removePostNotifications(db: Db, postId: string): Promise<number> {
  const { count } = await db.notification.deleteMany({ where: { postId } });
  return count;
}

/** Removes notifications between two users in both directions (on block, D8). */
export async function removeNotificationsBetween(db: Db, a: string, b: string): Promise<number> {
  const { count } = await db.notification.deleteMany({
    where: {
      OR: [
        { userId: a, relatedUserId: b },
        { userId: b, relatedUserId: a },
      ],
    },
  });
  return count;
}
