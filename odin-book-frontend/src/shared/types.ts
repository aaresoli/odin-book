import type {
  Media as ApiMedia,
  Post as ApiPost,
  PostCounts as ApiPostCounts,
} from "@shared/types";

export type MediaType = "IMAGE" | "VIDEO" | "GIF";

/** @deprecated use `Media` from `@shared/types`. */
export type MediaItem = ApiMedia;

export interface PublicUser {
  id: string;
  username: string;
  handler: string;
  avatar: string | null;
  banner?: string | null;
  about?: string | null;
  createdAt?: string;
  followers?: Array<{ followerId: string }>;
  following?: Array<{ followingId: string }>;
  _count?: {
    followers: number;
    following: number;
    posts?: number;
  };
}

export interface AuthUser extends PublicUser {
  email: string;
  avatarPublicId?: string | null;
  bannerPublicId?: string | null;
}

export interface PostAuthor {
  id: string;
  username: string;
  handler: string;
  avatar: string | null;
  banner?: string | null;
}

/** @deprecated use `PostCounts` from `@shared/types`. */
export type PostCounts = ApiPostCounts;

/** @deprecated use `Post` (or `FeedItem`) from `@shared/types`. */
export type Post = ApiPost;

export type NotificationType = "LIKE" | "REPOST" | "FOLLOW" | "REPLY" | "MENTION";

export interface NotificationItem {
  id: string;
  type: NotificationType;
  content: string;
  isRead: boolean;
  createdAt: string;
  actor: PostAuthor | null;
  postId: string | null;
  post: { id: string; content: string | null } | null;
}

export interface MessageItem {
  id: string;
  content: string;
  senderId: string;
  recipientId: string;
  createdAt: string;
  isRead: boolean;
  sender: PostAuthor;
  recipient: PostAuthor;
}

export interface Conversation {
  user: PostAuthor;
  lastMessage: MessageItem;
  unreadCount: number;
}

export interface PaginatedNotifications {
  notifications: NotificationItem[];
  allRead: boolean;
  nextCursor: string | null;
}

export interface PaginatedUsers {
  users: PublicUser[];
  nextCursor?: string | null;
}

export interface PaginatedMessages {
  messages: MessageItem[];
  nextCursor: string | null;
}
