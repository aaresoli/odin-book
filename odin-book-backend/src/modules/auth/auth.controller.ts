import bcrypt from "bcrypt";
import type { Request, Response } from "express";
import type { z } from "zod";
import { changePasswordSchema, loginSchema, registerSchema } from "../../../../shared/schemas/auth.js";
import prisma from "../../db/prisma.js";
import { AppError } from "../../lib/AppError.js";
import { publishRealtimeEvent } from "../../lib/realtime.js";
import logger from "../../lib/logger.js";
import { isRecordNotFound, isUniqueViolation } from "../../lib/prismaErrors.js";
import { currentUser } from "../../middleware/auth.js";
import { assertNotDemo } from "../../middleware/demoGuard.js";
import type { AuthUserPayload } from "../../types/express.js";
import { signAccessToken } from "./tokens.js";

export const BCRYPT_COST = 12;

/**
 * Precomputed cost-12 hash of a random string. Compared against when the email is unknown so
 * "no such user" and "wrong password" take the same time (SEC-12).
 */
const DUMMY_HASH = "$2b$12$BKjvZiPUycqFIeT/LCI.K.E1ZObGUPGitYoJj3wOGSQs7QEiiyokO";

const authUserFields = {
  id: true,
  email: true,
  username: true,
  handler: true,
  avatar: true,
  banner: true,
  about: true,
  createdAt: true,
  isDemo: true,
} as const;

export type AuthUserResponse = {
  id: string;
  email: string;
  username: string;
  handler: string;
  avatar: string | null;
  banner: string | null;
  about: string | null;
  createdAt: Date;
  isDemo: boolean;
};

/** The public `AuthUser` shape (PLAN §3). */
export const toAuthUser = (user: Pick<AuthUserPayload, keyof AuthUserResponse>): AuthUserResponse => ({
  id: user.id,
  email: user.email,
  username: user.username,
  handler: user.handler,
  avatar: user.avatar,
  banner: user.banner,
  about: user.about,
  createdAt: user.createdAt,
  isDemo: user.isDemo,
});

const parse = <S extends z.ZodType>(schema: S, input: unknown): z.infer<S> => {
  // Express 5 leaves `req.body` undefined when a request has no body.
  const result = schema.safeParse(input ?? {});
  if (!result.success) {
    throw AppError.validation(result.error.issues[0]?.message || "Invalid input", result.error.flatten());
  }
  return result.data;
};

export const login = async (req: Request, res: Response): Promise<void> => {
  const { email, password } = parse(loginSchema, req.body);

  const user = await prisma.user.findUnique({
    where: { email },
    select: { ...authUserFields, password: true, tokenVersion: true },
  });

  const matches = await bcrypt.compare(password, user?.password ?? DUMMY_HASH);
  if (!user || !matches) {
    throw AppError.unauthorized("Invalid email or password");
  }

  // Transparently upgrade legacy (cost < 12) hashes, unless the password was replaced since it was
  // read: writing then would bring the old one back. The token below needs no such check: it
  // carries the token version read with the hash, which a password change has made stale.
  if (bcrypt.getRounds(user.password) < BCRYPT_COST) {
    try {
      await prisma.user.updateMany({
        where: { id: user.id, password: user.password },
        data: { password: await bcrypt.hash(password, BCRYPT_COST) },
      });
    } catch (error) {
      logger.warn({ err: error }, "Failed to upgrade password hash");
    }
  }

  res.json({ token: signAccessToken(user), user: toAuthUser(user) });
};

export const register = async (req: Request, res: Response): Promise<void> => {
  const { email, password, username, handler } = parse(registerSchema, req.body);

  const [existingEmail, existingHandler] = await Promise.all([
    prisma.user.findUnique({ where: { email }, select: { id: true } }),
    prisma.user.findUnique({ where: { handler }, select: { id: true } }),
  ]);

  if (existingEmail) throw AppError.conflict("Email already in use");
  if (existingHandler) throw AppError.conflict("Handle already taken");

  const hashed = await bcrypt.hash(password, BCRYPT_COST);

  let user;
  try {
    user = await prisma.user.create({
      data: { email, username, password: hashed, handler },
      select: { ...authUserFields, tokenVersion: true },
    });
  } catch (error) {
    if (isUniqueViolation(error, "email")) throw AppError.conflict("Email already in use");
    if (isUniqueViolation(error, "handler")) throw AppError.conflict("Handle already taken");
    throw error;
  }

  res.status(201).json({ success: true, token: signAccessToken(user), user: toAuthUser(user) });
};

/** `GET /api/auth/verify-token` and `GET /api/auth/me`: the current user (bare AuthUser). */
export const getUser = async (req: Request, res: Response): Promise<void> => {
  res.json(toAuthUser(await currentUser(req)));
};

/** `POST /api/auth/password`: verifies the current password, revokes every other session. */
/**
 * Ends the user's open realtime streams that were opened under an older token version, on every
 * instance (R1-01). Never throws: the DB bump already revoked the tokens and tickets.
 */
const revokeRealtimeSessions = (userId: string, tokenVersion: number): Promise<void> =>
  publishRealtimeEvent(userId, "session:revoked", { tokenVersion });

export const changePassword = async (req: Request, res: Response): Promise<void> => {
  assertNotDemo(req);
  const { currentPassword, newPassword } = parse(changePasswordSchema, req.body);

  const current = await prisma.user.findUnique({
    where: { id: req.user.id },
    select: { password: true },
  });
  if (!current) throw AppError.unauthorized("Session is no longer valid, please sign in again");

  if (!(await bcrypt.compare(currentPassword, current.password))) {
    throw new AppError("Current password is incorrect", 400, "invalid_password");
  }

  const password = await bcrypt.hash(newPassword, BCRYPT_COST);
  let updated;
  try {
    // Only over the hash verified above: a concurrent change (or a login's hash upgrade) wins.
    updated = await prisma.user.update({
      where: { id: req.user.id, password: current.password },
      data: { password, tokenVersion: { increment: 1 } },
      select: { id: true, tokenVersion: true },
    });
  } catch (error) {
    if (isRecordNotFound(error)) throw AppError.conflict("Your account was just updated elsewhere. Please try again.");
    throw error;
  }

  await revokeRealtimeSessions(updated.id, updated.tokenVersion);
  res.json({ token: signAccessToken(updated) });
};

/** `POST /api/auth/logout-all`: revokes every token of the current user (including this one). */
export const logoutAll = async (req: Request, res: Response): Promise<void> => {
  assertNotDemo(req);
  const updated = await prisma.user.update({
    where: { id: req.user.id },
    data: { tokenVersion: { increment: 1 } },
    select: { id: true, tokenVersion: true },
  });
  await revokeRealtimeSessions(updated.id, updated.tokenVersion);
  res.status(204).end();
};
