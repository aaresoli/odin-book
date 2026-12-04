import { useInfiniteQuery, useQuery } from "@tanstack/react-query";
import type { HashtagPostsResponse, PostListResponse, ProfileTab, TrendingTopic } from "@shared/types";
import { MIN_SEARCH_QUERY_LENGTH } from "@shared/limits";
import * as postsApi from "../api/postsApi";
import { feedQuery, postQuery, repliesQuery, userPostsQuery } from "../api/postQueries";
import { normalizeTag, queryKeys } from "../../../shared/api/queryKeys";

/**
 * Post queries. Every list lives under `queryKeys.posts.all` so `shared/lib/postCache.ts` can keep
 * all copies of a post coherent. Hook names and signatures are used by Profile/Explore (W3-B).
 */

type Page = { nextCursor: string | null };
const getNextPageParam = (lastPage: Page) => lastPage.nextCursor ?? undefined;
const initialPageParam = undefined as string | undefined;

export const usePostsFeed = (feedType: postsApi.HomeFeedType = "for-you") => useInfiniteQuery(feedQuery(feedType));

export const usePostReplies = (postId: string, { enabled = true }: { enabled?: boolean } = {}) =>
  useInfiniteQuery({ ...repliesQuery(postId), enabled: Boolean(postId) && enabled });

export const useUserPosts = (handler: string, tab: ProfileTab = "posts") =>
  useInfiniteQuery({ ...userPostsQuery(handler, tab), enabled: Boolean(handler) });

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
  useQuery({ ...postQuery(postId), enabled: Boolean(postId) && enabled });

/** Trending hashtags (`tag` is bare and lowercase; add "#" when rendering). */
export const useTrendingTopics = () =>
  useQuery({
    queryKey: queryKeys.trends.all,
    queryFn: async ({ signal }): Promise<TrendingTopic[]> => (await postsApi.fetchTrends(signal)).topics,
    staleTime: 5 * 60 * 1000,
  });
