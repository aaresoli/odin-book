import type { Request, RequestHandler } from "express";
import { createRateLimiter, ipKey } from "../lib/rateLimitFactory.js";

/**
 * Every limiter used by the API, built once per app (see `buildApp`).
 *
 * Per-user write limiters are applied by **method + path** at the API router level (after
 * `verifyToken`), so domain routers don't have to wire them and can't forget to. Paths are
 * matched case-insensitively against the full `/api/...` path with an optional trailing slash.
 */

const MINUTE = 60_000;
const HOUR = 60 * MINUTE;

type Rule = {
  name: string;
  methods: string[];
  path: RegExp;
  windowMs: number;
  limit: number;
  message: string;
  /** Decide without waiting for Redis (see `RateLimiterOptions.deferred`). */
  deferred?: boolean;
};

const ID = "[^/]+";

export const USER_RATE_LIMIT_RULES: Rule[] = [
  {
    name: "post-create",
    methods: ["POST"],
    path: /^\/api\/post\/?$/i,
    windowMs: 10 * MINUTE,
    limit: 30,
    message: "You're posting too fast. Try again in a few minutes.",
  },
  {
    name: "dm-send",
    methods: ["POST"],
    path: new RegExp(`^/api/messages/(?!conversations/?$)${ID}/?$`, "i"),
    windowMs: 10 * MINUTE,
    limit: 60,
    message: "You're sending messages too fast.",
  },
  {
    name: "dm-typing",
    methods: ["POST"],
    path: new RegExp(`^/api/messages/${ID}/typing/?$`, "i"),
    windowMs: MINUTE,
    limit: 60,
    message: "Too many typing events.",
  },
  {
    name: "relationships",
    methods: ["POST", "PUT", "DELETE"],
    path: new RegExp(`^/api/user/${ID}/(follow|mute|block)/?$`, "i"),
    windowMs: HOUR,
    limit: 100,
    message: "Too many follow, mute or block changes. Try again later.",
  },
  {
    name: "reports",
    methods: ["POST"],
    path: new RegExp(`^/api/(post|user)/${ID}/report/?$`, "i"),
    windowMs: HOUR,
    limit: 20,
    message: "Too many reports. Try again later.",
  },
  {
    name: "search",
    methods: ["GET"],
    path: /^\/api\/(post|user)\/search\/?$/i,
    windowMs: MINUTE,
    limit: 60,
    message: "Too many searches. Slow down a little.",
    // A cost guard (the search pool is the real bulkhead), and in-flight counting stops bursts.
    deferred: true,
  },
  {
    name: "uploads-sign",
    methods: ["POST"],
    path: /^\/api\/uploads\/sign\/?$/i,
    windowMs: HOUR,
    limit: 100,
    message: "Too many upload requests. Try again later.",
  },
];

/**
 * The path Express routes on, e.g. `/api/post/123/like`. Not `originalUrl`: that is the request
 * target as sent, which may be absolute (`http://host/api/post`) or carry a fragment. A mounted
 * router's `/` also matches a doubled trailing slash (`/api/post//`), so that is reduced to one.
 */
export const fullPath = (req: Request): string => (req.baseUrl + req.path).replace(/\/\/$/, "/");

export type RateLimiters = {
  /** Coarse per-IP limiter for everything under /api. */
  api: RequestHandler;
  /** Per-IP limiter for login/register. */
  auth: RequestHandler;
  /** Per-IP register limiter (account creation / enumeration cost). */
  register: RequestHandler;
  /** Per-account failed-login limiter (keyed by normalized email). */
  loginAccount: RequestHandler;
  /** Per-IP limiter for the legacy uploads router argument. */
  upload: RequestHandler;
  /** Per-user limiter for realtime tickets. */
  realtimeTicket: RequestHandler;
  /** Per-user write limiters dispatched by method + path (mount after verifyToken). */
  userWrites: RequestHandler;
};

