export class AppError extends Error {
  status: number;
  code: string;
  details?: unknown;

  constructor(message: string, status = 500, code = "internal_error", details?: unknown) {
    super(message);
    this.name = "AppError";
    this.status = status;
    this.code = code;
    this.details = details;
  }

  static badRequest(message = "Bad request", details?: unknown): AppError {
    return new AppError(message, 400, "bad_request", details);
  }

  static unauthorized(message = "Unauthorized"): AppError {
    return new AppError(message, 401, "unauthorized");
  }

  static forbidden(message = "Forbidden"): AppError {
    return new AppError(message, 403, "forbidden");
  }

  static notFound(message = "Resource not found"): AppError {
    return new AppError(message, 404, "not_found");
  }

  static conflict(message = "Conflict"): AppError {
    return new AppError(message, 409, "conflict");
  }
}
