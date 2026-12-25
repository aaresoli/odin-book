import { useInfiniteQuery, useQuery } from "@tanstack/react-query";
import { authenticatedFetch } from "../../../shared/api/authenticatedFetch";
import { queryKeys } from "../../../shared/api/queryKeys";
import type { PaginatedNotifications } from "../../../shared/types";

export interface NotificationSummary {
  notifications: PaginatedNotifications["notifications"];
  allRead: boolean;
}

interface QueryOptions {
  refetchOnWindowFocus?: boolean;
  staleTime?: number;
}

const useNotificationsQuery = (
  userId: string,
  options: QueryOptions = {},
) =>
  useQuery<NotificationSummary>({
    queryKey: queryKeys.notifications.summary(userId),
    queryFn: () => authenticatedFetch<NotificationSummary>("/api/user/notifications"),
    enabled: Boolean(userId),
    staleTime: 1000 * 30,
    ...options,
  });

export const useInfiniteNotificationsQuery = (
  userId: string,
  type?: "MENTION",
  options: QueryOptions = {},
) =>
  useInfiniteQuery<PaginatedNotifications>({
    queryKey: queryKeys.notifications.list(userId, type),
    queryFn: ({ pageParam }) =>
      authenticatedFetch<PaginatedNotifications>(
        `/api/user/notifications?${new URLSearchParams({
          ...(pageParam ? { cursor: String(pageParam) } : {}),
          ...(type ? { type } : {}),
        })}`,
      ),
    getNextPageParam: (lastPage) => lastPage.nextCursor || undefined,
    enabled: Boolean(userId),
    initialPageParam: null,
    staleTime: 1000 * 15,
    ...options,
  });

export default useNotificationsQuery;
