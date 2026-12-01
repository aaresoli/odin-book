/**
 * Error codes of the API error envelope `{ message, code, details?, requestId? }` (PLAN §3).
 */
export type ErrorCode =
  | "bad_request"
  | "validation_error"
  | "invalid_password"
  | "unauthorized"
  | "forbidden"
  | "demo_read_only"
  | "likes_private"
  | "not_found"
  | "conflict"
  | "payload_too_large"
  | "unsupported_media_type"
  | "rate_limited"
  | "uploads_disabled"
  | "internal_error";

export class AppError extends Error {
  status: number;
  code: ErrorCode | (string & {});
  details?: unknown;
  /** Extra response headers (e.g. `Retry-After`). */
  headers?: Record<string, string>;

  constructor(
    message: string,
    status = 500,
    code: ErrorCode | (string & {}) = "internal_error",
    details?: unknown,
  ) {
    super(message);
    this.name = "AppError";
    this.status = status;
    this.code = code;
    this.details = details;
  }

  static badRequest(message = "Bad request", details?: unknown): AppError {
    return new AppError(message, 400, "bad_request", details);
  }

  /** 400 with zod-style flattened field errors in `details`. */
  static validation(message = "Validation failed", details?: unknown): AppError {
    return new AppError(message, 400, "validation_error", details);
  }

  static unauthorized(message = "Unauthorized"): AppError {
    return new AppError(message, 401, "unauthorized");
  }

  static forbidden(message = "Forbidden", code: ErrorCode = "forbidden"): AppError {
    return new AppError(message, 403, code);
  }

  static demoReadOnly(message = "The demo account is read-only for this action"): AppError {
    return new AppError(message, 403, "demo_read_only");
  }

  static likesPrivate(message = "Likes are private"): AppError {
    return new AppError(message, 403, "likes_private");
  }

  static notFound(message = "Resource not found"): AppError {
    return new AppError(message, 404, "not_found");
  }

  static conflict(message = "Conflict"): AppError {
    return new AppError(message, 409, "conflict");
  }

  static payloadTooLarge(message = "Payload too large"): AppError {
    return new AppError(message, 413, "payload_too_large");
  }

  static unsupportedMediaType(message = "Unsupported media type"): AppError {
    return new AppError(message, 415, "unsupported_media_type");
  }

  static rateLimited(message = "Too many requests, please try again later", retryAfterSeconds?: number): AppError {
    const error = new AppError(message, 429, "rate_limited");
    if (retryAfterSeconds !== undefined) {
      error.headers = { "Retry-After": String(Math.max(1, Math.ceil(retryAfterSeconds))) };
    }
    return error;
  }

  static uploadsDisabled(message = "Uploads are not configured on this server"): AppError {
    return new AppError(message, 503, "uploads_disabled");
  }

  static internal(message = "Something went wrong"): AppError {
    return new AppError(message, 500, "internal_error");
  }
}

export const isAppError = (error: unknown): error is AppError => error instanceof AppError;
