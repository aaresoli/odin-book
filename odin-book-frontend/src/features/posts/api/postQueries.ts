import { infiniteQueryOptions, queryOptions } from "@tanstack/react-query";
import type { FeedResponse, Post, ProfileTab, RepliesResponse, UserPostsResponse } from "@shared/types";
import { queryKeys } from "../../../shared/api/queryKeys";
import * as postsApi from "./postsApi";

/**
 * Query definitions shared by the page hooks and the route loaders, which start a page's data
 * request in parallel with downloading its code (see `app/router.tsx`).
 */

type Page = { nextCursor: string | null };
const getNextPageParam = (lastPage: Page) => lastPage.nextCursor ?? undefined;
const initialPageParam = undefined as string | undefined;

export const feedQuery = (feedType: postsApi.HomeFeedType) =>
  infiniteQueryOptions({
    queryKey: queryKeys.posts.feed(feedType),
    queryFn: ({ pageParam, signal }): Promise<FeedResponse> =>
      postsApi.fetchFeed({ feedType, cursor: pageParam, signal }),
    getNextPageParam,
    initialPageParam,
  });

export const repliesQuery = (postId: string) =>
  infiniteQueryOptions({
    queryKey: queryKeys.posts.replies(postId),
    queryFn: ({ pageParam, signal }): Promise<RepliesResponse> =>
      postsApi.fetchReplies({ postId, cursor: pageParam, signal }),
    getNextPageParam,
    initialPageParam,
  });

export const userPostsQuery = (handler: string, tab: ProfileTab) =>
  infiniteQueryOptions({
    queryKey: queryKeys.posts.user(handler, tab),
    queryFn: ({ pageParam, signal }): Promise<UserPostsResponse> =>
      postsApi.fetchUserPosts({ handle: handler, tab, cursor: pageParam, signal }),
    getNextPageParam,
    initialPageParam,
  });

export const postQuery = (postId: string) =>
  queryOptions({
    queryKey: queryKeys.posts.detail(postId),
    queryFn: ({ signal }): Promise<Post> => postsApi.fetchPost(postId, signal),
  });
