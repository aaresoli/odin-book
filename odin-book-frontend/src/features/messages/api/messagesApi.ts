import type {
  ConversationsResponse,
  CountResponse,
  MarkReadResponse,
  Message,
  MessagesResponse,
} from "@shared/types";
import { apiFetch } from "../../../shared/api/authenticatedFetch";

/** DMs (PLAN.md §3 "Messages"). Cursors are opaque; thread pages go back in time. */

export const fetchConversations = (cursor: string | null, signal?: AbortSignal) =>
  apiFetch<ConversationsResponse>("/api/messages/conversations", {
    query: { cursor: cursor ?? undefined },
    signal,
  });

export const fetchMessagesUnreadCount = (signal?: AbortSignal) =>
  apiFetch<CountResponse>("/api/messages/unread-count", { signal });

/** Newest page first; each page is ascending; `nextCursor` loads the next *older* page. No side effects. */
export const fetchMessageThread = (userId: string, cursor: string | null, signal?: AbortSignal) =>
  apiFetch<MessagesResponse>(`/api/messages/${userId}`, { query: { cursor: cursor ?? undefined }, signal });

export const sendMessage = (userId: string, content: string) =>
  apiFetch<Message>(`/api/messages/${userId}`, { method: "POST", body: { content } });

export const markThreadRead = (userId: string) =>
  apiFetch<MarkReadResponse>(`/api/messages/${userId}/read`, { method: "POST" });

/** 204; the server throttles to one event per pair every 2 s. */
export const sendTypingIndicator = (userId: string) =>
  apiFetch<null>(`/api/messages/${userId}/typing`, { method: "POST" });
