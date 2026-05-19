import { createClient, type RedisClientType } from "redis";
import logger from "./logger.js";

const redisUrl = process.env.REDIS_URL;
const redisExplicitlySkipped = process.env.SKIP_REDIS === "true";

let publisher: RedisClientType | null = null;
let subscriber: RedisClientType | null = null;
let setupPromise: Promise<{
  publisher: RedisClientType;
  subscriber: RedisClientType;
} | null> | null = null;

let redisEnabled = Boolean(redisUrl) && !redisExplicitlySkipped;

export const getRedisClients = async () => {
  if (!redisEnabled) {
    return null;
  }

  if (publisher && subscriber) {
    return { publisher, subscriber };
  }

  if (!setupPromise) {
    setupPromise = (async () => {
      try {
        const client = createClient({
          url: redisUrl,
          socket: { reconnectStrategy: false },
        });
        const sub = client.duplicate();

        client.on("error", () => undefined);
        sub.on("error", () => undefined);

        await Promise.all([client.connect(), sub.connect()]);

        publisher = client as RedisClientType;
        subscriber = sub as RedisClientType;

        return { publisher, subscriber };
      } catch (error) {
        redisEnabled = false;
        publisher = null;
        subscriber = null;
        logger.warn(
          { code: (error as { code?: string }).code || "unknown" },
          "Redis unavailable; running with in-process bus",
        );
        return null;
      } finally {
        setupPromise = null;
      }
    })();
  }

  return setupPromise;
};

export const getCommandClient = async () => {
  const clients = await getRedisClients();
  return clients?.publisher ?? null;
};

export const disconnectRedis = async () => {
  await Promise.allSettled([publisher?.quit?.(), subscriber?.quit?.()]);
};
