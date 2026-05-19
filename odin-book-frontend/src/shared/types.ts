export type MediaType = "IMAGE" | "VIDEO" | "GIF";

export interface MediaItem {
  id?: string;
  url: string;
  urlPublicId?: string | null;
  type: MediaType;
}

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

export interface PostCounts {
  likes: number;
  replies: number;
  reposts: number;
  bookmarks: number;
}

export interface InteractionRef {
  userId: string;
}

export interface RepostRef extends InteractionRef {
  user?: PostAuthor;
}

export interface Post {
  id: string;
  content: string | null;
  authorId: string;
  author: PostAuthor;
  parentId: string | null;
  quotedPostId: string | null;
  quotedPost?: Post | null;
  media: MediaItem[];
  likes: InteractionRef[];
  reposts: RepostRef[];
  bookmarks: InteractionRef[];
  _count: PostCounts;
  createdAt: string;
  updatedAt: string;
  viewCount?: number;
}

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

export interface TrendTopic {
  tag: string;
  count: number;
}

export type FeedType = "for-you" | "following";

export interface CreatePostInput {
  content?: string;
  parentId?: string | null;
  quotedPostId?: string | null;
  media?: MediaItem[];
}

export interface PaginatedPosts {
  posts: Post[];
  nextCursor: string | null;
  feedType?: "for-you" | "following";
  tag?: string;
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
