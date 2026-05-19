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
}

declare global {
  namespace Express {
    interface Request {
      user: AuthUserPayload;
    }
  }
}

export {};
