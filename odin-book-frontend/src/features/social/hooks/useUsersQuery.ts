import { keepPreviousData, queryOptions, useInfiniteQuery, useQuery } from "@tanstack/react-query";
import type { ProfileUser, UserListResponse, UsersResponse } from "@shared/types";
import { MIN_SEARCH_QUERY_LENGTH } from "@shared/limits";
import { queryKeys, type InteractorKind } from "../../../shared/api/queryKeys";
import * as usersApi from "../api/usersApi";

const nextCursor = (last: UserListResponse) => last.nextCursor ?? undefined;

/** `ProfileUser` for a handle (header, relationship, counts), separate from the tab posts (FE-19). */
/** Also prefetched by the profile route loader (`app/router.tsx`). */
export const profileQuery = (handle: string) =>
  queryOptions<ProfileUser>({
    queryKey: queryKeys.users.profile(handle),
    queryFn: ({ signal }) => usersApi.fetchProfile(handle, signal),
  });

export const useProfileQuery = (handle: string) => useQuery({ ...profileQuery(handle), enabled: Boolean(handle) });

export const useUserSearchQuery = (query = "", limit = 10) => {
  const trimmed = query.trim();
  return useQuery<UsersResponse>({
    queryKey: queryKeys.users.search(trimmed, limit),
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
    queryFn: ({ pageParam, signal }) => usersApi.fetchPostInteractors(postId, type, pageParam, signal),
    getNextPageParam: nextCursor,
    initialPageParam: null as string | null,
    enabled: enabled && Boolean(postId),
  });
