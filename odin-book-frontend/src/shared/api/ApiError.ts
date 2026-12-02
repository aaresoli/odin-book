import type { ApiErrorCode } from "@shared/types";

/** Client-side codes for failures that never reached (or never came from) the API. */
export type ClientErrorCode = "network_error" | "aborted" | "invalid_response";

export type ErrorCode = ApiErrorCode | ClientErrorCode;

/** Field errors as produced by zod's `flatten()` (the API's `validation_error.details`). */
export interface FieldErrors {
  formErrors?: string[];
  fieldErrors?: Record<string, string[] | undefined>;
}

export interface ApiErrorInit {
  status: number;
  code: ErrorCode;
  message: string;
  details?: unknown;
  requestId?: string;
  /** Seconds, from `Retry-After` (429). */
  retryAfter?: number;
}

/**
 * Every failure from `apiFetch` is an `ApiError`:
 * - HTTP errors carry the API envelope `{ message, code, details?, requestId? }` and the status;
 * - network failures have `status: 0, code: "network_error"`;
 * - aborted requests have `status: 0, code: "aborted"`.
 */
export class ApiError extends Error {
  readonly status: number;
  readonly code: ErrorCode;
  readonly details?: unknown;
  readonly requestId?: string;
  readonly retryAfter?: number;

  constructor({ status, code, message, details, requestId, retryAfter }: ApiErrorInit) {
    super(message);
    this.name = "ApiError";
    this.status = status;
    this.code = code;
    this.details = details;
    this.requestId = requestId;
    this.retryAfter = retryAfter;
  }

  /** True for HTTP 4xx answers (the request itself is wrong; retrying won't help). */
  get isClientError(): boolean {
    return this.status >= 400 && this.status < 500;
  }

  get isNetworkError(): boolean {
    return this.code === "network_error";
  }
}

export const isApiError = (error: unknown): error is ApiError => error instanceof ApiError;

/** 401: missing/invalid/expired/revoked session. */
export const isUnauthorizedError = (error: unknown): boolean =>
  isApiError(error) && error.status === 401;

export const isAbortError = (error: unknown): boolean =>
  (isApiError(error) && error.code === "aborted") ||
  (error instanceof DOMException && error.name === "AbortError");

/** HTTP status → default code, for error bodies that aren't the API envelope (proxies, 502 pages). */
export const codeForStatus = (status: number): ApiErrorCode => {
  if (status === 400) return "bad_request";
  if (status === 401) return "unauthorized";
  if (status === 403) return "forbidden";
  if (status === 404) return "not_found";
  if (status === 409) return "conflict";
  if (status === 413) return "payload_too_large";
  if (status === 415) return "unsupported_media_type";
  if (status === 429) return "rate_limited";
  return status >= 500 ? "internal_error" : "bad_request";
};

/** A message suitable for a toast or inline error. */
export const getErrorMessage = (error: unknown, fallback = "Something went wrong. Please try again."): string => {
  if (isApiError(error)) {
    if (error.isNetworkError) return "Can't reach Odin Book. Check your connection and try again.";
    return error.message || fallback;
  }
  if (error instanceof Error && error.message) return error.message;
  return fallback;
};

/**
 * Per-field messages from a `validation_error` (first message per field).
 * Returns `{}` for any other error.
 */
export const getFieldErrors = (error: unknown): Record<string, string> => {
  if (!isApiError(error) || error.code !== "validation_error") return {};
  const details = error.details as FieldErrors | undefined;
  const result: Record<string, string> = {};
  for (const [field, messages] of Object.entries(details?.fieldErrors ?? {})) {
    if (messages?.[0]) result[field] = messages[0];
  }
  return result;
};
