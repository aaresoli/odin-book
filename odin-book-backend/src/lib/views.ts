import { randomUUID } from "node:crypto";
import prisma from "../db/prisma.js";
import { withRedisLock } from "./locks.js";
import logger from "./logger.js";
import { getReadyCommandClient } from "./redis.js";

/**
 * Post view counting (K7, OPS-21, BE-25, SEC-21):
 * - `recordPostView` counts at most one view per viewer per post per hour (author excluded by
 *   the caller passing `authorId`). Pending counts live in the Redis hash `post:views:pending`.
 * - `flushPendingViews` runs every few seconds under a Redis lock (single runner): it atomically
 *   RENAMEs the pending hash to a private key, applies it in one SQL UPDATE, then deletes it.
 *   On SQL failure the counts are merged back. Orphaned `flushing` keys from a crashed run are
 *   picked up by the next run.
 * - Without Redis, views are not counted (no-op), by design.
 */

export const PENDING_VIEWS_KEY = "post:views:pending";
export const FLUSHING_VIEWS_PREFIX = "post:views:flushing:";
export const VIEW_DEDUPE_SECONDS = 60 * 60;

const RECORD_SCRIPT = `
if redis.call("SET", KEYS[1], "1", "NX", "EX", ARGV[2]) then
  return redis.call("HINCRBY", KEYS[2], ARGV[1], 1)
end
return 0`;

export const recordPostView = async (
  postId: string,
  viewerId: string,
  options: { authorId?: string } = {},
): Promise<boolean> => {
  if (!postId || !viewerId || options.authorId === viewerId) return false;
  const client = getReadyCommandClient();
  if (!client) return false;
  try {
    const result = await client.eval(RECORD_SCRIPT, {
      keys: [`view:${postId}:${viewerId}`, PENDING_VIEWS_KEY],
      arguments: [postId, String(VIEW_DEDUPE_SECONDS)],
    });
    return Number(result) > 0;
  } catch (error) {
    logger.debug({ err: error }, "Failed to record post view");
    return false;
  }
};

/** Pending (not yet flushed) view counts. Reads don't merge these; the flush job runs every 5 s. */
export const getPendingViewCounts = async (postIds: string[]): Promise<Map<string, number>> => {
  const counts = new Map<string, number>();
  if (postIds.length === 0) return counts;
  const client = getReadyCommandClient();
  if (!client) return counts;
  try {
    const values = await client.hmGet(PENDING_VIEWS_KEY, postIds);
    postIds.forEach((id, index) => {
      const value = Number(values[index] ?? 0);
      if (value > 0) counts.set(id, value);
    });
  } catch (error) {
    logger.debug({ err: error }, "Failed to read pending view counts");
  }
  return counts;
};

const isNoSuchKey = (error: unknown) => error instanceof Error && /no such key/i.test(error.message);

const applyViewCounts = async (entries: [string, number][]): Promise<void> => {
  if (entries.length === 0) return;
  const ids = entries.map(([id]) => id);
  const counts = entries.map(([, count]) => count);
  await prisma.$executeRaw`
    UPDATE "Post" AS p
    SET "viewCount" = p."viewCount" + v.c
    FROM unnest(${ids}::text[], ${counts}::int[]) AS v(id, c)
    WHERE p.id = v.id`;
};

const flushKey = async (key: string): Promise<number> => {
  const client = getReadyCommandClient();
  if (!client) return 0;
  const raw = await client.hGetAll(key);
  const entries = Object.entries(raw)
    .map(([id, value]) => [id, Number(value)] as [string, number])
    .filter(([, count]) => Number.isFinite(count) && count > 0);

  try {
    await applyViewCounts(entries);
  } catch (error) {
    logger.warn({ err: error }, "View flush SQL failed; re-queueing counts");
    const multi = client.multi();
    for (const [id, count] of entries) multi.hIncrBy(PENDING_VIEWS_KEY, id, count);
    multi.del(key);
    await multi.exec();
    throw error;
  }

  await client.del(key);
  return entries.reduce((sum, [, count]) => sum + count, 0);
};

/** Flushes pending views into Postgres. Returns the number of views applied (0 when skipped). */
export const flushPendingViews = async (): Promise<number> => {
  const outcome = await withRedisLock("views:flush", 30_000, async () => {
    const client = getReadyCommandClient();
    if (!client) return 0;

    const keys: string[] = [];
    for await (const batch of client.scanIterator({ MATCH: `${FLUSHING_VIEWS_PREFIX}*`, COUNT: 100 })) {
      keys.push(...(Array.isArray(batch) ? batch : [batch]));
    }

    const fresh = `${FLUSHING_VIEWS_PREFIX}${randomUUID()}`;
    try {
      await client.rename(PENDING_VIEWS_KEY, fresh);
      keys.push(fresh);
    } catch (error) {
      if (!isNoSuchKey(error)) throw error;
    }

    let total = 0;
    for (const key of keys) total += await flushKey(key);
    if (total > 0) logger.debug({ total }, "Flushed pending view counts");
    return total;
  });

  return outcome.acquired ? outcome.result : 0;
};
