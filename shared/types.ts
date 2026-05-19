/**
 * Re-exports schema-inferred types for consumers that prefer `from "@shared/types"`.
 */
export type { LoginInput, RegisterInput } from "./schemas/auth.js";
export type { SendMessageInput } from "./schemas/messages.js";
export type {
  CreatePostInput,
  FeedType,
  MediaItem,
  ProfileTab,
} from "./schemas/posts.js";
export type { UpdateProfileInput } from "./schemas/users.js";

export type {
  AuthUser,
  PublicUser,
  RealtimeEvent,
  RealtimeEventName,
} from "./index.js";
