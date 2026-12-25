import { randomUUID } from "node:crypto";
import logger from "./logger.js";
import { getReadyCommandClient, isRedisConfigured } from "./redis.js";

const RELEASE_SCRIPT = `
if redis.call("GET", KEYS[1]) == ARGV[1] then
  return redis.call("DEL", KEYS[1])
end
return 0`;

export type LockResult<T> = { acquired: true; result: T } | { acquired: false };

/**
 * Runs `fn` while holding a Redis lock (`SET lock:<name> <token> NX PX ttl`, released with a
 * token check), so only one instance runs it at a time.
 * - Redis not configured (single-instance dev/test): runs `fn` directly.
 * - Redis configured but unavailable: skips (cannot coordinate safely).
 */
export const withRedisLock = async <T>(name: string, ttlMs: number, fn: () => Promise<T>): Promise<LockResult<T>> => {
  if (!isRedisConfigured()) {
    return { acquired: true, result: await fn() };
  }

  const client = getReadyCommandClient();
  if (!client) return { acquired: false };

  const key = `lock:${name}`;
  const token = randomUUID();
  let acquired: string | null;
  try {
    acquired = await client.set(key, token, { NX: true, PX: ttlMs });
  } catch (error) {
    logger.warn({ err: error, lock: name }, "Failed to acquire lock");
    return { acquired: false };
  }
  if (acquired !== "OK") return { acquired: false };

  try {
    return { acquired: true, result: await fn() };
  } finally {
    try {
      await getReadyCommandClient()?.eval(RELEASE_SCRIPT, { keys: [key], arguments: [token] });
    } catch (error) {
      logger.warn({ err: error, lock: name }, "Failed to release lock (it will expire)");
    }
  }
};

const localThrottle = new Map<string, number>();

const pruneLocalThrottle = (now: number) => {
  if (localThrottle.size < 10_000) return;
  for (const [key, expiresAt] of localThrottle) {
    if (expiresAt <= now) localThrottle.delete(key);
  }
};

/**
 * Returns true at most once per `windowMs` for `key` (e.g. "typing:<from>:<to>").
 * Uses Redis `SET NX PX` across instances; falls back to a per-process map when Redis is
 * unavailable. Never throws.
 */
export const throttle = async (key: string, windowMs: number): Promise<boolean> => {
  const client = getReadyCommandClient();
  if (client) {
    try {
      const result = await client.set(`throttle:${key}`, "1", { NX: true, PX: windowMs });
      return result === "OK";
    } catch (error) {
      logger.debug({ err: error }, "Redis throttle failed; using local throttle");
    }
  }

  const now = Date.now();
  pruneLocalThrottle(now);
  const expiresAt = localThrottle.get(key);
  if (expiresAt && expiresAt > now) return false;
  localThrottle.set(key, now + windowMs);
  return true;
};

/** Undoes a successful {@link throttle} for `key` (e.g. when the throttled action didn't happen). Never throws. */
export const releaseThrottle = async (key: string): Promise<void> => {
  localThrottle.delete(key);
  const client = getReadyCommandClient();
  if (!client) return;
  try {
    await client.del(`throttle:${key}`);
  } catch (error) {
    logger.debug({ err: error }, "Redis throttle release failed");
  }
};
