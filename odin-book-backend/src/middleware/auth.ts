import type { NextFunction, Request, Response } from "express";
import prisma from "../db/prisma.js";
import { AppError } from "../lib/AppError.js";
import { verifyAccessToken } from "../modules/auth/tokens.js";
import type { AuthUserPayload } from "../types/express.js";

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

/** Resolves a bearer token to the current user, or throws 401. */
export const authenticateToken = async (token: string): Promise<AuthUserPayload> => {
  const claims = verifyAccessToken(token);
  const user = await prisma.user.findUnique({ where: { id: claims.sub }, select: authUserSelect });
  if (!user || user.tokenVersion !== claims.tv) {
    throw AppError.unauthorized("Session is no longer valid, please sign in again");
  }
  return user;
};

/**
 * Bearer-token authentication. Loads the user from the DB on every request (fresh `req.user`),
 * rejects unknown users and revoked tokens (tokenVersion mismatch). Every failure is a 401.
 * Idempotent: a second call within the same request is a no-op.
 */
export const verifyToken = (req: Request, _res: Response, next: NextFunction): void => {
  if (authenticated.has(req)) {
    next();
    return;
  }

  let token: string;
  try {
    token = readBearer(req);
  } catch (error) {
    next(error);
    return;
  }

  authenticateToken(token).then(
    (user) => {
      req.user = user;
      authenticated.add(req);
      next();
    },
    (error: unknown) => next(error),
  );
};

export default verifyToken;