const loginEmail = (req: Request): string | undefined => {
  const email = (req.body as { email?: unknown } | undefined)?.email;
  return typeof email === "string" && email.trim() ? email.trim().toLowerCase() : undefined;
};

/** Failed sign-ins per account *from one network*: an attacker can't lock the owner out (R1-06). */
const loginAccountNetworkKey = (req: Request): string | undefined => {
  const email = loginEmail(req);
  return email ? `login:${email}|${ipKey(req)}` : undefined;
};

/** Generous per-account ceiling across all networks (slows distributed guessing). */
const loginAccountKey = (req: Request): string | undefined => {
  const email = loginEmail(req);
  return email ? `login:${email}` : undefined;
};

/** Runs `first`, then `second` (unless `first` responded or failed). */
const chain =
  (first: RequestHandler, second: RequestHandler): RequestHandler =>
  (req, res, next) => {
    first(req, res, (err?: unknown) => {
      if (err) {
        next(err);
        return;
      }
      second(req, res, next);
    });
  };

export const createRateLimiters = (enabled: boolean): RateLimiters => {
  const ruleLimiters = USER_RATE_LIMIT_RULES.map((rule) => ({
    rule,
    limiter: createRateLimiter({
      name: `user:${rule.name}`,
      windowMs: rule.windowMs,
      limit: rule.limit,
      key: "user",
      message: rule.message,
      enabled,
      deferred: rule.deferred,
    }),
  }));

  // Generic per-user cap on all writes (likes, reposts, bookmarks, edits, ...). Coarse, so
  // deferred: it never adds a Redis round trip to a write (the specific rules above stay exact).
  const anyWrite = createRateLimiter({
    name: "user:writes",
    windowMs: 15 * MINUTE,
    limit: 600,
    key: "user",
    enabled,
    deferred: true,
  });

  const userWrites: RequestHandler = (req, res, next) => {
    const path = fullPath(req);
    // Express answers HEAD with the GET handler, so it costs the same.
    const method = req.method === "HEAD" ? "GET" : req.method;
    const matched = ruleLimiters.find(({ rule }) => rule.methods.includes(method) && rule.path.test(path));
    const isWrite = !["GET", "HEAD", "OPTIONS"].includes(req.method);

    const runGeneric = () => (isWrite ? anyWrite(req, res, next) : next());
    if (!matched) {
      runGeneric();
      return;
    }
    matched.limiter(req, res, (err?: unknown) => {
      if (err) {
        next(err);
        return;
      }
      runGeneric();
    });
  };

  return {
    // Coarse per-IP guard on every request: deferred, so it never adds a Redis round trip.
    api: createRateLimiter({ name: "api", windowMs: 15 * MINUTE, limit: 1000, enabled, deferred: true }),
    auth: createRateLimiter({
      name: "auth",
      windowMs: 15 * MINUTE,
      limit: 30,
      message: "Too many auth attempts, slow down",
      enabled,
    }),
    register: createRateLimiter({
      name: "register",
      windowMs: HOUR,
      limit: 10,
      message: "Too many sign-ups from this network. Try again later.",
      enabled,
    }),
    loginAccount: chain(
      createRateLimiter({
        name: "login-account-network",
        windowMs: 15 * MINUTE,
        limit: 10,
        key: loginAccountNetworkKey,
        skipSuccessfulRequests: true,
        message: "Too many failed sign-in attempts for this account. Try again later.",
        enabled,
      }),
      createRateLimiter({
        name: "login-account",
        windowMs: HOUR,
        limit: 100,
        key: loginAccountKey,
        skipSuccessfulRequests: true,
        message: "Too many failed sign-in attempts for this account. Try again later.",
        enabled,
      }),
    ),
    upload: createRateLimiter({ name: "upload", windowMs: 15 * MINUTE, limit: 120, enabled }),
    realtimeTicket: createRateLimiter({
      name: "user:realtime-ticket",
      windowMs: MINUTE,
      limit: 30,
      key: "user",
      enabled,
    }),
    userWrites,
  };
};
