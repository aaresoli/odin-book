import { MutationCache, QueryCache, QueryClient } from "@tanstack/react-query";
import { toast } from "@/shared/lib/toast";
import { getErrorMessage, isAbortError, isApiError, isUnauthorizedError } from "./ApiError";

const MAX_QUERY_RETRIES = 2;

/**
 * Query retry policy: never retry 4xx answers (except 408/429), at most two retries for
 * network errors and 5xx. Mutations never retry (they aren't all idempotent).
 */
export const shouldRetryQuery = (failureCount: number, error: unknown): boolean => {
  if (isAbortError(error)) return false;
  if (isApiError(error) && error.isClientError && error.status !== 408 && error.status !== 429) {
    return false;
  }
  return failureCount < MAX_QUERY_RETRIES;
};

/** Toast id: sonner replaces a toast with the same id, so repeated failures show once. */
export const BACKGROUND_ERROR_TOAST_ID = "background-refresh-error";

/**
 * Background failures (a refetch of data that's already on screen) aren't shown by pages, so
 * surface them once as a toast. First-load failures are rendered by the page (`ErrorState`), and
 * 401s are handled by the session (redirect to /login).
 */
const reportBackgroundError = (error: unknown, hadData: boolean): void => {
  if (!hadData || isUnauthorizedError(error) || isAbortError(error)) return;
  toast.error("Couldn't refresh", {
    id: BACKGROUND_ERROR_TOAST_ID,
    description: getErrorMessage(error),
  });
};

export const createQueryClient = (): QueryClient =>
  new QueryClient({
    queryCache: new QueryCache({
      onError: (error, query) => reportBackgroundError(error, query.state.data !== undefined),
    }),
    mutationCache: new MutationCache(),
    defaultOptions: {
      queries: {
        staleTime: 1000 * 30,
        gcTime: 1000 * 60 * 10,
        refetchOnWindowFocus: false,
        retry: shouldRetryQuery,
      },
      mutations: {
        retry: 0,
      },
    },
  });
