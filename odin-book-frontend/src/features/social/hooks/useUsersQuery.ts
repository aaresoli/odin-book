import { useInfiniteQuery, useQuery } from "@tanstack/react-query";
import { authenticatedFetch } from "../../../shared/api/authenticatedFetch";
import { queryKeys } from "../../../shared/api/queryKeys";
import type { PaginatedUsers, PublicUser } from "../../../shared/types";

const useUsersQuery = () =>
  useQuery<PublicUser[]>({
    queryKey: queryKeys.users.all,
    queryFn: () => authenticatedFetch<PublicUser[]>("/api/user"),
    staleTime: 1000 * 60,
  });

export const useUserSearchQuery = (query = "") =>
  useQuery<PaginatedUsers>({
    queryKey: queryKeys.users.search(query),
    queryFn: () =>
      authenticatedFetch<PaginatedUsers>(
        `/api/user/search?query=${encodeURIComponent(query)}`,
      ),
    enabled: query.trim().length >= 2,
    staleTime: 1000 * 30,
  });

export const useSuggestedUsersQuery = (limit = 5) =>
  useQuery<PaginatedUsers>({
    queryKey: queryKeys.users.suggested(limit),
    queryFn: () => authenticatedFetch<PaginatedUsers>(`/api/user/suggested?limit=${limit}`),
    staleTime: 1000 * 60 * 5,
  });

export const useFollowersQuery = (handler: string, enabled = true) =>
  useInfiniteQuery<PaginatedUsers>({
    queryKey: queryKeys.users.followers(handler),
    queryFn: ({ pageParam }) =>
      authenticatedFetch<PaginatedUsers>(
        `/api/user/${handler}/followers${pageParam ? `?cursor=${pageParam}` : ""}`,
      ),
    getNextPageParam: (last) => last.nextCursor || undefined,
    initialPageParam: null,
    enabled: enabled && Boolean(handler),
  });

export const useFollowingQuery = (handler: string, enabled = true) =>
  useInfiniteQuery<PaginatedUsers>({
    queryKey: queryKeys.users.following(handler),
    queryFn: ({ pageParam }) =>
      authenticatedFetch<PaginatedUsers>(
        `/api/user/${handler}/following${pageParam ? `?cursor=${pageParam}` : ""}`,
      ),
    getNextPageParam: (last) => last.nextCursor || undefined,
    initialPageParam: null,
    enabled: enabled && Boolean(handler),
  });

export const usePostInteractorsQuery = (
  postId: string,
  type: "likes" | "reposts" | "bookmarks",
  enabled = true,
) =>
  useInfiniteQuery<PaginatedUsers>({
    queryKey:
      type === "likes"
        ? queryKeys.posts.likers(postId)
        : type === "reposts"
          ? queryKeys.posts.reposters(postId)
          : queryKeys.posts.bookmarkers(postId),
    queryFn: ({ pageParam }) =>
      authenticatedFetch<PaginatedUsers>(
        `/api/post/${postId}/${type}/users${pageParam ? `?cursor=${pageParam}` : ""}`,
      ),
    getNextPageParam: (last) => last.nextCursor || undefined,
    initialPageParam: null,
    enabled: enabled && Boolean(postId),
  });

export default useUsersQuery;
