import type { QueryClient, QueryKey } from "@tanstack/react-query";

/**
 * Cancels in-flight reads under `queryKey` so they can't overwrite an optimistic update. Queries
 * still doing their first load are left alone: there is nothing to overwrite, and a cancelled
 * first load is not started again (its page would show a skeleton forever).
 */
export const cancelRefetches = (queryClient: QueryClient, queryKey: QueryKey): Promise<void> =>
  queryClient.cancelQueries({ queryKey, predicate: (query) => query.state.data !== undefined });
