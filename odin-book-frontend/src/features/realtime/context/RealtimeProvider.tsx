import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  type ReactNode,
} from "react";
import { useQueryClient } from "@tanstack/react-query";
import useAuth from "../../auth/context/useAuth";
import { queryKeys } from "../../../shared/api/queryKeys";
import RealtimeContext, {
  type RealtimeListeners,
} from "./RealtimeContext";

const TOKEN_NAME = import.meta.env.VITE_TOKEN;
const API_URL = import.meta.env.VITE_API_URL;

const parseEvent = <T,>(event: MessageEvent): T | null => {
  try {
    return JSON.parse(event.data) as T;
  } catch {
    return null;
  }
};

const RealtimeProvider = ({ children }: { children: ReactNode }) => {
  const { user } = useAuth();
  const queryClient = useQueryClient();
  const subscribersRef = useRef(new Set<RealtimeListeners>());

  const subscribe = useCallback((listeners: RealtimeListeners) => {
    subscribersRef.current.add(listeners);
    return () => {
      subscribersRef.current.delete(listeners);
    };
  }, []);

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
        queryKey: queryKeys.notifications.listRoot(user.id),
      });
      subscribersRef.current.forEach((listeners) =>
        listeners.onNotification?.(),
      );
    };

    const handleMessage = (event: MessageEvent) => {
      queryClient.invalidateQueries({
        queryKey: queryKeys.messages.conversations,
      });
      queryClient.invalidateQueries({ queryKey: ["messageThread"] });
      const data = parseEvent<{ fromUserId: string; messageId: string }>(event);
      if (!data) return;
      subscribersRef.current.forEach((listeners) =>
        listeners.onMessage?.(data),
      );
    };

    const handleMessageRead = (event: MessageEvent) => {
      const data = parseEvent<{ fromUserId: string }>(event);
      if (!data) return;
      subscribersRef.current.forEach((listeners) =>
        listeners.onMessageRead?.(data),
      );
    };

    const handleMessageTyping = (event: MessageEvent) => {
      const data = parseEvent<{ fromUserId: string }>(event);
      if (!data) return;
      subscribersRef.current.forEach((listeners) =>
        listeners.onMessageTyping?.(data),
      );
    };

    const handlePresence = (event: MessageEvent) => {
      const data = parseEvent<{ userId: string; online: boolean }>(event);
      if (!data) return;
      subscribersRef.current.forEach((listeners) =>
        listeners.onPresence?.(data),
      );
    };

    eventSource.addEventListener("notification", handleNotification);
    eventSource.addEventListener("message", handleMessage);
    eventSource.addEventListener("message:read", handleMessageRead);
    eventSource.addEventListener("message:typing", handleMessageTyping);
    eventSource.addEventListener("presence", handlePresence);

    return () => eventSource.close();
  }, [queryClient, user?.id]);

  const value = useMemo(() => ({ subscribe }), [subscribe]);

  return (
    <RealtimeContext.Provider value={value}>
      {children}
    </RealtimeContext.Provider>
  );
};

export default RealtimeProvider;
