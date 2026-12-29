import { randomUUID } from "node:crypto";
import logger from "./logger.js";
import {
  disconnectRedis,
  getReadyCommandClient,
  getSubscriberClient,
  isRedisConfigured,
  onSubscriberReady,
} from "./redis.js";

/**
 * Realtime fan-out (SSE).
 *
 * Delivery: every instance holds one Redis pattern subscription (`odin-book:realtime:user:*`)
 * and dispatches to its local listeners; node-redis re-subscribes after reconnects. When Redis
 * is unavailable, publishes are delivered in-process (single-instance degradation) — publishing
 * never throws.
 *
 * Presence: reference-counted per user across tabs and instances. Each instance stores
 * `HSET presence:user:<id> <instanceId> <expiresAtMs>` while it holds ≥1 stream for the user,
 * refreshed every 20 s, so a crashed instance's entries expire on their own.
 */

export type RealtimeEvent =
  | "notification"
  | "message"
  | "message:read"
  | "message:typing"
  | "presence"
  /** Internal (never forwarded to clients): payload `{ tokenVersion }`; streams opened under an
   * older token version close themselves (R1-01). */
  | "session:revoked";

export interface RealtimeMessage<T = unknown> {
  event: RealtimeEvent;
  payload: T;
}

type Listener = (message: RealtimeMessage) => void;

const CHANNEL_PREFIX = "odin-book:realtime:user:";
const CHANNEL_PATTERN = `${CHANNEL_PREFIX}*`;
export const INSTANCE_ID = randomUUID();

const listeners = new Map<string, Set<Listener>>();

const dispatchLocal = (userId: string, message: RealtimeMessage) => {
  const set = listeners.get(userId);
  if (!set) return;
  for (const listener of [...set]) {
    try {
      listener(message);
    } catch (error) {
      logger.warn({ err: error }, "Realtime listener threw");
    }
  }
};

const onRedisMessage = (raw: string, channel: string) => {
  if (!channel.startsWith(CHANNEL_PREFIX)) return;
  const userId = channel.slice(CHANNEL_PREFIX.length);
  if (!listeners.has(userId)) return;
  try {
    dispatchLocal(userId, JSON.parse(raw) as RealtimeMessage);
  } catch (error) {
    logger.warn({ err: error }, "Failed to parse realtime message");
  }
};

let subscriptionSetUp = false;

const subscribePattern = () => {
  const subscriber = getSubscriberClient();
  if (!subscriber?.isReady) return;
  subscriber.pSubscribe(CHANNEL_PATTERN, onRedisMessage).catch((error: unknown) => {
    logger.warn({ err: error }, "Realtime pattern subscription failed");
  });
};

const ensureSubscription = () => {
  if (subscriptionSetUp || !isRedisConfigured()) return;
  subscriptionSetUp = true;
  onSubscriberReady(subscribePattern);
  subscribePattern();
};

export const publishRealtimeEvent = async <T>(userId: string, event: RealtimeEvent, payload: T): Promise<void> => {
  const message: RealtimeMessage<T> = { event, payload };
  const client = getReadyCommandClient();
  if (client && getSubscriberClient()?.isReady) {
    try {
      await client.publish(`${CHANNEL_PREFIX}${userId}`, JSON.stringify(message));
      return;
    } catch (error) {
      logger.debug({ err: error }, "Realtime publish failed; delivering in-process");
    }
  }
  dispatchLocal(userId, message);
};

/** Publishes the same event to several users. Never throws. */
export const publishToUsers = async <T>(userIds: Iterable<string>, event: RealtimeEvent, payload: T): Promise<void> => {
  await Promise.all([...new Set(userIds)].map((id) => publishRealtimeEvent(id, event, payload)));
};

export const subscribeToRealtimeEvents = (userId: string, listener: Listener): (() => void) => {
  ensureSubscription();
  let set = listeners.get(userId);
  if (!set) {
    set = new Set();
    listeners.set(userId, set);
  }
  set.add(listener);
  return () => {
    const current = listeners.get(userId);
    if (!current) return;
    current.delete(listener);
    if (current.size === 0) listeners.delete(userId);
  };
};

// ---------------------------------------------------------------------------------------------
// Presence

