import { keepPreviousData, useInfiniteQuery, useQuery } from "@tanstack/react-query";
import type { ProfileUser, UserListResponse, UsersResponse } from "@shared/types";
import { MIN_SEARCH_QUERY_LENGTH } from "@shared/schemas/common";
import { queryKeys, type InteractorKind } from "../../../shared/api/queryKeys";
import * as usersApi from "../api/usersApi";

const nextCursor = (last: UserListResponse) => last.nextCursor ?? undefined;

/** `ProfileUser` for a handle (header, relationship, counts), separate from the tab posts (FE-19). */
export const useProfileQuery = (handle: string) =>
  useQuery<ProfileUser>({
    queryKey: queryKeys.users.profile(handle),
    queryFn: ({ signal }) => usersApi.fetchProfile(handle, signal),
    enabled: Boolean(handle),
  });

export const useUserSearchQuery = (query = "", limit = 10) => {
  const trimmed = query.trim();
  return useQuery<UsersResponse>({
    queryKey: queryKeys.users.search(trimmed),
    queryFn: ({ signal }) => usersApi.searchUsers(trimmed, limit, signal),
    enabled: trimmed.length >= MIN_SEARCH_QUERY_LENGTH,
    placeholderData: keepPreviousData,
  });
};

export const useSuggestedUsersQuery = (limit = 5) =>
  useQuery<UsersResponse>({
    queryKey: queryKeys.users.suggested(limit),
    queryFn: ({ signal }) => usersApi.fetchSuggestedUsers(limit, signal),
    staleTime: 1000 * 60 * 5,
  });

export const useFollowListQuery = (handle: string, kind: usersApi.FollowListKind) =>
  useInfiniteQuery({
    queryKey: kind === "followers" ? queryKeys.users.followers(handle) : queryKeys.users.following(handle),
    queryFn: ({ pageParam, signal }) => usersApi.fetchFollowList(handle, kind, pageParam, signal),
    getNextPageParam: nextCursor,
    initialPageParam: null as string | null,
    enabled: Boolean(handle),
  });

/** @deprecated kept for callers of the old names; use `useFollowListQuery`. */
export const useFollowersQuery = (handle: string) => useFollowListQuery(handle, "followers");
/** @deprecated kept for callers of the old names; use `useFollowListQuery`. */
export const useFollowingQuery = (handle: string) => useFollowListQuery(handle, "following");

/** Settings → muted / blocked accounts. */
export const useSafetyListQuery = (kind: usersApi.SafetyListKind) =>
  useInfiniteQuery({
    queryKey: kind === "muted" ? queryKeys.users.muted : queryKeys.users.blocked,
    queryFn: ({ pageParam, signal }) => usersApi.fetchSafetyList(kind, pageParam, signal),
    getNextPageParam: nextCursor,
    initialPageParam: null as string | null,
  });

/** Who liked / reposted a post. The "who bookmarked" list no longer exists (D9). */
export const usePostInteractorsQuery = (postId: string, type: InteractorKind, enabled = true) =>
  useInfiniteQuery({
    queryKey: queryKeys.users.interactors(postId, type),
    queryFn: ({ pageParam, signal }) =>
      type === "bookmarks"
        ? Promise.resolve<UserListResponse>({ users: [], nextCursor: null })
        : usersApi.fetchPostInteractors(postId, type, pageParam, signal),
    getNextPageParam: nextCursor,
    initialPageParam: null as string | null,
    enabled: enabled && Boolean(postId),
  });
