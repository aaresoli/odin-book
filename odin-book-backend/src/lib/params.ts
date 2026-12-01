import type { Request } from "express";
import { AppError } from "./AppError.js";

export const param = (req: Request, key: string): string => {
  const value = req.params[key];
  return typeof value === "string" ? value : "";
};

export const optionalQuery = (req: Request, key: string): string | undefined => {
  const value = req.query[key];
  return typeof value === "string" ? value : undefined;
};

const UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export const isUuid = (value: unknown): value is string => typeof value === "string" && UUID_PATTERN.test(value);

/**
 * Route param that must be a UUID. A malformed id can't match any row, so it is a 404
 * (`not_found`), per the API contract — never a 400/500.
 */
export const uuidParam = (req: Request, key: string, notFoundMessage = "Resource not found"): string => {
  const value = param(req, key);
  if (!isUuid(value)) throw AppError.notFound(notFoundMessage);
  return value;
};
