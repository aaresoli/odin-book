import type { NextFunction, Request, Response } from "express";
import { Prisma } from "@prisma/client";
import { sql } from "../db/sql.js";
import { AppError } from "../lib/AppError.js";
import { verifyAccessToken, type SessionClaims } from "../modules/auth/tokens.js";
import type { AuthUserPayload } from "../types/express.js";
import { errorHandler } from "./errorHandler.js";

export const authUserSelect = {
  id: true,
  email: true,
  username: true,
  handler: true,
  avatar: true,
  about: true,
  banner: true,
  avatarPublicId: true,
  bannerPublicId: true,
  createdAt: true,
  isDemo: true,
  tokenVersion: true,
} as const;

const authenticated = new WeakSet<Request>();

const readBearer = (req: Request): string => {
  const header = req.headers.authorization;
  if (!header) throw AppError.unauthorized("Authorization header missing");
  const match = /^Bearer\s+(\S+)$/i.exec(header.trim());
  if (!match) throw AppError.unauthorized("Malformed authorization header");
  return match[1];
};

/** Every request runs this: a named prepared statement on the lean read pool (parsed once per connection). */
const loadUser = async (claims: SessionClaims): Promise<AuthUserPayload> => {
  const [user] = await sql<AuthUserPayload>(
    Prisma.sql`SELECT id, email, username, handler, avatar, about, banner, "avatarPublicId", "bannerPublicId",
                      "createdAt", "isDemo", "tokenVersion"
               FROM "User" WHERE id = ${claims.sub}`,
    { name: "auth-user" },
  );
  if (!user || user.tokenVersion !== claims.tv) {
    throw AppError.unauthorized("Session is no longer valid, please sign in again");
  }
  return user;
};

/** Resolves a bearer token to the current user, or throws 401. */
export const authenticateToken = async (token: string): Promise<AuthUserPayload> => loadUser(verifyAccessToken(token));

/** Methods whose handlers may run while the user lookup is still in flight (no side effects). */
const SPECULATIVE_METHODS = new Set(["GET", "HEAD"]);

/**
 * `req.user` while a read's user lookup is in flight: only the signed claims (`id`,
 * `tokenVersion`) are known. Reading any other field throws, so a handler can never act on
 * unverified profile data; such handlers use {@link currentUser}.
 */
const provisionalUser = (claims: SessionClaims): AuthUserPayload => {
  const user = { id: claims.sub, tokenVersion: claims.tv } as AuthUserPayload;
  for (const field of Object.keys(authUserSelect)) {
    if (field in user) continue;
    Object.defineProperty(user, field, {
      enumerable: false,
      get() {
        throw new Error(`req.user.${field} is not loaded yet; use \`await currentUser(req)\``);
      },
    });
  }
  return user;
};

/**
 * Holds the response until `ready` settles. On success it goes out unchanged; on failure the
 * handler's output is discarded and the auth error is sent instead, so a revoked or deleted
 * account never receives data. Wraps `res.end` (everything — `json`, `send`, 304s, errors —
 * ends there); it is installed after `compression`, so it runs before compression starts.
 */
const gateResponse = (req: Request, res: Response, ready: Promise<unknown>): void => {
  const end = res.end.bind(res) as (...a: unknown[]) => Response;
  res.end = function gatedEnd(this: Response, ...args: unknown[]) {
    res.end = end as Response["end"];
    ready.then(
      () => end(...args),
      (error: unknown) => {
        for (const name of ["content-type", "content-length", "etag", "last-modified", "cache-control"]) {
          res.removeHeader(name);
        }
        errorHandler(error, req, res, () => res.end());
      },
    );
    return this;
  } as Response["end"];
};

/** The fully loaded user (waits for an in-flight speculative lookup). */
export const currentUser = (req: Request): Promise<AuthUserPayload> => req.authReady ?? Promise.resolve(req.user);

/**
 * Bearer-token authentication. Loads the user from the DB on every request (fresh `req.user`),
 * rejects unknown users and revoked tokens (tokenVersion mismatch). Every failure is a 401.
 * Idempotent: a second call within the same request is a no-op.
 *
 * Reads (GET/HEAD) don't wait for the lookup: the token's signature already proves `sub`, so the
 * handler runs concurrently with the lookup (one DB round trip instead of two) and the response
 * is held until the lookup succeeds (see {@link gateResponse}). Writes wait, as before.
 */
export const verifyToken = (req: Request, res: Response, next: NextFunction): void => {
  if (authenticated.has(req)) {
    next();
    return;
  }

  let claims: SessionClaims;
  try {
    claims = verifyAccessToken(readBearer(req));
  } catch (error) {
    next(error);
    return;
  }

  const lookup = loadUser(claims);
  if (SPECULATIVE_METHODS.has(req.method)) {
    req.user = provisionalUser(claims);
    req.authReady = lookup.then((user) => {
      req.user = user;
      return user;
    });
    req.authReady.catch(() => undefined); // surfaced through the gated response
    gateResponse(req, res, req.authReady);
    authenticated.add(req);
    next();
    return;
  }

  lookup.then(
    (user) => {
      req.user = user;
      authenticated.add(req);
      next();
    },
    (error: unknown) => next(error),
  );
};

export default verifyToken;
