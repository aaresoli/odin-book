import { authenticatedFetch } from "../../../shared/api/authenticatedFetch";
import type {
  Conversation,
  MessageItem,
  PaginatedMessages,
} from "../../../shared/types";

export const fetchConversations = async () => {
  const data = await authenticatedFetch<{ conversations: Conversation[] }>(
    "/api/messages/conversations",
  );
  return data.conversations;
};

export const fetchMessageThread = ({
  userId,
  pageParam = null,
}: {
  userId: string;
  pageParam?: string | null;
}) =>
  authenticatedFetch<PaginatedMessages>(
    `/api/messages/${userId}${pageParam ? `?cursor=${pageParam}` : ""}`,
  );

export const sendMessage = ({
  userId,
  content,
}: {
  userId: string;
  content: string;
}) =>
  authenticatedFetch<MessageItem>(`/api/messages/${userId}`, {
    method: "POST",
    body: { content },
  });

export const markThreadRead = (userId: string) =>
  authenticatedFetch(`/api/messages/${userId}/read`, { method: "POST" });

export const sendTypingIndicator = (userId: string) =>
  authenticatedFetch(`/api/messages/${userId}/typing`, { method: "POST" });
