import { createClient } from "redis";
import { getEnv } from "../config/env.js";
import logger from "./logger.js";

/**
 * Redis is optional. Design (BE-02):
 * - Clients reconnect forever with capped exponential backoff + jitter; they never give up.
 * - The offline queue is disabled, so commands fail fast while disconnected instead of hanging.
 * - Callers ask for a *ready* client per call (`getCommandClient()` → client | null) and degrade
 *   per call when Redis is down. Nothing in the request path may throw because Redis is down.
 */

export type RedisClient = ReturnType<typeof createClient>;

type RedisState = {
  url: string;
  command: RedisClient;
  subscriber: RedisClient;
};

let state: RedisState | null = null;
let disabledUrl: string | null | undefined;
const subscriberReadyListeners = new Set<() => void>();

const LOG_THROTTLE_MS = 30_000;
const lastErrorLog = new Map<string, number>();

const logThrottled = (role: string, error: unknown) => {
  const now = Date.now();
  if ((lastErrorLog.get(role) ?? 0) + LOG_THROTTLE_MS > now) return;
  lastErrorLog.set(role, now);
  logger.warn({ role, err: error instanceof Error ? { message: error.message, code: (error as { code?: string }).code } : error }, "Redis error");
};

export const reconnectDelay = (retries: number): number => {
  const base = Math.min(5_000, 100 * 2 ** Math.min(retries, 6));
  return base + Math.floor(Math.random() * 250);
};

const makeClient = (url: string, role: string): RedisClient => {
  const client = createClient({
    url,
    disableOfflineQueue: true,
    pingInterval: 10_000,
    socket: {
      connectTimeout: 5_000,
      reconnectStrategy: (retries) => reconnectDelay(retries),
    },
  });
  client.on("error", (error) => logThrottled(role, error));
  client.on("ready", () => {
    lastErrorLog.delete(role);
    logger.info({ role }, "Redis ready");
  });
  client.on("reconnecting", () => logger.debug({ role }, "Redis reconnecting"));
  return client;
};

/**
 * Creates the clients (once) and starts connecting in the background. Safe to call many times.
 * `url` overrides the configured REDIS_URL (tests); `null` disables Redis.
 */
export const initRedis = (url: string | null = getEnv().redisUrl): RedisState | null => {
  if (state) return state;
  if (!url) {
    if (disabledUrl === undefined) logger.info("Redis disabled; using in-process fallbacks");
    disabledUrl = null;
    return null;
  }

  const command = makeClient(url, "command");
  const subscriber = makeClient(url, "subscriber");
  subscriber.on("ready", () => {
    subscriberReadyListeners.forEach((listener) => listener());
  });
  state = { url, command, subscriber };

  for (const [role, client] of [
    ["command", command],
    ["subscriber", subscriber],
  ] as const) {
    client.connect().catch((error: unknown) => logThrottled(role, error));
  }
  return state;
};

/** True when Redis is configured (it may still be temporarily unavailable). */
export const isRedisConfigured = (): boolean => Boolean(state ?? initRedis());

/** Ready command client, or null when Redis is disabled or currently unavailable. */
export const getReadyCommandClient = (): RedisClient | null => {
  const current = state ?? initRedis();
  return current?.command.isReady ? current.command : null;
};

/** Async alias kept for existing callers. */
export const getCommandClient = async (): Promise<RedisClient | null> => getReadyCommandClient();

/** The dedicated pub/sub client (may not be ready yet), or null when Redis is disabled. */
export const getSubscriberClient = (): RedisClient | null => (state ?? initRedis())?.subscriber ?? null;

/** Called every time the subscriber becomes ready (initial connect and every reconnect). */
export const onSubscriberReady = (listener: () => void): (() => void) => {
  subscriberReadyListeners.add(listener);
  return () => subscriberReadyListeners.delete(listener);
};

/** Waits until the command client is ready (tests / scripts). */
export const waitForRedis = async (timeoutMs = 5_000): Promise<boolean> => {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    if (getReadyCommandClient() && state?.subscriber.isReady) return true;
    if (!isRedisConfigured()) return false;
    await new Promise((resolve) => setTimeout(resolve, 25));
  }
  return false;
};

/** Health probe: "disabled" | "ok" | "error". Never throws. */
export const pingRedis = async (timeoutMs = 1_000): Promise<"disabled" | "ok" | "error"> => {
  if (!isRedisConfigured()) return "disabled";
  const client = getReadyCommandClient();
  if (!client) return "error";
  try {
    let timer: NodeJS.Timeout | undefined;
    const timeout = new Promise<never>((_, reject) => {
      timer = setTimeout(() => reject(new Error("Redis ping timeout")), timeoutMs);
    });
    try {
      await Promise.race([client.ping(), timeout]);
    } finally {
      clearTimeout(timer);
    }
    return "ok";
  } catch {
    return "error";
  }
};

export const disconnectRedis = async (): Promise<void> => {
  const current = state;
  state = null;
  disabledUrl = undefined;
  if (!current) return;
  await Promise.allSettled(
    [current.command, current.subscriber].map(async (client) => {
      if (client.isOpen) {
        try {
          await client.close();
        } catch {
          client.destroy();
        }
      } else {
        try {
          client.destroy();
        } catch {
          // already closed
        }
      }
    }),
  );
};

/** Backwards-compatible helper (realtime used to own both clients). */
export const getRedisClients = async () => {
  const current = state ?? initRedis();
  if (!current || !current.command.isReady) return null;
  return { publisher: current.command, subscriber: current.subscriber };
};
