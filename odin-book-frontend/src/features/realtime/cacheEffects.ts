import type { QueryClient } from "@tanstack/react-query";
import type { RealtimeEventName, RealtimeEventPayloads } from "@shared/types";
import { queryKeys } from "../../shared/api/queryKeys";
import { appendMessage, type ThreadData } from "../messages/lib/threadCache";

const updateIncomingMessage = (
  queryClient: QueryClient,
  { fromUserId, messageId, message }: RealtimeEventPayloads["message"],
): void => {
  if (!fromUserId) return;
  const filters = { queryKey: queryKeys.messages.thread(fromUserId), exact: true };
  const cache = queryClient.getQueryCache();
  const query = cache.find<ThreadData>(filters);
  if (!query) return;

  const update = (): void => {
    // A logout or account switch may have removed this query while a request was pending.
    if (cache.find(filters) !== query) return;

    const { data, dataUpdatedAt, fetchStatus, isInvalidated, status } = query.state;
    const pending = query.promise;
    if (fetchStatus !== "idle" && pending) {
      // Let initial loads and pagination finish so their response cannot overwrite the event.
      void pending.then(update, update);
      return;
    }

    if (
      message &&
      message.id === messageId &&
      message.senderId === fromUserId &&
      data?.pages.length &&
      status === "success" &&
      !isInvalidated
    ) {
      const newest = data.pages[0]?.messages.at(-1);
      if (
        !newest ||
        message.createdAt > newest.createdAt ||
        (message.createdAt === newest.createdAt && message.id >= newest.id)
      ) {
        appendMessage(queryClient, fromUserId, message, dataUpdatedAt);
        return;
      }
      if (data.pages.some((page) => page.messages.some(({ id }) => id === messageId))) return;
    }

    // Re-read when the event lacks a message or would change the order of cached cursor pages.
    void queryClient.invalidateQueries(filters);
  };

  update();
};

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
      void queryClient.invalidateQueries({ queryKey: queryKeys.messages.conversations });
      void queryClient.invalidateQueries({ queryKey: queryKeys.messages.unreadCount });
      updateIncomingMessage(queryClient, payload as RealtimeEventPayloads["message"]);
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
