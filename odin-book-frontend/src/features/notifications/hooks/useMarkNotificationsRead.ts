import { useQueryClient, type InfiniteData } from "@tanstack/react-query";
import { useSessionMutation } from "../../../shared/api/useSessionMutation";
import type { CountResponse, NotificationsResponse, SuccessResponse } from "@shared/types";
import { queryKeys } from "../../../shared/api/queryKeys";
import { markAllNotificationsRead } from "../api/notificationsApi";

interface Context {
  previousCount?: CountResponse;
}

/**
 * `POST /api/user/notifications/read-all`: zeroes the badge immediately and marks the cached lists
 * read (the Notifications page keeps its own "new" highlight for the current visit).
 */
const useMarkNotificationsRead = () => {
  const queryClient = useQueryClient();

  return useSessionMutation<SuccessResponse, Error, void, Context>({
    mutationFn: markAllNotificationsRead,
    onMutate: async () => {
      await queryClient.cancelQueries({ queryKey: queryKeys.notifications.unreadCount });
      const previousCount = queryClient.getQueryData<CountResponse>(queryKeys.notifications.unreadCount);
      queryClient.setQueryData<CountResponse>(queryKeys.notifications.unreadCount, { count: 0 });
      return { previousCount };
    },
    onSuccess: () => {
      queryClient.setQueriesData<InfiniteData<NotificationsResponse>>(
        { queryKey: queryKeys.notifications.list() },
        (data) =>
          data
            ? {
                ...data,
                pages: data.pages.map((page) => ({
                  ...page,
                  unreadCount: 0,
                  allRead: true,
                  notifications: page.notifications.map((n) => ({ ...n, isRead: true })),
                })),
              }
            : data,
      );
    },
    onError: (_error, _variables, context) => {
      if (context?.previousCount) {
        queryClient.setQueryData(queryKeys.notifications.unreadCount, context.previousCount);
      }
    },
  });
};

export default useMarkNotificationsRead;
