import type { Request, RequestHandler, Response } from "express";
import {
  ipKeyGenerator,
  MemoryStore,
  rateLimit,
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
  /**
   * Don't wait for the store: decide from the count the previous request for this key saw plus
   * this process's increments still in flight, and update the (shared) store in the background.
   * Removes a Redis round trip from every request. Exact within one process; across instances
   * the slack at the boundary is the requests other instances have in flight.
   */
  deferred?: boolean;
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
        return client.sendCommand<never>(args);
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

export const ipKey = (req: Request): string => `ip:${ipKeyGenerator(req.ip ?? "unknown")}`;

const resolveKey = (key: RateLimitKey, req: Request): string => {
  if (key === "ip") return ipKey(req);
  if (key === "user") return req.user?.id ? `user:${req.user.id}` : ipKey(req);
  const custom = key(req);
  return custom ? `k:${custom}` : ipKey(req);
};

const sendRateLimited = (req: Request, res: Response, message: string, retryAfterSeconds: number) => {
  res.setHeader("Retry-After", String(Math.max(1, retryAfterSeconds)));
  const requestId = getRequestId(req);
  res.status(429).json({ message, code: "rate_limited", ...(requestId ? { requestId } : {}) });
};

/** Bound the number of recently seen keys without scanning the cache on each eviction. */
const MAX_TRACKED_KEYS = 50_000;

const createDeferredRateLimiter = (opts: RateLimiterOptions): RequestHandler => {
  const keySource = opts.key ?? "ip";
  const message = opts.message ?? "Too many requests, please try again later";
  const store: Store = isRedisConfigured() ? new FallbackStore(`rl:${opts.name}:`) : new MemoryStore();
  void store.init?.({ windowMs: opts.windowMs } as Options);
  const seen = new Map<string, { hits: number; resetAt: number }>();

  const remember = (key: string, info: IncrementResponse) => {
    const resetAt = info.resetTime?.getTime() ?? Date.now() + opts.windowMs;
    const prev = seen.get(key);
    // Answers can arrive out of order: within a window the count only grows.
    const hits = prev && prev.resetAt > Date.now() ? Math.max(prev.hits, info.totalHits) : info.totalHits;
    seen.delete(key);
    if (seen.size >= MAX_TRACKED_KEYS) seen.delete(seen.keys().next().value as string);
    seen.set(key, { hits, resetAt });
  };

  // Increments this process has sent but not heard back from: a burst from one client is
  // counted at once instead of passing while the store's answers are in flight.
  const inFlight = new Map<string, number>();

  return (req, res, next) => {
    const key = resolveKey(keySource, req);
    const now = Date.now();
    const last = seen.get(key);
    const pending = (inFlight.get(key) ?? 0) + 1;
    inFlight.set(key, pending);
    const settle = () => {
      const left = (inFlight.get(key) ?? 1) - 1;
      if (left > 0) inFlight.set(key, left);
      else inFlight.delete(key);
    };
    void Promise.resolve(store.increment(key)).then(
      (info) => {
        remember(key, info);
        settle();
      },
      (error: unknown) => {
        settle();
        logger.debug({ err: error }, "Deferred rate-limit increment failed");
      },
    );
    // This request is at least hit `last.hits + pending` (the store's last answer plus every
    // increment still in flight, this one included).
    const known = last && last.resetAt > now ? last.hits : 0;
    if (known + pending > opts.limit) {
      const resetAt = last && last.resetAt > now ? last.resetAt : now + opts.windowMs;
      sendRateLimited(req, res, message, Math.ceil((resetAt - now) / 1000));
      return;
    }
    next();
  };
};

export const createRateLimiter = (opts: RateLimiterOptions): RequestHandler => {
  if (opts.enabled === false) return noop;
  if (opts.deferred) return createDeferredRateLimiter(opts);

  const keySource = opts.key ?? "ip";
  const message = opts.message ?? "Too many requests, please try again later";

  return rateLimit({
    windowMs: opts.windowMs,
    limit: opts.limit,
    // Only `Retry-After` on 429s (set below): the SPA reads nothing else, and the draft
    // `RateLimit*` headers cost ~70 bytes on every response.
    standardHeaders: false,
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
        ? Math.ceil((info.resetTime.getTime() - Date.now()) / 1000)
        : Math.ceil(options.windowMs / 1000);
      sendRateLimited(req, res, message, retryAfter);
    },
  });
};
