import { useInfiniteQuery, useQuery, useQueryClient, type QueryClient } from "@tanstack/react-query";
import { useSessionMutation } from "../../../shared/api/useSessionMutation";
import type { CountResponse, MarkReadResponse, Message } from "@shared/types";
import { cancelRefetches } from "../../../shared/api/cancelRefetches";
import { queryKeys } from "../../../shared/api/queryKeys";
import * as messagesApi from "../api/messagesApi";
import { addSentMessage, clearConversationUnread, markThreadMessagesRead } from "../lib/threadCache";

/** Conversation list (most recent first), cursor pages. */
export const useConversationsQuery = () =>
  useInfiniteQuery({
    queryKey: queryKeys.messages.conversations,
    queryFn: ({ pageParam, signal }) => messagesApi.fetchConversations(pageParam, signal),
    getNextPageParam: (last) => last.nextCursor ?? undefined,
    initialPageParam: null as string | null,
    staleTime: 1000 * 20,
  });

/** Unread DMs badge (realtime `message` events invalidate it). */
export const useMessagesUnreadCount = (enabled = true) =>
  useQuery<CountResponse, Error, number>({
    queryKey: queryKeys.messages.unreadCount,
    queryFn: ({ signal }) => messagesApi.fetchMessagesUnreadCount(signal),
    select: (data) => data.count,
    enabled,
    refetchOnWindowFocus: true,
    refetchInterval: 1000 * 120,
  });

/** One thread; `fetchNextPage` loads *older* messages (FE-18). */
export const useMessageThread = (userId: string, enabled = true) =>
  useInfiniteQuery({
    queryKey: queryKeys.messages.thread(userId),
    queryFn: ({ pageParam, signal }) => messagesApi.fetchMessageThread(userId, pageParam, signal),
    getNextPageParam: (last) => last.nextCursor ?? undefined,
    initialPageParam: null as string | null,
    enabled: enabled && Boolean(userId),
    staleTime: 1000 * 10,
  });

export interface SendVariables {
  /** Client id of the pending bubble this send belongs to. */
  clientId: string;
  content: string;
}

/**
 * Sends a DM. The caller shows the pending bubble (and its failure/retry state); on success the
 * server message is appended to the thread cache and the conversation list refreshes. `onError`
 * also runs when the caller has unmounted, but not after the session ended.
 */
export const useSendMessageMutation = (
  userId: string,
  { onError }: { onError?: (error: Error, variables: SendVariables) => void } = {},
) => {
  const queryClient = useQueryClient();
  return useSessionMutation<Message, Error, SendVariables>({
    mutationFn: ({ content }) => messagesApi.sendMessage(userId, content),
    onSuccess: (message) => {
      void queryClient.invalidateQueries({ queryKey: queryKeys.messages.conversations });
      return addSentMessage(queryClient, userId, message);
    },
    onError: (error, variables) => onError?.(error, variables),
  });
};

const conversationsFilter = { queryKey: queryKeys.messages.conversations, exact: true };
/** The conversation list's query while the list is on screen (never next to a thread on phones). */
const shownConversations = (queryClient: QueryClient) => {
  const query = queryClient.getQueryCache().find(conversationsFilter);
  return query?.isActive() ? query : undefined;
};

/**
 * `POST /api/messages/:id/read` — call only while the thread is visible and has unread incoming
 * messages. Optimistically clears the conversation badge and the thread's unread flags.
 */
export const useMarkThreadReadMutation = (userId: string) => {
  const queryClient = useQueryClient();
  return useSessionMutation<MarkReadResponse, Error, void>({
    mutationFn: () => messagesApi.markThreadRead(userId),
    onMutate: () => {
      // The list next to the thread may be refetching with the old count: `onSettled` asks again.
      if (shownConversations(queryClient)) void cancelRefetches(queryClient, queryKeys.messages.conversations);
      markThreadMessagesRead(queryClient, userId, userId);
      clearConversationUnread(queryClient, userId);
    },
    onSettled: (_data, error) => {
      void queryClient.invalidateQueries({ queryKey: queryKeys.messages.unreadCount });
      const list = shownConversations(queryClient);
      if (!list) return;
      if (list.state.data) void queryClient.refetchQueries(conversationsFilter);
      // Its first load may have been answered before the read.
      else if (!error)
        void list.promise?.then(
          () => clearConversationUnread(queryClient, userId),
          () => undefined,
        );
    },
  });
};
