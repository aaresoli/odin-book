import { useInfiniteQuery, useQuery } from "@tanstack/react-query";
import type { NotificationFilter } from "@shared/schemas/users";
import type { CountResponse } from "@shared/types";
import { queryKeys } from "../../../shared/api/queryKeys";
import { fetchNotifications, fetchNotificationsUnreadCount } from "../api/notificationsApi";

/** Notifications, newest first (`GET /api/user/notifications`, cursor pages), filtered by the server. */
export const useInfiniteNotificationsQuery = (filter?: NotificationFilter) =>
  useInfiniteQuery({
    queryKey: queryKeys.notifications.list(filter),
    queryFn: ({ pageParam, signal }) => fetchNotifications(pageParam, filter, signal),
    getNextPageParam: (lastPage) => lastPage.nextCursor ?? undefined,
    initialPageParam: null as string | null,
    staleTime: 1000 * 15,
  });

/**
 * Unread notifications badge. Realtime `notification` events invalidate it; the slow poll only
 * covers a dropped stream.
 */
export const useNotificationsUnreadCount = (enabled = true) =>
  useQuery<CountResponse, Error, number>({
    queryKey: queryKeys.notifications.unreadCount,
    queryFn: ({ signal }) => fetchNotificationsUnreadCount(signal),
    select: (data) => data.count,
    enabled,
    refetchOnWindowFocus: true,
    refetchInterval: 1000 * 120,
  });
