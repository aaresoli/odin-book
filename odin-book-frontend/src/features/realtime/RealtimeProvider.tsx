import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { useQueryClient, type QueryClient } from "@tanstack/react-query";
import type { RealtimeEventName, RealtimeEventPayloads } from "@shared/types";
import useAuth from "../auth/context/useAuth";
import { queryKeys } from "../../shared/api/queryKeys";
import { RealtimeContext, type RealtimeContextValue } from "./RealtimeContext";
import {
  RealtimeClient,
  type EventSourceFactory,
  type RealtimeHandler,
  type RealtimeStatus,
} from "./realtimeClient";

type AnyHandler = (payload: unknown) => void;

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
      const { fromUserId } = payload as RealtimeEventPayloads["message"];
      void queryClient.invalidateQueries({ queryKey: queryKeys.messages.conversations });
      void queryClient.invalidateQueries({ queryKey: queryKeys.messages.unreadCount });
      if (fromUserId) void queryClient.invalidateQueries({ queryKey: queryKeys.messages.thread(fromUserId) });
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

/** After a reconnect, refetch what live events would have updated meanwhile. */
const refreshAfterGap = (queryClient: QueryClient) => {
  void queryClient.invalidateQueries({ queryKey: queryKeys.notifications.all });
  void queryClient.invalidateQueries({ queryKey: queryKeys.messages.all });
};

export interface RealtimeProviderProps {
  children: ReactNode;
  /** Test seam: inject a fake EventSource. */
  createEventSource?: EventSourceFactory;
  /** Test seam: replace the ticket request. */
  getTicket?: (signal: AbortSignal) => Promise<string>;
}

/**
 * One SSE connection per tab while signed in (mounted by the protected route guard). Reconnects
 * with a fresh ticket and backoff; closes on logout or account switch.
 */
export const RealtimeProvider = ({ children, createEventSource, getTicket }: RealtimeProviderProps) => {
  const { user } = useAuth();
  const userId = user?.id ?? null;
  const queryClient = useQueryClient();
  const [status, setStatus] = useState<RealtimeStatus>("idle");
  const listenersRef = useRef(new Map<RealtimeEventName, Set<AnyHandler>>());

  const subscribe = useCallback<RealtimeContextValue["subscribe"]>((event, handler) => {
    const listeners = listenersRef.current;
    let set = listeners.get(event);
    if (!set) {
      set = new Set();
      listeners.set(event, set);
    }
    const entry = handler as AnyHandler;
    set.add(entry);
    return () => {
      set?.delete(entry);
    };
  }, []);

  useEffect(() => {
    if (!userId) return undefined;
    const client = new RealtimeClient({
      createEventSource,
      getTicket,
      onStatusChange: setStatus,
      onReconnected: () => refreshAfterGap(queryClient),
      onEvent: (event, payload) => {
        applyRealtimeCacheEffects(queryClient, event, payload);
        for (const handler of [...(listenersRef.current.get(event) ?? [])]) {
          try {
            handler(payload);
          } catch (error) {
            console.error(`Realtime "${event}" handler failed`, error);
          }
        }
      },
    });
    client.start();
    const onOnline = () => client.reconnectNow();
    window.addEventListener("online", onOnline);
    return () => {
      window.removeEventListener("online", onOnline);
      client.stop();
    };
  }, [userId, queryClient, createEventSource, getTicket]);

  const value = useMemo<RealtimeContextValue>(() => ({ status, subscribe }), [status, subscribe]);

  return <RealtimeContext.Provider value={value}>{children}</RealtimeContext.Provider>;
};

export default RealtimeProvider;
