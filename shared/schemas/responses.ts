import { z } from "zod";
import { feedTypeSchema, mediaTypeSchema, profileTabSchema } from "./posts.js";

/**
 * What the API answers. `../types.ts` infers the response types from these schemas (type-only, so
 * the SPA's startup bundle never loads zod) and the OpenAPI document publishes them by `id`.
 *
 * Objects are strict: the backend's contract tests parse real responses with them, so an extra
 * or missing field fails there. Nothing validates responses at runtime.
 */
const id = z.uuid();
/** ISO 8601, UTC. */
const dateTime = z.iso.datetime();
const count = z.int().min(0);
const nextCursor = z.string().nullable().meta({ description: "Opaque; `null` means no more pages." });

/** Every paginated list carries an opaque cursor; `null` means no more pages. */
export const paginatedSchema = z.strictObject({ nextCursor }).meta({ id: "Paginated" });

// ---- Errors ----
export const apiErrorCodeSchema = z
  .enum([
    "bad_request",
    "validation_error",
    "unauthorized",
    "forbidden",
    "demo_read_only",
    "likes_private",
    "invalid_password",
    "not_found",
    "conflict",
    "payload_too_large",
    "unsupported_media_type",
    "rate_limited",
    "uploads_disabled",
    "internal_error",
  ])
  .meta({ id: "ApiErrorCode" });

export const apiErrorSchema = z
  .strictObject({
    message: z.string(),
    code: apiErrorCodeSchema,
    /** For `validation_error`: zod flattened errors. */
    details: z.unknown().optional().meta({ description: "For `validation_error`: zod's flattened field errors." }),
    requestId: z.string().optional(),
  })
  .meta({ id: "ApiError" });

// ---- Users ----
export const publicUserSummarySchema = z
  .strictObject({ id, username: z.string(), handler: z.string(), avatar: z.string().nullable() })
  .meta({ id: "PublicUserSummary" });

export const authUserSchema = z
  .strictObject({
    id,
    email: z.string(),
    username: z.string(),
    handler: z.string(),
    avatar: z.string().nullable(),
    banner: z.string().nullable(),
    about: z.string().nullable(),
    createdAt: dateTime,
    isDemo: z.boolean(),
  })
  .meta({ id: "AuthUser" });

export const relationshipSchema = z
  .strictObject({
    isSelf: z.boolean(),
    following: z.boolean(),
    followedBy: z.boolean(),
    muting: z.boolean(),
    blocking: z.boolean(),
    blockedBy: z.boolean(),
  })
  .meta({ id: "Relationship" });

export const userListItemSchema = publicUserSummarySchema
  .extend({
    about: z.string().nullable(),
    _count: z.strictObject({ followers: count, following: count }),
    relationship: z.strictObject({ following: z.boolean(), followedBy: z.boolean() }),
  })
  .meta({ id: "UserListItem" });

export const profileUserSchema = publicUserSummarySchema
  .extend({
    banner: z.string().nullable(),
    about: z.string().nullable(),
    createdAt: dateTime,
    /** `posts` = top-level, non-deleted posts. */
    _count: z.strictObject({
      followers: count,
      following: count,
      posts: count.meta({ description: "Top-level, non-deleted posts." }),
    }),
    relationship: relationshipSchema,
  })
  .meta({ id: "ProfileUser" });

// ---- Posts ----
export const mediaSchema = z
  .strictObject({
    id,
    url: z.string(),
    type: mediaTypeSchema,
    alt: z.string().nullable(),
    width: z.int().nullable(),
    height: z.int().nullable(),
  })
  .meta({ id: "Media" });

export const postCountsSchema = z
  .strictObject({ likes: count, replies: count, reposts: count, bookmarks: count, quotes: count })
  .meta({ id: "PostCounts" });

export const postViewerStateSchema = z
  .strictObject({ liked: z.boolean(), reposted: z.boolean(), bookmarked: z.boolean() })
  .meta({ id: "PostViewerState" });

export const postSchema = z
  .strictObject({
    id,
    content: z.string().nullable(),
    createdAt: dateTime,
    editedAt: dateTime.nullable(),
    authorId: id,
    author: publicUserSummarySchema,
    parentId: id.nullable(),
    quotedPostId: id.nullable(),
    /** One level only: a quote inside a quote is reported by `quotedPostId`. */
    get quotedPost() {
      return postSchema.nullable();
    },
    /** true when the quoted post was deleted or is hidden from the viewer. */
    quoteUnavailable: z
      .boolean()
      .meta({ description: "`true` when the quoted post was deleted or is hidden from the viewer." }),
    media: z.array(mediaSchema),
    viewCount: count,
    _count: postCountsSchema,
    viewer: postViewerStateSchema,
  })
  .meta({ id: "Post" });

export const feedItemSchema = postSchema
  .extend({
    /** Unique per timeline entry (a post and its reposts differ). */
    feedItemId: z.string().meta({ description: "Unique per timeline entry (a post and its reposts differ)." }),
    /** Post time, or repost time when `repostedBy` is set. */
    eventAt: dateTime.meta({ description: "Post time, or repost time when `repostedBy` is set." }),
    repostedBy: publicUserSummarySchema.nullable(),
  })
  .meta({ id: "FeedItem" });

export const feedResponseSchema = paginatedSchema
  .extend({ posts: z.array(feedItemSchema), feedType: feedTypeSchema })
  .meta({ id: "FeedResponse" });
export const postListResponseSchema = paginatedSchema
  .extend({ posts: z.array(postSchema) })
  .meta({ id: "PostListResponse" });
