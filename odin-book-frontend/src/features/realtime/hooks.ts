import { useContext, useEffect, useMemo, useRef } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import type { PresenceResponse, RealtimeEventName } from "@shared/types";
import { useLatest } from "../../hooks/useLatest";
import { apiFetch } from "../../shared/api/authenticatedFetch";
import { queryKeys } from "../../shared/api/queryKeys";
import { RealtimeContext } from "./RealtimeContext";
import type { RealtimeHandler, RealtimeStatus } from "./realtimeClient";

/**
 * Runs `handler` for every `event` from the server. The latest handler is always used (no stale
 * closures, no re-subscribing on each render). Outside a `RealtimeProvider` it does nothing.
 *
 * ```ts
 * useRealtimeEvent("message:typing", ({ fromUserId }) => showTyping(fromUserId));
 * ```
 */
export const useRealtimeEvent = <E extends RealtimeEventName>(
  event: E,
  handler: RealtimeHandler<E> | undefined,
): void => {
  const context = useContext(RealtimeContext);
  const handlerRef = useLatest(handler);
  const subscribe = context?.subscribe;
  const enabled = Boolean(handler);

  useEffect(() => {
    if (!subscribe || !enabled) return undefined;
    return subscribe(event, (payload) => handlerRef.current?.(payload));
  }, [subscribe, event, enabled, handlerRef]);
};

/** Connection state: `idle | connecting | open | reconnecting`. */
export const useRealtimeStatus = (): RealtimeStatus => useContext(RealtimeContext)?.status ?? "idle";

/** `GET /api/realtime/presence?ids=…` (≤100 ids) → ids that are online. */
export const fetchPresence = async (userIds: readonly string[], signal?: AbortSignal): Promise<string[]> => {
  if (userIds.length === 0) return [];
  const { online } = await apiFetch<PresenceResponse>("/api/realtime/presence", {
    query: { ids: userIds.slice(0, 100).join(",") },
    signal,
  });
  return online;
};

/**
 * Live presence for a set of users: a snapshot from the API, kept current by `presence` events.
 * Returns the set of online ids.
 */
export const usePresence = (userIds: readonly string[]): ReadonlySet<string> => {
  const queryClient = useQueryClient();
  const key = queryKeys.realtime.presence(userIds);
  const query = useQuery({
    queryKey: key,
    queryFn: ({ signal }) => fetchPresence(userIds, signal),
    enabled: userIds.length > 0,
    staleTime: 60_000,
  });

  useRealtimeEvent("presence", ({ userId, online }) => {
    for (const [queryKey, current] of queryClient.getQueriesData<string[]>({ queryKey: queryKeys.realtime.all })) {
      const ids = typeof queryKey[2] === "string" ? queryKey[2].split(",") : [];
      if (!current || !ids.includes(userId)) continue;
      const has = current.includes(userId);
      if (online && !has) queryClient.setQueryData<string[]>(queryKey, [...current, userId]);
      if (!online && has)
        queryClient.setQueryData<string[]>(
          queryKey,
          current.filter((id) => id !== userId),
        );
    }
  });

  // Snapshots are refreshed after reconnects (events may have been missed).
  const status = useRealtimeStatus();
  const { refetch } = query;
  const previousStatus = useRef(status);
  useEffect(() => {
    if (status === "open" && previousStatus.current === "reconnecting" && userIds.length > 0) void refetch();
    previousStatus.current = status;
  }, [status, refetch, userIds.length]);

  const { data } = query;
  return useMemo(() => new Set(data ?? []), [data]);
};