const PRESENCE_TTL_MS = 60_000;
const PRESENCE_REFRESH_MS = 20_000;
const presenceKey = (userId: string) => `presence:user:${userId}`;

const localConnections = new Map<string, number>();
let refreshTimer: NodeJS.Timeout | null = null;

/** Does this instance hold at least one stream for the user? */
export const hasLocalConnection = (userId: string): boolean => localConnections.has(userId);

const hasLiveEntry = (values: string[], now = Date.now()) => values.some((value) => Number(value) > now);

const writePresence = async (userIds: string[]) => {
  const client = getReadyCommandClient();
  if (!client || userIds.length === 0) return;
  const expiresAt = String(Date.now() + PRESENCE_TTL_MS);
  const multi = client.multi();
  for (const id of userIds) {
    multi.hSet(presenceKey(id), INSTANCE_ID, expiresAt);
    multi.pExpire(presenceKey(id), PRESENCE_TTL_MS * 2);
  }
  await multi.exec();
};

const ensureRefreshTimer = () => {
  if (refreshTimer) return;
  refreshTimer = setInterval(() => {
    writePresence([...localConnections.keys()]).catch((error: unknown) =>
      logger.debug({ err: error }, "Presence refresh failed"),
    );
  }, PRESENCE_REFRESH_MS);
  refreshTimer.unref();
};

/** Is the user online on any *other* instance (live, unexpired entry)? */
const onlineElsewhere = async (userId: string): Promise<boolean> => {
  const client = getReadyCommandClient();
  if (!client) return false;
  const entries = await client.hGetAll(presenceKey(userId));
  const now = Date.now();
  return Object.entries(entries).some(([instance, expiresAt]) => instance !== INSTANCE_ID && Number(expiresAt) > now);
};

/**
 * Registers one stream for the user. Resolves to true when the user just came online
 * (first stream on any instance). Never throws.
 */
export const registerPresence = async (userId: string): Promise<boolean> => {
  const count = (localConnections.get(userId) ?? 0) + 1;
  localConnections.set(userId, count);
  ensureRefreshTimer();
  if (count > 1) return false;
  try {
    const elsewhere = await onlineElsewhere(userId);
    await writePresence([userId]);
    return !elsewhere;
  } catch (error) {
    logger.debug({ err: error }, "Failed to register presence");
    return true;
  }
};

/**
 * Releases one stream. Resolves to true when the user went offline (last stream on every
 * instance, and none reopened here while Redis was answering). Never throws.
 */
export const releasePresence = async (userId: string): Promise<boolean> => {
  const count = (localConnections.get(userId) ?? 0) - 1;
  if (count > 0) {
    localConnections.set(userId, count);
    return false;
  }
  localConnections.delete(userId);
  try {
    const client = getReadyCommandClient();
    if (client) await client.hDel(presenceKey(userId), INSTANCE_ID);
    const elsewhere = await onlineElsewhere(userId);
    return !elsewhere && !hasLocalConnection(userId);
  } catch (error) {
    logger.debug({ err: error }, "Failed to release presence");
    return !hasLocalConnection(userId);
  }
};

/** Which of `userIds` currently have at least one open stream (any instance). Never throws. */
export const getOnlineUsers = async (userIds: string[]): Promise<string[]> => {
  const unique = [...new Set(userIds)];
  if (unique.length === 0) return [];
  const client = getReadyCommandClient();
  if (client) {
    try {
      const multi = client.multi();
      for (const id of unique) multi.hVals(presenceKey(id));
      const results = (await multi.exec()) as unknown as string[][];
      const now = Date.now();
      return unique.filter((id, index) => localConnections.has(id) || hasLiveEntry(results[index] ?? [], now));
    } catch (error) {
      logger.debug({ err: error }, "Failed to read presence; using local view");
    }
  }
  return unique.filter((id) => localConnections.has(id));
};

/** Test/shutdown helper: forget local presence state. */
export const resetLocalRealtimeState = (): void => {
  localConnections.clear();
  listeners.clear();
  if (refreshTimer) clearInterval(refreshTimer);
  refreshTimer = null;
  subscriptionSetUp = false;
};

export const disconnectRealtime = async (): Promise<void> => {
  resetLocalRealtimeState();
  await disconnectRedis();
};
