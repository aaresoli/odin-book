import {
  useInfiniteQuery,
  useMutation,
  useQuery,
  useQueryClient,
} from "@tanstack/react-query";
import * as messagesApi from "../api/messagesApi";
import { queryKeys } from "../../../shared/api/queryKeys";
import type {
  Conversation,
  MessageItem,
  PaginatedMessages,
} from "../../../shared/types";
import useAuth from "../../auth/context/useAuth";

export const useConversationsQuery = () =>
  useQuery<Conversation[]>({
    queryKey: queryKeys.messages.conversations,
    queryFn: messagesApi.fetchConversations,
    staleTime: 1000 * 20,
  });

export const useMessageThread = (userId: string) =>
  useInfiniteQuery<PaginatedMessages>({
    queryKey: queryKeys.messages.thread(userId),
    queryFn: ({ pageParam }) =>
      messagesApi.fetchMessageThread({
        userId,
        pageParam: pageParam as string | null,
      }),
    getNextPageParam: (lastPage) => lastPage.nextCursor || undefined,
    initialPageParam: null,
    enabled: Boolean(userId),
    staleTime: 1000 * 10,
  });

interface OptimisticContext {
  rolledBack?: boolean;
}

export const useSendMessageMutation = (userId: string) => {
  const queryClient = useQueryClient();
  const { user } = useAuth();

  return useMutation<MessageItem, Error, string, OptimisticContext>({
    mutationFn: (content) => messagesApi.sendMessage({ userId, content }),
    onMutate: async (content) => {
      if (!user) return {};
      const key = queryKeys.messages.thread(userId);
      await queryClient.cancelQueries({ queryKey: key });
      const optimistic: MessageItem = {
        id: `optimistic-${Date.now()}`,
        content,
        senderId: user.id,
        recipientId: userId,
        createdAt: new Date().toISOString(),
        isRead: false,
        sender: {
          id: user.id,
          username: user.username,
          handler: user.handler,
          avatar: user.avatar,
        },
        recipient: { id: userId, username: "", handler: "", avatar: null },
      };
      queryClient.setQueryData<{ pages: PaginatedMessages[]; pageParams: unknown[] }>(
        key,
        (old) => {
          if (!old) {
            return {
              pages: [{ messages: [optimistic], nextCursor: null }],
              pageParams: [null],
            };
          }
          const [first, ...rest] = old.pages;
          return {
            ...old,
            pages: [
              { ...first, messages: [...first.messages, optimistic] },
              ...rest,
            ],
          };
        },
      );
      return {};
    },
    onSuccess: async () => {
      await queryClient.invalidateQueries({
        queryKey: queryKeys.messages.thread(userId),
      });
      await queryClient.invalidateQueries({
        queryKey: queryKeys.messages.conversations,
      });
    },
    onError: async () => {
      await queryClient.invalidateQueries({
        queryKey: queryKeys.messages.thread(userId),
      });
    },
  });
};

export const useMarkThreadReadMutation = (userId: string) => {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: () => messagesApi.markThreadRead(userId),
    onSuccess: () => {
      queryClient.invalidateQueries({
        queryKey: queryKeys.messages.conversations,
      });
    },
  });
};
