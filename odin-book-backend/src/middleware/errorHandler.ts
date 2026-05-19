import type { ErrorRequestHandler, RequestHandler } from "express";
import { AppError } from "../lib/AppError.js";
import logger from "../lib/logger.js";

export const notFoundHandler: RequestHandler = (_req, res) => {
  res.status(404).json({ message: "Route not found", code: "not_found" });
};

export const errorHandler: ErrorRequestHandler = (err, req, res, _next) => {
  const isProd = process.env.NODE_ENV === "production";

  if (err instanceof AppError) {
    logger.warn(
      { code: err.code, status: err.status, path: req.originalUrl },
      err.message,
    );
    res.status(err.status).json({
      message: err.message,
      code: err.code,
      ...(err.details && !isProd ? { details: err.details } : {}),
    });
    return;
  }

  logger.error({ err, path: req.originalUrl }, "Unhandled error");

  res.status(500).json({
    message: isProd ? "Something went wrong" : err.message,
    code: "internal_error",
    ...(isProd ? {} : { stack: err.stack }),
  });
};
