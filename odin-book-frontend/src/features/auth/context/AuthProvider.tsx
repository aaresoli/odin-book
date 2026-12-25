import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "@/shared/lib/toast";
import type { AuthUser } from "@shared/types";
import AuthContext, {
  type AuthContextValue,
  type AuthResult,
  type LoginCredentials,
  type RegisterCredentials,
  type SessionEndReason,
  type SessionStatus,
} from "./AuthContext";
import { fetchMe, loginRequest, registerRequest } from "../api/authApi";
import { onUnauthorized } from "../../../shared/api/authEvents";
import { startNewSessionEpoch } from "../../../shared/api/session";
import {
  ApiError,
  getErrorMessage,
  getFieldErrors,
  isApiError,
  isUnauthorizedError,
} from "../../../shared/api/ApiError";
import { TOKEN_STORAGE_KEY } from "../../../shared/api/config";
import { queryKeys } from "../../../shared/api/queryKeys";
import { clearToken, getToken, setToken } from "../../../shared/api/tokenStorage";

/** Session checks retry network/5xx failures a few times before showing "can't reach". */
const SESSION_RETRIES = 3;

export const SESSION_EXPIRED_TOAST_ID = "session-expired";

const toFailure = (error: unknown): Extract<AuthResult, { success: false }> => {
  const fieldErrors = getFieldErrors(error);
  if (isApiError(error) && error.status === 409) {
    if (/email/i.test(error.message)) fieldErrors.email = error.message;
    else if (/handle/i.test(error.message)) fieldErrors.handler = error.message;
  }
  return {
    success: false,
    error: getErrorMessage(error, "Something went wrong. Please try again."),
    fieldErrors,
    status: isApiError(error) ? error.status : 0,
    cause: error,
  };
};

interface AuthProviderProps {
  children: ReactNode;
  /** Test seam: delay between session-check retries (default: exponential, ≤ 8 s). */
  sessionRetryDelayMs?: number;
}

/**
 * Owns the session. The current user lives in React Query (`queryKeys.auth.me`); the token in
 * localStorage. Must be rendered inside `QueryClientProvider`.
 *
 * - Only a 401 ends a session; network/5xx failures keep it (`status: "unreachable"`, FE-05).
 * - Any 401 from `apiFetch` with the current token ends the session (SEC-30, FE-13).
 * - Logout, login, register and a token change in another tab clear the whole query cache (FE-01).
 */
