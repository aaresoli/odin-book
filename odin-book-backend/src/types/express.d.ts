/**
 * The authenticated user, loaded fresh from the database on every request by `verifyToken`
 * (never trusted from token claims, except `id`/`tokenVersion` from the verified signature
 * while a read's lookup is in flight). Field names are stable for domain code.
 */
export interface AuthUserPayload {
  id: string;
  email: string;
  username: string;
  handler: string;
  avatar: string | null;
  about: string | null;
  banner: string | null;
  avatarPublicId: string | null;
  bannerPublicId: string | null;
  createdAt: Date;
  isDemo: boolean;
  tokenVersion: number;
}

declare global {
  namespace Express {
    interface Request {
      user: AuthUserPayload;
      /**
       * Set by `verifyToken` on reads, whose handlers run while the user lookup is in flight
       * (`req.user` then only has `id` and `tokenVersion`). Use `currentUser(req)`.
       */
      authReady?: Promise<AuthUserPayload>;
    }
  }
}

export {};
