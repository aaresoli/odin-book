import { useMutation, useQueryClient } from "@tanstack/react-query";
import { authenticatedFetch } from "../../../shared/api/authenticatedFetch";
import { queryKeys } from "../../../shared/api/queryKeys";
import useAuth from "../../auth/context/useAuth";
import type { PaginatedNotifications } from "../../../shared/types";

interface PreviousData {
  previousNotifications?: PaginatedNotifications;
  notificationsKey?: readonly unknown[];
}

const useMarkNotificationsRead = () => {
  const { user } = useAuth();
  const queryClient = useQueryClient();

  return useMutation<unknown, Error, void, PreviousData>({
    mutationFn: () =>
      authenticatedFetch("/api/user/notifications", { method: "POST" }),
    onMutate: async () => {
      if (!user) return {};
      const notificationsKey = queryKeys.notifications.summary(user.id);
      await queryClient.cancelQueries({ queryKey: notificationsKey });
      const previousNotifications =
        queryClient.getQueryData<PaginatedNotifications>(notificationsKey);
      if (previousNotifications) {
        queryClient.setQueryData<PaginatedNotifications>(notificationsKey, {
          ...previousNotifications,
          allRead: true,
          notifications: previousNotifications.notifications.map(
            (notification) => ({ ...notification, isRead: true }),
          ),
        });
      }
      return { previousNotifications, notificationsKey };
    },
    onError: (_error, _variables, context) => {
      if (context?.previousNotifications && context.notificationsKey) {
        queryClient.setQueryData(
          context.notificationsKey,
          context.previousNotifications,
        );
      }
    },
    onSettled: () => {
      if (!user) return;
      queryClient.invalidateQueries({
        queryKey: queryKeys.notifications.summary(user.id),
      });
      queryClient.invalidateQueries({
        queryKey: queryKeys.notifications.listRoot(user.id),
      });
    },
  });
};

export default useMarkNotificationsRead;