export const AuthProvider = ({ children, sessionRetryDelayMs }: AuthProviderProps) => {
  const queryClient = useQueryClient();
  const [token, setTokenState] = useState<string | null>(() => getToken());
  const [endedReason, setEndedReason] = useState<SessionEndReason | null>(null);
  const tokenRef = useRef(token);

  const applyToken = useCallback((next: string | null) => {
    tokenRef.current = next;
    setTokenState(next);
  }, []);

  const resetCache = useCallback(() => {
    // New epoch first: in-flight requests abort and late mutation callbacks from the previous
    // session become no-ops instead of writing into the next user's cache (R2-02).
    startNewSessionEpoch();
    queryClient.getMutationCache().clear();
    void queryClient.cancelQueries();
    queryClient.clear();
  }, [queryClient]);

  const meQuery = useQuery({
    queryKey: queryKeys.auth.me,
    queryFn: ({ signal }) => fetchMe(signal),
    enabled: Boolean(token),
    staleTime: Infinity,
    gcTime: Infinity,
    retry: (failureCount, error) =>
      !isUnauthorizedError(error) &&
      !(isApiError(error) && error.isClientError && error.status !== 429) &&
      failureCount < SESSION_RETRIES,
    retryDelay: (attempt) => sessionRetryDelayMs ?? Math.min(1000 * 2 ** attempt, 8000),
  });

  const endSession = useCallback(
    (reason: SessionEndReason) => {
      clearToken();
      applyToken(null);
      setEndedReason(reason);
      resetCache();
    },
    [applyToken, resetCache],
  );

  const logout = useCallback(() => endSession("logout"), [endSession]);

  const expireSession = useCallback(() => {
    endSession("expired");
    toast.error("Your session has ended", {
      id: SESSION_EXPIRED_TOAST_ID,
      description: "Sign in again to continue.",
    });
  }, [endSession]);

  // A 401 for the current token ends the session; a stale request's 401 is ignored.
  useEffect(
    () =>
      onUnauthorized(({ token: usedToken }) => {
        if (usedToken === tokenRef.current) expireSession();
      }),
    [expireSession],
  );

  // Another tab signed in, out, or switched accounts.
  useEffect(() => {
    const onStorage = (event: StorageEvent) => {
      if (event.key !== null && event.key !== TOKEN_STORAGE_KEY) return;
      const next = getToken();
      if (next === tokenRef.current) return;
      resetCache();
      applyToken(next);
      setEndedReason(next ? null : "logout");
    };
    window.addEventListener("storage", onStorage);
    return () => window.removeEventListener("storage", onStorage);
  }, [applyToken, resetCache]);

  const startSession = useCallback(
    (newToken: string, user: AuthUser) => {
      resetCache();
      setToken(newToken);
      queryClient.setQueryData(queryKeys.auth.me, user);
      setEndedReason(null);
      applyToken(newToken);
      toast.dismiss(SESSION_EXPIRED_TOAST_ID);
    },
    [applyToken, queryClient, resetCache],
  );

  const login = useCallback(
    async (credentials: LoginCredentials): Promise<AuthResult> => {
      try {
        const { token: newToken, user } = await loginRequest(credentials);
        startSession(newToken, user);
        return { success: true, user };
      } catch (error) {
        return toFailure(error);
      }
    },
    [startSession],
  );

  const register = useCallback(
    async (input: RegisterCredentials): Promise<AuthResult> => {
      try {
        const { token: newToken, user } = await registerRequest(input);
        startSession(newToken, user);
        return { success: true, user };
      } catch (error) {
        return toFailure(error);
      }
    },
    [startSession],
  );

  const replaceToken = useCallback(
    (next: string) => {
      setToken(next);
      applyToken(next);
    },
    [applyToken],
  );

  const updateUser = useCallback(async (): Promise<AuthUser | null> => {
    if (!tokenRef.current) return null;
    try {
      return await queryClient.fetchQuery({
        queryKey: queryKeys.auth.me,
        queryFn: ({ signal }) => fetchMe(signal),
        staleTime: 0,
      });
    } catch {
      return null;
    }
  }, [queryClient]);

  const setUser = useCallback(
    (user: AuthUser) => {
      queryClient.setQueryData(queryKeys.auth.me, user);
    },
    [queryClient],
  );

  const { refetch } = meQuery;
  const retrySession = useCallback(() => {
    void refetch();
  }, [refetch]);

  const user = token ? (meQuery.data ?? null) : null;
  const sessionError =
    token && !user && meQuery.isError && !isUnauthorizedError(meQuery.error)
      ? meQuery.error instanceof ApiError
        ? meQuery.error
        : null
      : null;

  let status: SessionStatus;
  if (!token) status = "anonymous";
  else if (user) status = "authenticated";
  else if (meQuery.isError && !isUnauthorizedError(meQuery.error)) status = "unreachable";
  else status = "initializing";

  // Only meaningful while there is no user (the retry button on the "can't reach" screen):
  // background refreshes of a signed-in session must not change the context value, or every
  // `useAuth` consumer (each post card) re-renders twice per refresh.
  const checkingSession = Boolean(token) && !user && meQuery.isFetching;

  const value = useMemo<AuthContextValue>(
    () => ({
      user,
      status,
      loading: status === "initializing",
      checkingSession,
      sessionError,
      endedReason,
      login,
      register,
      logout,
      expireSession,
      replaceToken,
      updateUser,
      setUser,
      retrySession,
    }),
    [
      user,
      status,
      checkingSession,
      sessionError,
      endedReason,
      login,
      register,
      logout,
      expireSession,
      replaceToken,
      updateUser,
      setUser,
      retrySession,
    ],
  );

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
};

export default AuthProvider;
