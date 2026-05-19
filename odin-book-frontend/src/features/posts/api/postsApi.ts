import { authenticatedFetch } from "../../../shared/api/authenticatedFetch";
import type {
  CreatePostInput,
  FeedType,
  PaginatedPosts,
  Post,
  TrendTopic,
} from "../../../shared/types";

const buildQueryString = (params: Record<string, unknown>) => {
  const searchParams = new URLSearchParams();
  Object.entries(params).forEach(([key, value]) => {
    if (value !== undefined && value !== null && value !== "") {
      searchParams.set(key, String(value));
    }
  });
  return searchParams.toString();
};

interface PostsQueryArgs {
  pageParam?: string | null;
  userId?: string | null;
  feedType?: FeedType;
}

export const fetchPosts = ({
  pageParam = null,
  userId = null,
  feedType = "for-you",
}: PostsQueryArgs = {}) =>
  authenticatedFetch<PaginatedPosts>(
    `/api/post?${buildQueryString({ cursor: pageParam, userId, feedType })}`,
  );

interface BookmarksQueryArgs {
  pageParam?: string | null;
  query?: string;
}

export const fetchBookmarks = ({
  pageParam = null,
  query = "",
}: BookmarksQueryArgs = {}) =>
  authenticatedFetch<PaginatedPosts>(
    `/api/post/bookmarks?${buildQueryString({ cursor: pageParam, query })}`,
  );

export const fetchSinglePost = (postId: string) =>
  authenticatedFetch<Post>(`/api/post/${postId}`);

export const fetchPostReplies = ({
  postId,
  pageParam = null,
}: {
  postId: string;
  pageParam?: string | null;
}) =>
  authenticatedFetch<PaginatedPosts>(
    `/api/post/${postId}/replies?${buildQueryString({ cursor: pageParam })}`,
  );

export const fetchUserPosts = ({
  handler,
  tab = "posts",
  pageParam = null,
}: {
  handler: string;
  tab?: "posts" | "replies" | "media" | "likes";
  pageParam?: string | null;
}) =>
  authenticatedFetch<PaginatedPosts>(
    `/api/post/user/${handler}?${buildQueryString({ cursor: pageParam, tab })}`,
  );

export const fetchHashtagPosts = ({
  tag,
  pageParam = null,
}: {
  tag: string;
  pageParam?: string | null;
}) =>
  authenticatedFetch<PaginatedPosts>(
    `/api/post/tag/${encodeURIComponent(tag)}?${buildQueryString({ cursor: pageParam })}`,
  );

export const searchPosts = ({
  query = "",
  pageParam = null,
}: {
  query?: string;
  pageParam?: string | null;
}) =>
  authenticatedFetch<PaginatedPosts>(
    `/api/post/search?${buildQueryString({ query, cursor: pageParam })}`,
  );

export const fetchTrendingTopics = async () => {
  const data = await authenticatedFetch<{ topics: TrendTopic[] }>("/api/post/trends");
  return data.topics ?? [];
};

export const createPost = (payload: CreatePostInput) =>
  authenticatedFetch<Post>("/api/post", {
    method: "POST",
    body: payload,
  });

export const editPost = (postId: string, content: string) =>
  authenticatedFetch<Post>(`/api/post/${postId}`, {
    method: "PATCH",
    body: { content },
  });

export const reportPost = (postId: string, reason: string) =>
  authenticatedFetch(`/api/post/${postId}/report`, {
    method: "POST",
    body: { reason },
  });

export const recordPostView = (postId: string) =>
  authenticatedFetch(`/api/post/${postId}/view`, { method: "POST" });
