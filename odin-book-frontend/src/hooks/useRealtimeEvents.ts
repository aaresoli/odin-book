import { useEffect } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { queryKeys } from "../shared/api/queryKeys";
import useAuth from "../features/auth/context/useAuth";

const TOKEN_NAME = import.meta.env.VITE_TOKEN;
const API_URL = import.meta.env.VITE_API_URL;

interface RealtimeListeners {
  onNotification?: () => void;
  onMessage?: (data: { fromUserId: string; messageId: string }) => void;
  onMessageRead?: (data: { fromUserId: string }) => void;
  onMessageTyping?: (data: { fromUserId: string }) => void;
  onPresence?: (data: { userId: string; online: boolean }) => void;
}

const useRealtimeEvents = (listeners: RealtimeListeners = {}): void => {
  const { user } = useAuth();
  const queryClient = useQueryClient();

  useEffect(() => {
    const token = localStorage.getItem(TOKEN_NAME);
    if (!user?.id || !token) return undefined;

    const eventSource = new EventSource(
      `${API_URL}/api/realtime/stream?token=${encodeURIComponent(token)}`,
    );

    const handleNotification = () => {
      queryClient.invalidateQueries({
        queryKey: queryKeys.notifications.summary(user.id),
      });
      queryClient.invalidateQueries({
        queryKey: queryKeys.notifications.list(user.id),
      });
      listeners.onNotification?.();
    };

    const handleMessage = (event: MessageEvent) => {
      queryClient.invalidateQueries({ queryKey: queryKeys.messages.conversations });
      queryClient.invalidateQueries({ queryKey: ["messageThread"] });
      try {
        const data = JSON.parse(event.data);
        listeners.onMessage?.(data);
      } catch {
        // ignore parse errors
      }
    };

    const handleEvent =
      <T>(callback?: (data: T) => void) =>
      (event: MessageEvent) => {
        try {
          callback?.(JSON.parse(event.data) as T);
        } catch {
          // ignore parse errors
        }
      };

    eventSource.addEventListener("notification", handleNotification);
    eventSource.addEventListener("message", handleMessage);
    eventSource.addEventListener(
      "message:read",
      handleEvent<{ fromUserId: string }>(listeners.onMessageRead),
    );
    eventSource.addEventListener(
      "message:typing",
      handleEvent<{ fromUserId: string }>(listeners.onMessageTyping),
    );
    eventSource.addEventListener(
      "presence",
      handleEvent<{ userId: string; online: boolean }>(listeners.onPresence),
    );

    return () => {
      eventSource.close();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [queryClient, user?.id]);
};

export default useRealtimeEvents;