export const repliesResponseSchema = postListResponseSchema
  .extend({ parentPost: postSchema })
  .meta({ id: "RepliesResponse" });
export const hashtagPostsResponseSchema = postListResponseSchema
  .extend({
    /** lowercase, without "#" */
    tag: z.string().meta({ description: 'Lowercase, without "#".' }),
  })
  .meta({ id: "HashtagPostsResponse" });
export const trendingTopicSchema = z.strictObject({ tag: z.string(), count }).meta({ id: "TrendingTopic" });
export const trendsResponseSchema = z
  .strictObject({ topics: z.array(trendingTopicSchema) })
  .meta({ id: "TrendsResponse" });
export const userPostsResponseSchema = paginatedSchema
  .extend({
    user: profileUserSchema,
    posts: z.union([z.array(feedItemSchema), z.array(postSchema)]),
    tab: profileTabSchema,
  })
  .meta({ id: "UserPostsResponse" });

export const likeStateResponseSchema = z
  .strictObject({ liked: z.boolean(), likeCount: count })
  .meta({ id: "LikeStateResponse" });
export const repostStateResponseSchema = z
  .strictObject({ reposted: z.boolean(), repostCount: count })
  .meta({ id: "RepostStateResponse" });
export const bookmarkStateResponseSchema = z
  .strictObject({ bookmarked: z.boolean(), bookmarkCount: count })
  .meta({ id: "BookmarkStateResponse" });
export const successResponseSchema = z.strictObject({ success: z.literal(true) }).meta({ id: "SuccessResponse" });

// ---- Users & notifications ----
export const usersResponseSchema = z.strictObject({ users: z.array(userListItemSchema) }).meta({ id: "UsersResponse" });
export const userListResponseSchema = paginatedSchema
  .extend({ users: z.array(userListItemSchema) })
  .meta({ id: "UserListResponse" });
export const followStateResponseSchema = z
  .strictObject({ following: z.boolean(), followerCount: count })
  .meta({ id: "FollowStateResponse" });
export const muteStateResponseSchema = z.strictObject({ muting: z.boolean() }).meta({ id: "MuteStateResponse" });
export const blockStateResponseSchema = z.strictObject({ blocking: z.boolean() }).meta({ id: "BlockStateResponse" });

export const notificationTypeSchema = z.enum(["LIKE", "REPOST", "FOLLOW", "REPLY", "MENTION", "QUOTE"]);
export const notificationSchema = z
  .strictObject({
    id,
    type: notificationTypeSchema,
    isRead: z.boolean(),
    createdAt: dateTime,
    actor: publicUserSummarySchema.nullable(),
    post: z.strictObject({ id, content: z.string().nullable(), authorHandler: z.string() }).nullable(),
    /** Compatibility text; clients render from `type` + `actor` (D16). */
    content: z.string().meta({ description: "Compatibility text; render from `type` and `actor` instead." }),
  })
  .meta({ id: "Notification" });
export const notificationsResponseSchema = paginatedSchema
  .extend({ notifications: z.array(notificationSchema), unreadCount: count, allRead: z.boolean() })
  .meta({ id: "NotificationsResponse" });
export const countResponseSchema = z.strictObject({ count }).meta({ id: "CountResponse" });

// ---- Messages ----
export const messageSchema = z
  .strictObject({
    id,
    content: z.string(),
    senderId: id,
    recipientId: id,
    createdAt: dateTime,
    isRead: z.boolean(),
    sender: publicUserSummarySchema,
    recipient: publicUserSummarySchema,
  })
  .meta({ id: "Message" });
export const conversationSchema = z
  .strictObject({ user: publicUserSummarySchema, lastMessage: messageSchema, unreadCount: count })
  .meta({ id: "Conversation" });
export const conversationsResponseSchema = paginatedSchema
  .extend({ conversations: z.array(conversationSchema) })
  .meta({ id: "ConversationsResponse" });
export const messagesResponseSchema = paginatedSchema
  .extend({
    /** ascending; `nextCursor` loads the next older page. */
    messages: z.array(messageSchema).meta({ description: "Oldest first; `nextCursor` loads the next older page." }),
  })
  .meta({ id: "MessagesResponse" });
export const markReadResponseSchema = z
  .strictObject({ success: z.literal(true), readAt: dateTime })
  .meta({ id: "MarkReadResponse" });

// ---- Auth & platform ----
export const authResponseSchema = z
  .strictObject({ success: z.literal(true).optional(), token: z.string(), user: authUserSchema })
  .meta({ id: "AuthResponse" });
export const passwordChangeResponseSchema = z
  .strictObject({ token: z.string() })
  .meta({ id: "PasswordChangeResponse" });
export const realtimeTicketResponseSchema = z
  .strictObject({ ticket: z.string(), expiresIn: z.int().meta({ description: "Seconds." }) })
  .meta({ id: "RealtimeTicketResponse" });
export const presenceResponseSchema = z.strictObject({ online: z.array(id) }).meta({ id: "PresenceResponse" });
export const uploadSignResponseSchema = z
  .strictObject({
    uploadUrl: z.string(),
    resourceType: z.enum(["image", "video"]),
    fields: z.record(z.string(), z.string()).meta({ description: "Send every entry unchanged, plus `file`." }),
  })
  .meta({ id: "UploadSignResponse" });
export const healthResponseSchema = z.strictObject({ status: z.literal("ok") }).meta({ id: "HealthResponse" });
export const readinessResponseSchema = z
  .strictObject({
    status: z.enum(["ok", "degraded", "error"]),
    db: z.enum(["ok", "error"]),
    redis: z.enum(["ok", "error", "disabled"]),
  })
  .meta({ id: "ReadinessResponse" });
