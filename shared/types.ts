/**
 * API contract v2 types (PLAN.md §3). Dates are ISO strings on the wire.
 *
 * Response types are inferred from `schemas/responses.ts`. Every import here must stay type-only:
 * the SPA imports this file everywhere, and a value import would pull zod into its startup bundle.
 */
import type { z } from "zod";
import type * as responses from "./schemas/responses.js";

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

export type ApiErrorCode = z.infer<typeof responses.apiErrorCodeSchema>;
export type ApiError = z.infer<typeof responses.apiErrorSchema>;
/** Every paginated list carries an opaque cursor; `null` means no more pages. */
export type Paginated = z.infer<typeof responses.paginatedSchema>;

// ---- Users ----
export type PublicUserSummary = z.infer<typeof responses.publicUserSummarySchema>;
export type AuthUser = z.infer<typeof responses.authUserSchema>;
export type Relationship = z.infer<typeof responses.relationshipSchema>;
export type UserListItem = z.infer<typeof responses.userListItemSchema>;
export type ProfileUser = z.infer<typeof responses.profileUserSchema>;
export type UsersResponse = z.infer<typeof responses.usersResponseSchema>;
export type UserListResponse = z.infer<typeof responses.userListResponseSchema>;
export type FollowStateResponse = z.infer<typeof responses.followStateResponseSchema>;
export type MuteStateResponse = z.infer<typeof responses.muteStateResponseSchema>;
export type BlockStateResponse = z.infer<typeof responses.blockStateResponseSchema>;

// ---- Posts ----
export type MediaKind = Media["type"];
export type Media = z.infer<typeof responses.mediaSchema>;
export type PostCounts = z.infer<typeof responses.postCountsSchema>;
export type PostViewerState = z.infer<typeof responses.postViewerStateSchema>;
export type Post = z.infer<typeof responses.postSchema>;
export type FeedItem = z.infer<typeof responses.feedItemSchema>;
export type FeedResponse = z.infer<typeof responses.feedResponseSchema>;
export type RepliesResponse = z.infer<typeof responses.repliesResponseSchema>;
export type PostListResponse = z.infer<typeof responses.postListResponseSchema>;
export type HashtagPostsResponse = z.infer<typeof responses.hashtagPostsResponseSchema>;
export type TrendingTopic = z.infer<typeof responses.trendingTopicSchema>;
export type TrendsResponse = z.infer<typeof responses.trendsResponseSchema>;
export type UserPostsResponse = z.infer<typeof responses.userPostsResponseSchema>;
export type LikeStateResponse = z.infer<typeof responses.likeStateResponseSchema>;
export type RepostStateResponse = z.infer<typeof responses.repostStateResponseSchema>;
export type BookmarkStateResponse = z.infer<typeof responses.bookmarkStateResponseSchema>;
export type SuccessResponse = z.infer<typeof responses.successResponseSchema>;

// ---- Messages & notifications ----
export type Message = z.infer<typeof responses.messageSchema>;
export type Conversation = z.infer<typeof responses.conversationSchema>;
export type ConversationsResponse = z.infer<typeof responses.conversationsResponseSchema>;
export type MessagesResponse = z.infer<typeof responses.messagesResponseSchema>;
export type MarkReadResponse = z.infer<typeof responses.markReadResponseSchema>;
export type NotificationType = z.infer<typeof responses.notificationTypeSchema>;
export type Notification = z.infer<typeof responses.notificationSchema>;
export type NotificationsResponse = z.infer<typeof responses.notificationsResponseSchema>;
export type CountResponse = z.infer<typeof responses.countResponseSchema>;

// ---- Auth & platform ----
export type AuthResponse = z.infer<typeof responses.authResponseSchema>;
export type PasswordChangeResponse = z.infer<typeof responses.passwordChangeResponseSchema>;
export type RealtimeTicketResponse = z.infer<typeof responses.realtimeTicketResponseSchema>;
export type PresenceResponse = z.infer<typeof responses.presenceResponseSchema>;

export type UploadPurpose = "post" | "avatar" | "banner";
export type UploadSignResponse = z.infer<typeof responses.uploadSignResponseSchema>;

// ---- Realtime ----
export type RealtimeEventName =
  "connected" | "notification" | "message" | "message:read" | "message:typing" | "presence" | "shutdown";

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
