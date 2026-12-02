/**
 * TanStack Query keys for every domain, one root per domain (FE-02):
 *
 * | root              | holds                                                             |
 * |-------------------|-------------------------------------------------------------------|
 * | `["auth"]`        | the signed-in user (`me`)                                         |
 * | `["posts"]`       | every cache that contains `Post`s: feeds, detail, replies, profile |
 * |                   | tabs, bookmarks, search, hashtag — patch/invalidate them together |
 * | `["trends"]`      | trending hashtags (not posts, so like/repost don't refetch it)    |
 * | `["users"]`       | profiles and user lists (search, suggested, follows, interactors,  |
 * |                   | muted/blocked)                                                    |
 * | `["notifications"]` | list + unread count                                             |
 * | `["messages"]`    | conversations, threads, unread count                              |
 * | `["realtime"]`    | presence snapshots                                                |
 *
 * Use the root (`queryKeys.posts.all`) as a prefix to patch or invalidate a whole domain, e.g.
 * `queryClient.setQueriesData({ queryKey: queryKeys.posts.all }, updater)`.
 *
 * Keys carry no user id: the whole cache is cleared on logout and account switch (FE-01).
 *
 * Legacy names (marked `@deprecated`) are kept until wave 3 migrates callers; they resolve to the
 * new layout, so old and new callers share the same cache entries.
 */

/** Hashtag keys use the API's canonical form: lowercase, without `#`. */
export const normalizeTag = (tag: string): string => tag.replace(/^#+/, "").toLowerCase();

export type PostsTab = "posts" | "replies" | "media" | "likes";
export type FeedType = "for-you" | "following" | (string & {});
export type InteractorKind = "likes" | "reposts" | "bookmarks";

const authKeys = {
  all: ["auth"] as const,
  me: ["auth", "me"] as const,
};

const postKeys = {
  all: ["posts"] as const,
  /** Prefix of both home timelines. */
  feeds: ["posts", "feed"] as const,
  feed: (feedType: FeedType) => ["posts", "feed", feedType] as const,
  /** Prefix of every bookmarks query (any search text). */
  bookmarksAll: ["posts", "bookmarks"] as const,
  bookmarks: (query = "") => ["posts", "bookmarks", query] as const,
  detail: (postId: string) => ["posts", "detail", postId] as const,
  replies: (postId: string) => ["posts", "replies", postId] as const,
  /** Prefix of every profile tab of one user. */
  userAll: (handle: string) => ["posts", "user", handle] as const,
  user: (handle: string, tab: PostsTab | (string & {}) = "posts") => ["posts", "user", handle, tab] as const,
  /** Prefix of every post search. */
  searchAll: ["posts", "search"] as const,
  search: (query = "") => ["posts", "search", query] as const,
  /** Prefix of every hashtag feed. */
  tagAll: ["posts", "tag"] as const,
  tag: (tag: string) => ["posts", "tag", normalizeTag(tag)] as const,
};

const trendKeys = {
  all: ["trends"] as const,
};

const userKeys = {
  /** Root of every user query; also the (legacy) "all users" list query key. */
  all: ["users"] as const,
  /** `ProfileUser` for a handle (`GET /api/user/:handle`). */
  profile: (handle: string) => ["users", "profile", handle] as const,
  searchAll: ["users", "search"] as const,
  search: (query = "") => ["users", "search", query] as const,
  suggestedAll: ["users", "suggested"] as const,
  suggested: (limit = 5) => ["users", "suggested", limit] as const,
  followers: (handle: string) => ["users", "followers", handle] as const,
  following: (handle: string) => ["users", "following", handle] as const,
  /** Who liked/reposted a post. */
  interactors: (postId: string, kind: InteractorKind) => ["users", "interactors", postId, kind] as const,
  muted: ["users", "muted"] as const,
  blocked: ["users", "blocked"] as const,
};

const notificationKeys = {
  all: ["notifications"] as const,
  list: (_legacyUserId?: string) => ["notifications", "list"] as const,
  unreadCount: ["notifications", "unread-count"] as const,
  /** @deprecated first-page summary used by the legacy badge; use `unreadCount`. */
  summary: (_legacyUserId?: string) => ["notifications", "summary"] as const,
};

const messageKeys = {
  all: ["messages"] as const,
  conversations: ["messages", "conversations"] as const,
  /** Prefix of every DM thread. */
  threads: ["messages", "thread"] as const,
  thread: (userId: string) => ["messages", "thread", userId] as const,
  unreadCount: ["messages", "unread-count"] as const,
};

const realtimeKeys = {
  all: ["realtime"] as const,
  /** Presence snapshot for a set of user ids (order-insensitive). */
  presence: (userIds: readonly string[]) => ["realtime", "presence", [...userIds].sort().join(",")] as const,
};

export const queryKeys = {
  auth: authKeys,
  posts: {
    ...postKeys,
    /** @deprecated use `queryKeys.trends.all` */
    trends: trendKeys.all,
    /** @deprecated use `queryKeys.users.interactors(postId, "likes")` */
    likers: (postId: string) => userKeys.interactors(postId, "likes"),
    /** @deprecated use `queryKeys.users.interactors(postId, "reposts")` */
    reposters: (postId: string) => userKeys.interactors(postId, "reposts"),
    /** @deprecated the "who bookmarked" list is removed (D9) */
    bookmarkers: (postId: string) => userKeys.interactors(postId, "bookmarks"),
  },
  trends: trendKeys,
  users: userKeys,
  notifications: notificationKeys,
  messages: messageKeys,
  realtime: realtimeKeys,
} as const;

export default queryKeys;
