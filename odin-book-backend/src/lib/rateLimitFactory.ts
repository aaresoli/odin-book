import type { Request, RequestHandler } from "express";
import rateLimit, {
  ipKeyGenerator,
  MemoryStore,
  type IncrementResponse,
  type Options,
  type Store,
} from "express-rate-limit";
import { RedisStore } from "rate-limit-redis";
import { getRequestId } from "../middleware/requestId.js";
import logger from "./logger.js";
import { getReadyCommandClient, isRedisConfigured } from "./redis.js";

/**
 * Rate limiting (SEC-08, D15):
 * - Redis-backed when Redis is ready; per-process memory store otherwise. A store error never
 *   fails the request (fail open: `passOnStoreError`), so a Redis outage can't 500 the API.
 * - Keys: client IP (honours `trust proxy`, IPv6 /56 grouping), the authenticated user id, or a
 *   custom key (e.g. the login email).
 * - `enabled: false` (RATE_LIMITS=off outside production) turns limiters into no-ops.
 */

export type RateLimitKey = "ip" | "user" | ((req: Request) => string | undefined);

export type RateLimiterOptions = {
  /** Unique name; used as the Redis key prefix `rl:<name>:`. */
  name: string;
  windowMs: number;
  limit: number;
  key?: RateLimitKey;
  message?: string;
  /** Don't count requests that end with status < 400 (e.g. failed-login limiter). */
  skipSuccessfulRequests?: boolean;
  enabled?: boolean;
};

const noop: RequestHandler = (_req, _res, next) => next();

/** Memory store fallback + Redis store, selected per call by Redis readiness. */
export class FallbackStore implements Store {
  private readonly memory = new MemoryStore();
  private readonly redis: RedisStore;
  prefix: string;
  localKeys = false;

  constructor(prefix: string) {
    this.prefix = prefix;
    this.redis = new RedisStore({
      prefix,
      sendCommand: (...args: string[]) => {
        const client = getReadyCommandClient();
        if (!client) return Promise.reject(new Error("Redis unavailable"));
        return client.sendCommand(args) as Promise<never>;
      },
    });
  }

  init(options: Options): void {
    this.memory.init(options);
    // RedisStore.init eagerly loads its Lua scripts; when Redis is down at boot that promise
    // rejects. The store reloads scripts on first use, so the failure only needs swallowing
    // (an unhandled rejection would crash the process).
    Promise.resolve(this.redis.init(options)).catch((error: unknown) => {
      logger.debug({ err: error }, "Rate-limit scripts not loaded yet; will load on first use");
    });
  }

  private useRedis(): boolean {
    return getReadyCommandClient() !== null;
  }

  async increment(key: string): Promise<IncrementResponse> {
    if (this.useRedis()) {
      try {
        return await this.redis.increment(key);
      } catch (error) {
        logger.debug({ err: error }, "Redis rate-limit store failed; using memory store");
      }
    }
    return this.memory.increment(key);
  }

  async decrement(key: string): Promise<void> {
    if (this.useRedis()) {
      try {
        await this.redis.decrement(key);
        return;
      } catch {
        // fall through
      }
    }
    await this.memory.decrement(key);
  }

  async resetKey(key: string): Promise<void> {
    await Promise.allSettled([this.memory.resetKey(key), this.useRedis() ? this.redis.resetKey(key) : undefined]);
  }

  shutdown(): void {
    this.memory.shutdown();
  }
}

const ipKey = (req: Request): string => `ip:${ipKeyGenerator(req.ip ?? "unknown")}`;

const resolveKey = (key: RateLimitKey, req: Request): string => {
  if (key === "ip") return ipKey(req);
  if (key === "user") return req.user?.id ? `user:${req.user.id}` : ipKey(req);
  const custom = key(req);
  return custom ? `k:${custom}` : ipKey(req);
};

export const createRateLimiter = (opts: RateLimiterOptions): RequestHandler => {
  if (opts.enabled === false) return noop;

  const keySource = opts.key ?? "ip";
  const message = opts.message ?? "Too many requests, please try again later";

  return rateLimit({
    windowMs: opts.windowMs,
    limit: opts.limit,
    standardHeaders: "draft-7",
    legacyHeaders: false,
    passOnStoreError: true,
    skipSuccessfulRequests: opts.skipSuccessfulRequests ?? false,
    store: isRedisConfigured() ? new FallbackStore(`rl:${opts.name}:`) : new MemoryStore(),
    keyGenerator: (req) => resolveKey(keySource, req),
    // Our keys are built explicitly; don't warn about the IPv6 / trust-proxy heuristics.
    validate: { keyGeneratorIpFallback: false, trustProxy: false, xForwardedForHeader: false },
    handler: (req, res, _next, options) => {
      const info = (req as Request & { rateLimit?: { resetTime?: Date } }).rateLimit;
      const retryAfter = info?.resetTime
        ? Math.max(1, Math.ceil((info.resetTime.getTime() - Date.now()) / 1000))
        : Math.ceil(options.windowMs / 1000);
      res.setHeader("Retry-After", String(retryAfter));
      const requestId = getRequestId(req);
      res.status(429).json({ message, code: "rate_limited", ...(requestId ? { requestId } : {}) });
    },
  });
};

/** @deprecated use `createRateLimiter`; kept for callers that still await a limiter. */
export async function makeRedisAwareLimiter(opts: {
  prefix: string;
  windowMs: number;
  limit: number;
  message?: { message?: string };
}): Promise<RequestHandler> {
  return createRateLimiter({
    name: opts.prefix.replace(/^rl:/, ""),
    windowMs: opts.windowMs,
    limit: opts.limit,
    message: opts.message?.message,
  });
}
