import * as Sentry from "@sentry/node";
import type { ErrorRequestHandler, RequestHandler } from "express";
import { ZodError } from "zod";
import { AppError } from "../lib/AppError.js";
import logger from "../lib/logger.js";
import { mapPrismaError } from "../lib/prismaErrors.js";
import { getRequestId } from "./requestId.js";

/** JSON 404 for unknown routes (mounted after every router). */
export const notFoundHandler: RequestHandler = (_req, _res, next) => {
  next(AppError.notFound("Route not found"));
};

const statusCodeFor = (status: number): AppError["code"] => {
  switch (status) {
    case 400:
      return "bad_request";
    case 401:
      return "unauthorized";
    case 403:
      return "forbidden";
    case 404:
      return "not_found";
    case 409:
      return "conflict";
    case 413:
      return "payload_too_large";
    case 415:
      return "unsupported_media_type";
    case 429:
      return "rate_limited";
    default:
      return "bad_request";
  }
};

const flattenZod = (error: ZodError) => error.flatten();

/**
 * Normalizes anything thrown into an AppError. Unknown errors become a generic 500 whose
 * message is only exposed in development.
 */
export const toAppError = (err: unknown): AppError => {
  if (err instanceof AppError) return err;

  if (err instanceof ZodError) {
    return AppError.validation(err.issues[0]?.message || "Validation failed", flattenZod(err));
  }

  const prismaMapped = mapPrismaError(err);
  if (prismaMapped) return prismaMapped;

  if (err && typeof err === "object") {
    const candidate = err as {
      type?: unknown;
      name?: unknown;
      code?: unknown;
      status?: unknown;
      statusCode?: unknown;
      expose?: unknown;
      message?: unknown;
    };

    // body-parser / raw-body errors
    switch (candidate.type) {
      case "entity.parse.failed":
        return AppError.badRequest("Malformed JSON body");
      case "entity.too.large":
        return AppError.payloadTooLarge("Request body is too large");
      case "encoding.unsupported":
      case "charset.unsupported":
        return AppError.unsupportedMediaType("Unsupported request encoding");
      case "request.aborted":
        return AppError.badRequest("Request aborted");
      default:
        break;
    }

    // multer (kept generic so this works once multer is removed)
    if (candidate.name === "MulterError") {
      if (candidate.code === "LIMIT_FILE_SIZE") return AppError.payloadTooLarge("File is too large");
      return AppError.badRequest(typeof candidate.message === "string" ? candidate.message : "Invalid upload");
    }

    // http-errors style 4xx
    const status = typeof candidate.status === "number" ? candidate.status : candidate.statusCode;
    if (typeof status === "number" && status >= 400 && status < 500) {
      const message =
        candidate.expose === true && typeof candidate.message === "string" ? candidate.message : "Bad request";
      return new AppError(message, status, statusCodeFor(status));
    }
  }

  const error = AppError.internal();
  error.cause = err;
  return error;
};

export const errorHandler: ErrorRequestHandler = (err, req, res, next) => {
  const requestId = getRequestId(req);
  const appError = toAppError(err);
  const isDevelopment = process.env.NODE_ENV === "development";

  if (appError.status >= 500) {
    logger.error({ err, requestId, path: req.path, method: req.method }, "Unhandled error");
    Sentry.withScope((scope) => {
      if (requestId) scope.setTag("request_id", requestId);
      if (req.user?.id) scope.setUser({ id: req.user.id });
      Sentry.captureException(err);
    });
  } else {
    logger.debug({ code: appError.code, status: appError.status, requestId }, appError.message);
  }

  if (res.headersSent) {
    // Streaming response (e.g. SSE): nothing sensible to send; let Express close the socket.
    next(err);
    return;
  }

  if (appError.headers) {
    for (const [name, value] of Object.entries(appError.headers)) res.setHeader(name, value);
  }

  const exposeInternal = isDevelopment && appError.status >= 500 && err instanceof Error;

  res.status(appError.status).json({
    message: exposeInternal ? (err as Error).message : appError.message,
    code: appError.code,
    ...(appError.details !== undefined ? { details: appError.details } : {}),
    ...(requestId ? { requestId } : {}),
    ...(exposeInternal ? { stack: (err as Error).stack } : {}),
  });
};

export default errorHandler;
