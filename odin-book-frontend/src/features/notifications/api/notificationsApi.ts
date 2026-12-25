import type { NotificationFilter } from "@shared/schemas/users";
import type { CountResponse, NotificationsResponse, SuccessResponse } from "@shared/types";
import { apiFetch } from "../../../shared/api/authenticatedFetch";

export const fetchNotifications = (cursor: string | null, filter?: NotificationFilter, signal?: AbortSignal) =>
  apiFetch<NotificationsResponse>("/api/user/notifications", {
    query: { cursor: cursor ?? undefined, filter },
    signal,
  });

export const fetchNotificationsUnreadCount = (signal?: AbortSignal) =>
  apiFetch<CountResponse>("/api/user/notifications/unread-count", { signal });

export const markAllNotificationsRead = () =>
  apiFetch<SuccessResponse>("/api/user/notifications/read-all", { method: "POST" });
