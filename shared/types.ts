/**
 * API contract v2 response types (PLAN.md §3). Dates are ISO strings on the
 * wire. Fields marked "legacy" are kept for one release only.
 */
export type { LoginInput, RegisterInput } from "./schemas/auth.js";
export type { PaginationQuery, ReportInput } from "./schemas/common.js";
export type { SendMessageInput } from "./schemas/messages.js";
export type {
  BookmarksQuery,
  CreatePostInput,
  EditPostInput,
  FeedQuery,
  FeedType,
  GifInput,
  MediaType,
  PostMediaInput,
  PostSearchQuery,
  ProfileTab,
  UserPostsQuery,
} from "./schemas/posts.js";
export type { UpdateProfileInput, UserSearchQuery } from "./schemas/users.js";

export type ApiErrorCode =
  | "bad_request"
  | "validation_error"
  | "unauthorized"
  | "forbidden"
  | "demo_read_only"
  | "likes_private"
  | "invalid_password"
  | "not_found"
  | "conflict"
  | "payload_too_large"
  | "unsupported_media_type"
  | "rate_limited"
  | "uploads_disabled"
  | "internal_error";

export interface ApiError {
  message: string;
  code: ApiErrorCode;
  /** For `validation_error`: zod flattened errors. */
  details?: unknown;
  requestId?: string;
}

/** Every paginated list carries an opaque cursor; `null` means no more pages. */
export interface Paginated {
  nextCursor: string | null;
}

export interface PublicUserSummary {
  id: string;
  username: string;
  handler: string;
  avatar: string | null;
}

export interface AuthUser {
  id: string;
  email: string;
  username: string;
  handler: string;
  avatar: string | null;
  banner: string | null;
  about: string | null;
  createdAt: string;
  isDemo: boolean;
}

export interface Relationship {
  isSelf: boolean;
  following: boolean;
  followedBy: boolean;
  muting: boolean;
  blocking: boolean;
  blockedBy: boolean;
}

export interface UserListItem extends PublicUserSummary {
  about: string | null;
  _count: { followers: number; following: number };
  relationship: { following: boolean; followedBy: boolean };
  /** legacy: contains only the viewer's own follow row, if any. */
  followers?: { followerId: string }[];
}

export interface ProfileUser extends PublicUserSummary {
  banner: string | null;
  about: string | null;
  createdAt: string;
  /** `posts` = top-level, non-deleted posts. */
  _count: { followers: number; following: number; posts: number };
  relationship: Relationship;
  /** legacy: viewer-only rows. */
  followers?: { followerId: string }[];
  /** legacy: viewer-only rows. */
  following?: { followingId: string }[];
}

export type MediaKind = "IMAGE" | "VIDEO" | "GIF";

export interface Media {
  id: string;
  url: string;
  type: MediaKind;
  alt: string | null;
  width: number | null;
  height: number | null;
}

export interface PostCounts {
  likes: number;
  replies: number;
  reposts: number;
  bookmarks: number;
  quotes: number;
}

export interface PostViewerState {
  liked: boolean;
  reposted: boolean;
  bookmarked: boolean;
}

export interface Post {
  id: string;
  content: string | null;
  createdAt: string;
  editedAt: string | null;
  authorId: string;
  author: PublicUserSummary;
  parentId: string | null;
  quotedPostId: string | null;
  quotedPost: Post | null;
  /** true when the quoted post was deleted or is hidden from the viewer. */
  quoteUnavailable: boolean;
  media: Media[];
  viewCount: number;
  _count: PostCounts;
  viewer: PostViewerState;
  /** legacy: only the viewer's own rows. */
  likes?: { userId: string }[];
  /** legacy: only the viewer's own rows. */
  reposts?: { userId: string }[];
  /** legacy: only the viewer's own rows. */
  bookmarks?: { userId: string }[];
}

export interface FeedItem extends Post {
  /** Unique per timeline entry (a post and its reposts differ). */
  feedItemId: string;
  /** Post time, or repost time when `repostedBy` is set. */
  eventAt: string;
  repostedBy: PublicUserSummary | null;
}

