import type { RequestHandler } from "express";
import rateLimit from "express-rate-limit";
import { RedisStore } from "rate-limit-redis";
import { getCommandClient } from "./redis.js";

export type RedisAwareLimiterOptions = {
  /** Namespace for Redis keys (must be unique per limiter). */
  prefix: string;
  windowMs: number;
  limit: number;
  message?: object;
};

export async function makeRedisAwareLimiter(
  opts: RedisAwareLimiterOptions,
): Promise<RequestHandler> {
  const client = await getCommandClient();
  const store = client
    ? new RedisStore({
        prefix: opts.prefix,
        sendCommand: (...args: string[]) =>
          client.sendCommand(args),
      })
    : undefined;

  return rateLimit({
    windowMs: opts.windowMs,
    limit: opts.limit,
    standardHeaders: true,
    legacyHeaders: false,
    message: opts.message ?? { message: "Too many requests" },
    ...(store ? { store } : {}),
  });
}
