import type { InfiniteData, QueryClient, QueryKey } from "@tanstack/react-query";
import type { ProfileUser, Relationship, UserListItem } from "@shared/types";
import { queryKeys } from "../../../shared/api/queryKeys";

/**
 * One place that knows every cache holding a user's relationship/counters (FE-03):
 * - `["users", "profile", h]` → `ProfileUser`
 * - `["users", "search" | "suggested", …]` → `{ users: UserListItem[] }`
 * - `["users", "followers" | "following" | "interactors" | "muted" | "blocked", …]` →
 *   `InfiniteData<{ users: UserListItem[] }>`
 * - `["posts", "user", h, tab]` → `InfiniteData<{ user: ProfileUser, posts }>` (profile tab pages)
 */

export interface UserPatch {
  following?: boolean;
  /** Absolute follower count from the server (wins over `followerDelta`). */
  followerCount?: number;
  followerDelta?: number;
  muting?: boolean;
  blocking?: boolean;
  /** A block removes follows both ways. */
  clearFollows?: boolean;
}

type AnyUser = ProfileUser | UserListItem;

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === "object" && value !== null;

const patchCounts = <C extends { followers: number }>(counts: C, patch: UserPatch): C => {
  if (patch.followerCount !== undefined) return { ...counts, followers: patch.followerCount };
  if (patch.followerDelta) return { ...counts, followers: Math.max(0, counts.followers + patch.followerDelta) };
  return counts;
};

/** Applies `patch` to one user object (profile or list item); other fields are untouched. */
export const applyUserPatch = <U extends AnyUser>(user: U, patch: UserPatch): U => {
  const relationship: Partial<Relationship> = { ...user.relationship };
  if (patch.following !== undefined) relationship.following = patch.following;
  if (patch.clearFollows) {
    relationship.following = false;
    relationship.followedBy = false;
  }
  if ("muting" in user.relationship && patch.muting !== undefined) relationship.muting = patch.muting;
  if ("blocking" in user.relationship && patch.blocking !== undefined) relationship.blocking = patch.blocking;
  const next = { ...user, relationship, _count: patchCounts(user._count, patch) } as U;
  // Legacy viewer-only arrays (one release) stay consistent with `relationship`.
  if (patch.following !== undefined || patch.clearFollows) {
    delete (next as { followers?: unknown }).followers;
  }
  return next;
};

const patchValue = (value: unknown, userId: string, patch: UserPatch): unknown => {
  if (!isRecord(value)) return value;
  if (value.id === userId && isRecord(value.relationship) && isRecord(value._count)) {
    return applyUserPatch(value as unknown as AnyUser, patch);
  }
  let changed = false;
  const next: Record<string, unknown> = { ...value };
  if (Array.isArray(value.pages)) {
    next.pages = value.pages.map((page) => patchValue(page, userId, patch));
    changed = true;
  }
  if (Array.isArray(value.users)) {
    next.users = value.users.map((user) => patchValue(user, userId, patch));
    changed = true;
  }
  if (isRecord(value.user)) {
    next.user = patchValue(value.user, userId, patch);
    changed = true;
  }
  return changed ? next : value;
};

const profileTabsFilter = { queryKey: [...queryKeys.posts.all, "user"] as const };

export type CacheSnapshot = [QueryKey, unknown][];

/** Snapshot of every cache `patchUserEverywhere` may touch (for rollback). */
export const snapshotUserCaches = (queryClient: QueryClient): CacheSnapshot => [
  ...queryClient.getQueriesData({ queryKey: queryKeys.users.all }),
  ...queryClient.getQueriesData(profileTabsFilter),
];

export const restoreSnapshot = (queryClient: QueryClient, snapshot: CacheSnapshot | undefined): void => {
  for (const [key, data] of snapshot ?? []) queryClient.setQueryData(key, data);
};

/** Cancels in-flight user/profile reads so they can't overwrite an optimistic patch. */
export const cancelUserQueries = async (queryClient: QueryClient): Promise<void> => {
  await Promise.all([
    queryClient.cancelQueries({ queryKey: queryKeys.users.all }),
    queryClient.cancelQueries(profileTabsFilter),
  ]);
};

/** Patches `userId` in every cached profile, user list and profile-tab page. */
export const patchUserEverywhere = (queryClient: QueryClient, userId: string, patch: UserPatch): void => {
  const updater = (data: unknown) => (data === undefined ? data : patchValue(data, userId, patch));
  queryClient.setQueriesData({ queryKey: queryKeys.users.all }, updater);
  queryClient.setQueriesData(profileTabsFilter, updater);
};

/** Removes `userId` from a paginated user list cache (e.g. Settings → unmute). */
export const removeUserFromList = (queryClient: QueryClient, queryKey: QueryKey, userId: string): void => {
  queryClient.setQueryData<InfiniteData<{ users: UserListItem[]; nextCursor: string | null }>>(queryKey, (data) =>
    data
      ? { ...data, pages: data.pages.map((page) => ({ ...page, users: page.users.filter((u) => u.id !== userId) })) }
      : data,
  );
};
