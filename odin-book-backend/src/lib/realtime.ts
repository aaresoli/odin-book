import { EventEmitter } from "events";
import { disconnectRedis, getRedisClients } from "./redis.js";
import logger from "./logger.js";

export type RealtimeEvent =
  | "notification"
  | "message"
  | "message:read"
  | "message:typing"
  | "presence";

export interface RealtimeMessage<T = unknown> {
  event: RealtimeEvent;
  payload: T;
}

type Listener = (message: RealtimeMessage) => void;

const realtimeBus = new EventEmitter();
realtimeBus.setMaxListeners(200);

const realtimeListeners = new Map<string, Set<Listener>>();
const REDIS_CHANNEL_PREFIX = "odin-book:realtime:user:";

const getChannelName = (userId: string) => `${REDIS_CHANNEL_PREFIX}${userId}`;

const getChannelListenerSet = (channel: string): Set<Listener> => {
  if (!realtimeListeners.has(channel)) {
    realtimeListeners.set(channel, new Set());
  }
  return realtimeListeners.get(channel) as Set<Listener>;
};

export const publishRealtimeEvent = async <T>(
  userId: string,
  event: RealtimeEvent,
  payload: T,
): Promise<void> => {
  const channel = getChannelName(userId);
  const message: RealtimeMessage<T> = { event, payload };

  try {
    const clients = await getRedisClients();
    if (clients) {
      await clients.publisher.publish(channel, JSON.stringify(message));
      return;
    }
  } catch (error) {
    logger.warn({ err: error }, "Realtime publish failed; using in-process bus");
  }

  realtimeBus.emit(channel, message);
};

export const subscribeToRealtimeEvents = async (
  userId: string,
  listener: Listener,
): Promise<() => Promise<void>> => {
  const channel = getChannelName(userId);

  try {
    const clients = await getRedisClients();
    if (clients) {
      const listeners = getChannelListenerSet(channel);
      listeners.add(listener);

      if (listeners.size === 1) {
        await clients.subscriber.subscribe(channel, (rawMessage) => {
          try {
            const parsed = JSON.parse(rawMessage) as RealtimeMessage;
            const channelListeners = realtimeListeners.get(channel);
            channelListeners?.forEach((l) => l(parsed));
          } catch (error) {
            logger.warn({ err: error }, "Failed to parse realtime message");
          }
        });
      }

      return async () => {
        const channelListeners = realtimeListeners.get(channel);
        if (!channelListeners) return;

        channelListeners.delete(listener);
        if (channelListeners.size === 0) {
          realtimeListeners.delete(channel);
          await clients.subscriber.unsubscribe(channel);
        }
      };
    }
  } catch (error) {
    logger.warn({ err: error }, "Realtime subscription failed; using in-process bus");
  }

  realtimeBus.on(channel, listener);
  return async () => {
    realtimeBus.off(channel, listener);
  };
};

const PRESENCE_KEY = "presence:online";
const PRESENCE_TTL_SECONDS = 60;

export const markUserOnline = async (userId: string): Promise<void> => {
  try {
    const clients = await getRedisClients();
    if (!clients) return;
    await clients.publisher.set(`presence:user:${userId}`, "1", {
      EX: PRESENCE_TTL_SECONDS,
    });
    await clients.publisher.sAdd(PRESENCE_KEY, userId);
  } catch (error) {
    logger.warn({ err: error }, "Failed to set presence");
  }
};

export const markUserOffline = async (userId: string): Promise<void> => {
  try {
    const clients = await getRedisClients();
    if (!clients) return;
    await clients.publisher.del(`presence:user:${userId}`);
    await clients.publisher.sRem(PRESENCE_KEY, userId);
  } catch (error) {
    logger.warn({ err: error }, "Failed to clear presence");
  }
};

export const getOnlineUsers = async (userIds: string[]): Promise<string[]> => {
  if (userIds.length === 0) return [];
  try {
    const clients = await getRedisClients();
    if (!clients) return [];
    const results = await Promise.all(
      userIds.map((id) => clients.publisher.exists(`presence:user:${id}`)),
    );
    return userIds.filter((_id, index) => results[index] === 1);
  } catch (error) {
    logger.warn({ err: error }, "Failed to read presence");
    return [];
  }
};

export const disconnectRealtime = async () => {
  await disconnectRedis();
};

export default realtimeBus;
