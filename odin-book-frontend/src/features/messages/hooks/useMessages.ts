import { useInfiniteQuery, useQuery, useQueryClient } from "@tanstack/react-query";
import { useSessionMutation } from "../../../shared/api/useSessionMutation";
import type { CountResponse, MarkReadResponse, Message } from "@shared/types";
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

/**
 * `POST /api/messages/:id/read` — call only while the thread is visible and has unread incoming
 * messages. Optimistically clears the conversation badge and the thread's unread flags.
 */
export const useMarkThreadReadMutation = (userId: string) => {
  const queryClient = useQueryClient();
  return useSessionMutation<MarkReadResponse, Error, void>({
    mutationFn: () => messagesApi.markThreadRead(userId),
    onMutate: () => {
      markThreadMessagesRead(queryClient, userId, userId);
      clearConversationUnread(queryClient, userId);
    },
    onSettled: () => {
      void queryClient.invalidateQueries({ queryKey: queryKeys.messages.unreadCount });
    },
  });
};
