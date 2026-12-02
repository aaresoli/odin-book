import { useInfiniteQuery, useQuery } from "@tanstack/react-query";
import type { CountResponse } from "@shared/types";
import { queryKeys } from "../../../shared/api/queryKeys";
import { fetchNotifications, fetchNotificationsUnreadCount } from "../api/notificationsApi";

/** Notifications, newest first (`GET /api/user/notifications`, cursor pages). */
export const useInfiniteNotificationsQuery = () =>
  useInfiniteQuery({
    queryKey: queryKeys.notifications.list(),
    queryFn: ({ pageParam, signal }) => fetchNotifications(pageParam, signal),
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
