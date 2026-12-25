import jwt, { type JwtPayload } from "jsonwebtoken";
import { getEnv } from "../../config/env.js";
import { AppError } from "../../lib/AppError.js";

/**
 * Session tokens (D1): HS256, claims `{ sub, tv }` only, `iss`/`aud` pinned, 7-day expiry.
 * `tv` is `User.tokenVersion`; bumping it revokes every outstanding token of that user.
 */

export const JWT_ISSUER = "odin-book";
export const JWT_AUDIENCE = "odin-book-web";
export const JWT_EXPIRES_IN = "7d";
const ALGORITHM = "HS256" as const;

export type SessionClaims = { sub: string; tv: number };

export const signAccessToken = (user: { id: string; tokenVersion: number }): string =>
  jwt.sign({ tv: user.tokenVersion }, getEnv().JWT_SECRET, {
    algorithm: ALGORITHM,
    subject: user.id,
    issuer: JWT_ISSUER,
    audience: JWT_AUDIENCE,
    expiresIn: JWT_EXPIRES_IN,
  });

/** Verifies signature, algorithm, issuer, audience, expiry and claim shape. Throws 401. */
export const verifyAccessToken = (token: string): SessionClaims => {
  let decoded: string | JwtPayload;
  try {
    decoded = jwt.verify(token, getEnv().JWT_SECRET, {
      algorithms: [ALGORITHM],
      issuer: JWT_ISSUER,
      audience: JWT_AUDIENCE,
    });
  } catch (error) {
    if (error instanceof jwt.TokenExpiredError) {
      throw AppError.unauthorized("Session expired, please sign in again");
    }
    throw AppError.unauthorized("Invalid token");
  }

  if (
    typeof decoded !== "object" ||
    typeof decoded.sub !== "string" ||
    decoded.sub.length === 0 ||
    typeof decoded.tv !== "number" ||
    !Number.isInteger(decoded.tv)
  ) {
    throw AppError.unauthorized("Invalid token");
  }

  return { sub: decoded.sub, tv: decoded.tv };
};
