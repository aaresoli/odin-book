import type { InfiniteData, QueryClient } from "@tanstack/react-query";
import type { ConversationsResponse, Message, MessagesResponse } from "@shared/types";
import { queryKeys } from "../../../shared/api/queryKeys";

export type ThreadData = InfiniteData<MessagesResponse, unknown>;
export type ConversationsData = InfiniteData<ConversationsResponse, unknown>;

/** Messages of a thread in chronological order (pages are newest-first, each ascending). */
export const flattenThread = (data: ThreadData | undefined): Message[] =>
  data ? [...data.pages].reverse().flatMap((page) => page.messages) : [];

/** Appends `message` to the newest page unless it's already cached (idempotent). */
export const appendMessage = (
  queryClient: QueryClient,
  partnerId: string,
  message: Message,
  updatedAt?: number,
): void => {
  queryClient.setQueryData<ThreadData>(
    queryKeys.messages.thread(partnerId),
    (data) => {
      if (!data?.pages.length) return data;
      if (data.pages.some((page) => page.messages.some((m) => m.id === message.id))) return data;
      const [newest, ...older] = data.pages;
      return { ...data, pages: [{ ...newest, messages: [...newest.messages, message] }, ...older] };
    },
    { updatedAt },
  );
};

/**
 * Adds a message we just sent. A fetch of the thread that is still in flight may have been
 * answered before the send and would replace the thread without it:
 * - a refetch is cancelled and started again;
 * - a first load or an older page is left to finish, then the message is added (again).
 */
export const addSentMessage = async (queryClient: QueryClient, partnerId: string, message: Message): Promise<void> => {
  const filters = { queryKey: queryKeys.messages.thread(partnerId), exact: true };
  const query = queryClient.getQueryCache().find<ThreadData>(filters);
  if (!query) return;
  const fetching = query.state.fetchStatus !== "idle";

  if (fetching && (query.state.data === undefined || query.state.fetchMeta?.fetchMore)) {
    const addWhenSettled = () => {
      // A logout or account switch may have removed this thread meanwhile.
      if (queryClient.getQueryCache().find(filters) === query) void addSentMessage(queryClient, partnerId, message);
    };
    void query.promise?.then(addWhenSettled, addWhenSettled);
    appendMessage(queryClient, partnerId, message);
    return;
  }

  if (fetching) await queryClient.cancelQueries(filters);
  appendMessage(queryClient, partnerId, message);
  if (fetching) void queryClient.invalidateQueries(filters);
};

/** Marks messages in a thread read: `fromId`'s messages (they were read by the other side). */
export const markThreadMessagesRead = (queryClient: QueryClient, partnerId: string, senderId: string): void => {
  queryClient.setQueryData<ThreadData>(queryKeys.messages.thread(partnerId), (data) =>
    data
      ? {
          ...data,
          pages: data.pages.map((page) => ({
            ...page,
            messages: page.messages.map((m) => (m.senderId === senderId && !m.isRead ? { ...m, isRead: true } : m)),
          })),
        }
      : data,
  );
};

/** Zeroes a conversation's unread badge in the list. */
export const clearConversationUnread = (queryClient: QueryClient, partnerId: string): void => {
  queryClient.setQueryData<ConversationsData>(queryKeys.messages.conversations, (data) =>
    data
      ? {
          ...data,
          pages: data.pages.map((page) => ({
            ...page,
            conversations: page.conversations.map((c) => (c.user.id === partnerId ? { ...c, unreadCount: 0 } : c)),
          })),
        }
      : data,
  );
};
