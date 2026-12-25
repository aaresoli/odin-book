import type { QueryClient } from "@tanstack/react-query";
import type { RealtimeEventName, RealtimeEventPayloads } from "@shared/types";
import { queryKeys } from "../../shared/api/queryKeys";

/**
 * Default cache effects of server events (FE-17). Feature code adds its own behaviour with
 * `useRealtimeEvent`.
 */
export const applyRealtimeCacheEffects = <E extends RealtimeEventName>(
  queryClient: QueryClient,
  event: E,
  payload: RealtimeEventPayloads[E],
): void => {
  switch (event) {
    case "notification":
      void queryClient.invalidateQueries({ queryKey: queryKeys.notifications.all });
      break;
    case "message": {
      const { fromUserId } = payload as RealtimeEventPayloads["message"];
      void queryClient.invalidateQueries({ queryKey: queryKeys.messages.conversations });
      void queryClient.invalidateQueries({ queryKey: queryKeys.messages.unreadCount });
      if (fromUserId) void queryClient.invalidateQueries({ queryKey: queryKeys.messages.thread(fromUserId) });
      break;
    }
    case "message:read": {
      // fromUserId = the reader: our messages to them are now read ("seen").
      const { fromUserId } = payload as RealtimeEventPayloads["message:read"];
      if (fromUserId) void queryClient.invalidateQueries({ queryKey: queryKeys.messages.thread(fromUserId) });
      break;
    }
    default:
      break;
  }
};
