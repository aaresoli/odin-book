import type { NextFunction, Request, Response } from "express";
import jwt from "jsonwebtoken";
import { AppError } from "../lib/AppError.js";
import type { AuthUserPayload } from "../types/express.js";

const tokenUserFields: (keyof AuthUserPayload)[] = [
  "id",
  "email",
  "username",
  "handler",
  "avatar",
  "about",
  "banner",
  "avatarPublicId",
  "bannerPublicId",
];

const buildUserFromDecoded = (decoded: jwt.JwtPayload): AuthUserPayload => {
  const user = {} as AuthUserPayload;
  for (const field of tokenUserFields) {
    (user as unknown as Record<string, unknown>)[field] =
      (decoded as Record<string, unknown>)[field] ?? null;
  }
  return user;
};

export const verifyToken = (req: Request, _res: Response, next: NextFunction): void => {
  const authHeader = req.headers.authorization;

  if (!authHeader) {
    throw AppError.unauthorized("Authorization header missing");
  }

  const tokenParts = authHeader.split(" ");

  if (tokenParts.length !== 2 || tokenParts[0] !== "Bearer") {
    throw AppError.unauthorized("Malformed authorization header");
  }

  const token = tokenParts[1];

  try {
    const decoded = jwt.verify(token, process.env.JWT_SECRET as string);

    if (!decoded || typeof decoded !== "object" || !("id" in decoded)) {
      throw AppError.unauthorized("Invalid token payload");
    }

    req.user = buildUserFromDecoded(decoded as jwt.JwtPayload);
    next();
  } catch (error) {
    if (error instanceof AppError) {
      throw error;
    }
    throw AppError.forbidden("Invalid or expired token");
  }
};

export default verifyToken;
