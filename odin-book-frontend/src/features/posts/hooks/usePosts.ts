import { useInfiniteQuery, useQuery } from "@tanstack/react-query";
import type {
  FeedResponse,
  HashtagPostsResponse,
  Post,
  PostListResponse,
  ProfileTab,
  RepliesResponse,
  TrendingTopic,
  UserPostsResponse,
} from "@shared/types";
import { MIN_SEARCH_QUERY_LENGTH } from "@shared/schemas/common";
import * as postsApi from "../api/postsApi";
import { normalizeTag, queryKeys } from "../../../shared/api/queryKeys";

/**
 * Post queries. Every list lives under `queryKeys.posts.all` so `shared/lib/postCache.ts` can keep
 * all copies of a post coherent. Hook names and signatures are used by Profile/Explore (W3-B).
 */

type Page = { nextCursor: string | null };
const getNextPageParam = (lastPage: Page) => lastPage.nextCursor ?? undefined;
const initialPageParam = undefined as string | undefined;

export const usePostsFeed = (feedType: postsApi.HomeFeedType = "for-you") =>
  useInfiniteQuery({
    queryKey: queryKeys.posts.feed(feedType),
    queryFn: ({ pageParam, signal }): Promise<FeedResponse> =>
      postsApi.fetchFeed({ feedType, cursor: pageParam, signal }),
    getNextPageParam,
    initialPageParam,
  });

export const usePostReplies = (postId: string, { enabled = true }: { enabled?: boolean } = {}) =>
  useInfiniteQuery({
    queryKey: queryKeys.posts.replies(postId),
    queryFn: ({ pageParam, signal }): Promise<RepliesResponse> =>
      postsApi.fetchReplies({ postId, cursor: pageParam, signal }),
    getNextPageParam,
    initialPageParam,
    enabled: Boolean(postId) && enabled,
  });

export const useUserPosts = (handler: string, tab: ProfileTab = "posts") =>
  useInfiniteQuery({
    queryKey: queryKeys.posts.user(handler, tab),
    queryFn: ({ pageParam, signal }): Promise<UserPostsResponse> =>
      postsApi.fetchUserPosts({ handle: handler, tab, cursor: pageParam, signal }),
    getNextPageParam,
    initialPageParam,
    enabled: Boolean(handler),
  });

export const useHashtagPosts = (tag: string) => {
  const normalized = normalizeTag(tag);
  return useInfiniteQuery({
    queryKey: queryKeys.posts.tag(normalized),
    queryFn: ({ pageParam, signal }): Promise<HashtagPostsResponse> =>
      postsApi.fetchHashtagPosts({ tag: normalized, cursor: pageParam, signal }),
    getNextPageParam,
    initialPageParam,
    enabled: Boolean(normalized),
  });
};

export const useBookmarksFeed = (query = "") => {
  const trimmed = query.trim();
  return useInfiniteQuery({
    queryKey: queryKeys.posts.bookmarks(trimmed),
    queryFn: ({ pageParam, signal }): Promise<PostListResponse> =>
      postsApi.fetchBookmarks({ query: trimmed, cursor: pageParam, signal }),
    getNextPageParam,
    initialPageParam,
  });
};

export const usePostSearch = (query = "") => {
  const trimmed = query.trim();
  return useInfiniteQuery({
    queryKey: queryKeys.posts.search(trimmed),
    queryFn: ({ pageParam, signal }): Promise<PostListResponse> =>
      postsApi.searchPosts({ query: trimmed, cursor: pageParam, signal }),
    getNextPageParam,
    initialPageParam,
    enabled: trimmed.length >= MIN_SEARCH_QUERY_LENGTH,
  });
};

export const usePostById = (postId: string, { enabled = true }: { enabled?: boolean } = {}) =>
  useQuery({
    queryKey: queryKeys.posts.detail(postId),
    queryFn: ({ signal }): Promise<Post> => postsApi.fetchPost(postId, signal),
    enabled: Boolean(postId) && enabled,
  });

/** Trending hashtags (`tag` is bare and lowercase; add "#" when rendering). */
export const useTrendingTopics = () =>
  useQuery({
    queryKey: queryKeys.trends.all,
    queryFn: async ({ signal }): Promise<TrendingTopic[]> => (await postsApi.fetchTrends(signal)).topics,
    staleTime: 5 * 60 * 1000,
  });

/** Flattens an infinite list's pages. */
export const flattenPages = <T>(data: { pages: Array<{ posts: T[] }> } | undefined): T[] =>
  data?.pages.flatMap((page) => page.posts) ?? [];
