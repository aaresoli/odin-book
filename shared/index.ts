export * from "./schemas/auth.js";
export * from "./schemas/posts.js";
export * from "./schemas/users.js";
export * from "./schemas/messages.js";

export type RealtimeEventName =
  | "notification"
  | "message"
  | "message:read"
  | "message:typing"
  | "presence";

export interface RealtimeEvent<T = unknown> {
  event: RealtimeEventName;
  payload: T;
}

export interface PublicUser {
  id: string;
  username: string;
  handler: string;
  avatar: string | null;
  banner?: string | null;
  about?: string | null;
  createdAt?: string;
}

export interface AuthUser extends PublicUser {
  email: string;
  avatarPublicId?: string | null;
  bannerPublicId?: string | null;
}
