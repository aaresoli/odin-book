import { useInfiniteQuery, useQuery } from "@tanstack/react-query";
import * as postsApi from "../api/postsApi";
import { queryKeys } from "../../../shared/api/queryKeys";
import type {
  FeedType,
  PaginatedPosts,
  Post,
  TrendTopic,
} from "../../../shared/types";

const getNextPageParam = (lastPage: PaginatedPosts) =>
  lastPage?.nextCursor || undefined;

export const usePostsFeed = (feedType: FeedType = "for-you") =>
  useInfiniteQuery<PaginatedPosts>({
    queryKey: queryKeys.posts.feed(feedType),
    queryFn: ({ pageParam }) =>
      postsApi.fetchPosts({ pageParam: pageParam as string | null, feedType }),
    getNextPageParam,
    initialPageParam: null,
    staleTime: 1000 * 20,
  });

export const usePostReplies = (postId: string) =>
  useInfiniteQuery<PaginatedPosts>({
    queryKey: queryKeys.posts.replies(postId),
    queryFn: ({ pageParam }) =>
      postsApi.fetchPostReplies({
        postId,
        pageParam: pageParam as string | null,
      }),
    getNextPageParam,
    initialPageParam: null,
    enabled: Boolean(postId),
  });

export const useUserPosts = (
  handler: string,
  tab: "posts" | "replies" | "media" | "likes" = "posts",
) =>
  useInfiniteQuery<PaginatedPosts>({
    queryKey: queryKeys.posts.user(handler, tab),
    queryFn: ({ pageParam }) =>
      postsApi.fetchUserPosts({
        handler,
        tab,
        pageParam: pageParam as string | null,
      }),
    getNextPageParam,
    initialPageParam: null,
    enabled: Boolean(handler),
  });

export const useHashtagPosts = (tag: string) =>
  useInfiniteQuery<PaginatedPosts>({
    queryKey: queryKeys.posts.tag(tag),
    queryFn: ({ pageParam }) =>
      postsApi.fetchHashtagPosts({
        tag,
        pageParam: pageParam as string | null,
      }),
    getNextPageParam,
    initialPageParam: null,
    enabled: Boolean(tag),
  });

export const useBookmarksFeed = (query = "") =>
  useInfiniteQuery<PaginatedPosts>({
    queryKey: queryKeys.posts.bookmarks(query),
    queryFn: ({ pageParam }) =>
      postsApi.fetchBookmarks({
        pageParam: pageParam as string | null,
        query,
      }),
    getNextPageParam,
    initialPageParam: null,
    staleTime: 1000 * 20,
  });

export const usePostSearch = (query = "") =>
  useInfiniteQuery<PaginatedPosts>({
    queryKey: queryKeys.posts.search(query),
    queryFn: ({ pageParam }) =>
      postsApi.searchPosts({ query, pageParam: pageParam as string | null }),
    getNextPageParam,
    initialPageParam: null,
    enabled: query.trim().length >= 2,
    staleTime: 1000 * 20,
  });

export const usePostById = (postId: string) =>
  useQuery<Post>({
    queryKey: queryKeys.posts.detail(postId),
    queryFn: () => postsApi.fetchSinglePost(postId),
    enabled: Boolean(postId),
  });

export const useTrendingTopics = () =>
  useQuery<TrendTopic[]>({
    queryKey: queryKeys.posts.trends,
    queryFn: postsApi.fetchTrendingTopics,
    staleTime: 1000 * 60 * 5,
  });
