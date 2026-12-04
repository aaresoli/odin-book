import { ApiError, codeForStatus, type ErrorCode } from "./ApiError";
import { emitUnauthorized } from "./authEvents";
import { takeBootResponse } from "./bootPrefetch";
import { apiUrl } from "./config";
import { combineSignals, currentSessionSignal } from "./session";
import { parseJsonResponse } from "./parseJsonResponse";
import { getToken } from "./tokenStorage";

export { apiUrl } from "./config";
export { getToken } from "./tokenStorage";

export type HttpMethod = "GET" | "POST" | "PUT" | "PATCH" | "DELETE";

export interface FetchOptions extends Omit<RequestInit, "body" | "method"> {
  method?: HttpMethod;
  /** Plain objects/arrays are sent as JSON; `FormData`/strings are sent as-is. */
  body?: unknown;
  /** Query parameters; `undefined`/`null`/`""` values are dropped. */
  query?: Record<string, string | number | boolean | null | undefined>;
  /**
   * `true` (default): send the bearer token; without one the call fails with a 401 `ApiError`.
   * `false`: anonymous call (login, register).
   */
  auth?: boolean;
}

interface ErrorEnvelope {
  message?: string;
  code?: ErrorCode;
  details?: unknown;
  requestId?: string;
}

const withQuery = (path: string, query: FetchOptions["query"]): string => {
  if (!query) return path;
  const params = new URLSearchParams();
  for (const [key, value] of Object.entries(query)) {
    if (value === undefined || value === null || value === "") continue;
    params.set(key, String(value));
  }
  const search = params.toString();
  if (!search) return path;
  return `${path}${path.includes("?") ? "&" : "?"}${search}`;
};

const isBodyInit = (body: unknown): body is BodyInit =>
  typeof body === "string" ||
  body instanceof FormData ||
  body instanceof Blob ||
  body instanceof URLSearchParams ||
  body instanceof ArrayBuffer;

const parseRetryAfter = (value: string | null): number | undefined => {
  if (!value) return undefined;
  const seconds = Number(value);
  return Number.isFinite(seconds) && seconds >= 0 ? seconds : undefined;
};

/**
 * The single HTTP entry point for the Odin Book API.
 *
 * - Resolves with the parsed JSON body (`null` for 204/empty bodies).
 * - Rejects with an {@link ApiError} for every failure (HTTP, network, abort, bad JSON).
 * - A 401 on an authenticated call reports the session as expired (`authEvents`), which logs the
 *   user out and sends them to /login with a return path. Stale requests sent with an older token
 *   don't affect a newer session.
 * - Pass TanStack Query's `signal` so cancelled queries cancel the request:
 *   `queryFn: ({ signal }) => apiFetch<Post>(\`/api/post/${id}\`, { signal })`.
 */
export const apiFetch = async <T = unknown>(path: string, options: FetchOptions = {}): Promise<T> => {
  const { auth = true, body, query, headers: extraHeaders, ...init } = options;
  const headers = new Headers(extraHeaders);
  headers.set("Accept", "application/json");

  let token: string | null = null;
  if (auth) {
    token = getToken();
    if (!token) {
      throw new ApiError({ status: 401, code: "unauthorized", message: "You're signed out. Please sign in again." });
    }
    headers.set("Authorization", `Bearer ${token}`);
  }

  let requestBody: BodyInit | undefined;
  if (body !== undefined && body !== null) {
    if (isBodyInit(body)) {
      requestBody = body;
      if (typeof body === "string" && !headers.has("Content-Type")) {
        headers.set("Content-Type", "application/json");
      }
    } else {
      requestBody = JSON.stringify(body);
      headers.set("Content-Type", "application/json");
    }
  }

  // Requests end with the session that started them (logout/account switch aborts them, R2-02).
  const signal = combineSignals(init.signal, currentSessionSignal());
  const url = apiUrl(withQuery(path, query));
  let response: Response;
  try {
    const isRead = (init.method ?? "GET") === "GET" && requestBody === undefined;
    const early = isRead ? takeBootResponse(url, token) : null;
    const adopted = early ? await early : null;
    if (signal.aborted) throw new DOMException("Aborted", "AbortError");
    response = adopted ?? (await fetch(url, { ...init, signal, headers, body: requestBody }));
  } catch (error) {
    if (signal.aborted || (error instanceof DOMException && error.name === "AbortError")) {
      throw new ApiError({ status: 0, code: "aborted", message: "The request was cancelled." });
    }
    throw new ApiError({
      status: 0,
      code: "network_error",
      message: "Can't reach Odin Book. Check your connection and try again.",
    });
  }

  if (response.ok) {
    return (await parseJsonResponse<T>(response)) as T;
  }

  let envelope: ErrorEnvelope | null = null;
  try {
    envelope = await parseJsonResponse<ErrorEnvelope>(response);
  } catch {
    envelope = null;
  }

  const error = new ApiError({
    status: response.status,
    code: envelope?.code ?? codeForStatus(response.status),
    message: envelope?.message || response.statusText || "Request failed.",
    details: envelope?.details,
    requestId: envelope?.requestId ?? response.headers.get("X-Request-Id") ?? undefined,
    retryAfter: parseRetryAfter(response.headers.get("Retry-After")),
  });

  if (response.status === 401 && token) {
    emitUnauthorized({ token });
  }

  throw error;
};
