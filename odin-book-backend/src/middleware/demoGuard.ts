import type { Request, RequestHandler } from "express";
import { AppError } from "../lib/AppError.js";
import { fullPath } from "./rateLimits.js";

/**
 * D13: the shared demo account may post text, like, repost, bookmark, follow and DM, but may
 * not change its identity/credentials or upload media. Blocked actions → 403 `demo_read_only`.
 * Matched by method + full path (case-insensitive, optional trailing slash).
 */
export const DEMO_BLOCKED_ROUTES: { methods: string[]; path: RegExp }[] = [
  { methods: ["PATCH", "PUT", "POST"], path: /^\/api\/user\/me\/?$/i },
  { methods: ["POST", "PATCH", "PUT"], path: /^\/api\/user\/edit\/?$/i },
  { methods: ["POST"], path: /^\/api\/uploads\/sign\/?$/i },
  { methods: ["POST"], path: /^\/api\/auth\/password\/?$/i },
  { methods: ["POST"], path: /^\/api\/auth\/logout-all\/?$/i },
];

export const isDemoBlocked = (req: Request): boolean => {
  const path = fullPath(req);
  return DEMO_BLOCKED_ROUTES.some((route) => route.methods.includes(req.method) && route.path.test(path));
};

/** For use inside controllers (defence in depth, or for payload-level rules like media). */
export const assertNotDemo = (req: Request, message?: string): void => {
  if (req.user?.isDemo) throw AppError.demoReadOnly(message);
};

/** Mount after `verifyToken`. */
export const demoGuard: RequestHandler = (req, _res, next) => {
  if (req.user?.isDemo && isDemoBlocked(req)) {
    next(AppError.demoReadOnly());
    return;
  }
  next();
};

export default demoGuard;
