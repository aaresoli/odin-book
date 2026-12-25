export const queryKeys = {
  posts: {
    all: ["posts"] as const,
    feed: (feedType: string) => ["posts", "feed", feedType] as const,
    bookmarks: (query = "") => ["posts", "bookmarks", query] as const,
    detail: (postId: string) => ["post", postId] as const,
    replies: (postId: string) => ["postReplies", postId] as const,
    user: (handler: string, tab = "posts") => ["userPosts", handler, tab] as const,
    search: (query = "") => ["postSearch", query] as const,
    tag: (tag: string) => ["postTag", tag] as const,
    trends: ["trendingTopics"] as const,
    likers: (postId: string) => ["postLikers", postId] as const,
    reposters: (postId: string) => ["postReposters", postId] as const,
    bookmarkers: (postId: string) => ["postBookmarkers", postId] as const,
  },
  users: {
    all: ["allUsers"] as const,
    search: (query = "") => ["userSearch", query] as const,
    suggested: (limit = 5) => ["suggestedUsers", limit] as const,
    followers: (handler: string) => ["followers", handler] as const,
    following: (handler: string) => ["following", handler] as const,
  },
  notifications: {
    summary: (userId: string) => ["notifications", "summary", userId] as const,
    listRoot: (userId: string) => ["notifications", "list", userId] as const,
    list: (userId: string, type?: "MENTION") =>
      ["notifications", "list", userId, type ?? "all"] as const,
  },
  messages: {
    conversations: ["messageConversations"] as const,
    thread: (userId: string) => ["messageThread", userId] as const,
  },
} as const;