export interface Message {
  id: string;
  content: string;
  senderId: string;
  recipientId: string;
  createdAt: string;
  isRead: boolean;
  sender: PublicUserSummary;
  recipient: PublicUserSummary;
}

export type NotificationType = "LIKE" | "REPOST" | "FOLLOW" | "REPLY" | "MENTION" | "QUOTE";

export interface Notification {
  id: string;
  type: NotificationType;
  isRead: boolean;
  createdAt: string;
  actor: PublicUserSummary | null;
  post: { id: string; content: string | null; authorHandler: string } | null;
  /** Compatibility text; clients render from `type` + `actor` (D16). */
  content: string;
}

// ---- Auth & platform ----
export interface AuthResponse {
  success?: true;
  token: string;
  user: AuthUser;
}
export interface PasswordChangeResponse {
  token: string;
}
export interface RealtimeTicketResponse {
  ticket: string;
  expiresIn: number;
}
export interface PresenceResponse {
  online: string[];
}

export type RealtimeEventName =
  | "connected"
  | "notification"
  | "message"
  | "message:read"
  | "message:typing"
  | "presence"
  | "shutdown";

export interface RealtimeEventPayloads {
  connected: { userId: string };
  notification: { notificationId: string; type: NotificationType };
  message: { fromUserId: string; messageId: string; message: Message };
  "message:read": { fromUserId: string; readAt: string };
  "message:typing": { fromUserId: string };
  presence: { userId: string; online: boolean };
  shutdown: Record<string, never>;
}

export interface RealtimeEvent<E extends RealtimeEventName = RealtimeEventName> {
  event: E;
  payload: RealtimeEventPayloads[E];
}

// ---- Uploads ----
export type UploadPurpose = "post" | "avatar" | "banner";
export interface UploadSignResponse {
  uploadUrl: string;
  resourceType: "image" | "video";
  fields: Record<string, string>;
}

// ---- Posts ----
export interface FeedResponse extends Paginated {
  posts: FeedItem[];
  feedType: "for-you" | "following";
}
export interface RepliesResponse extends Paginated {
  parentPost: Post;
  posts: Post[];
}
export interface PostListResponse extends Paginated {
  posts: Post[];
}
export interface HashtagPostsResponse extends PostListResponse {
  /** lowercase, without "#" */
  tag: string;
}
export interface TrendingTopic {
  tag: string;
  count: number;
}
export interface TrendsResponse {
  topics: TrendingTopic[];
}
export interface UserPostsResponse extends Paginated {
  user: ProfileUser;
  posts: FeedItem[] | Post[];
  tab: "posts" | "replies" | "media" | "likes";
}
export interface LikeStateResponse {
  liked: boolean;
  likeCount: number;
}
export interface RepostStateResponse {
  reposted: boolean;
  repostCount: number;
}
export interface BookmarkStateResponse {
  bookmarked: boolean;
  bookmarkCount: number;
}
export interface SuccessResponse {
  success: true;
}

// ---- Users & notifications ----
export interface UserListResponse extends Paginated {
  users: UserListItem[];
}
export interface UsersResponse {
  users: UserListItem[];
}
export interface FollowStateResponse {
  following: boolean;
  followerCount: number;
}
export interface MuteStateResponse {
  muting: boolean;
}
export interface BlockStateResponse {
  blocking: boolean;
}
export interface NotificationsResponse extends Paginated {
  notifications: Notification[];
  unreadCount: number;
  allRead: boolean;
}
export interface CountResponse {
  count: number;
}

// ---- Messages ----
export interface Conversation {
  user: PublicUserSummary;
  lastMessage: Message;
  unreadCount: number;
}
export interface ConversationsResponse extends Paginated {
  conversations: Conversation[];
}
export interface MessagesResponse extends Paginated {
  /** ascending; `nextCursor` loads the next older page. */
  messages: Message[];
}
export interface MarkReadResponse {
  success: true;
  readAt: string;
}
