import type { RequestHandler } from "express";
import { AppError } from "../lib/AppError.js";

/** Where the SPA sends its authenticated reads when the API is on another origin. */
export const READ_TUNNEL_PATH = "/api/read";

const MAX_PATH_LENGTH = 2048;

/**
 * `POST /api/read` with `{ "path": "/api/…?…" }` is handled exactly like `GET <path>`: the request
 * is rewritten in place and continues through the normal stack (rate limit, auth, validation,
 * handler, error handling).
 *
 * Why: a cross-origin request with an `Authorization` header needs a CORS preflight, and
 * browsers cache preflights per URL. With every read on its own URL (each post, profile and
 * page cursor), most first visits to a URL cost an extra round trip; through this single URL
 * the preflight is paid once per two hours (`Access-Control-Max-Age`).
 *
 * Only API paths are accepted, never this endpoint itself. Bearer auth means no CSRF exposure.
 */
export const readTunnel: RequestHandler = (req, _res, next) => {
  const path = (req.body as { path?: unknown } | undefined)?.path;
  if (
    typeof path !== "string" ||
    path.length > MAX_PATH_LENGTH ||
    !path.startsWith("/api/") ||
    /[\s#\\]/.test(path) ||
    path.split("?")[0] === READ_TUNNEL_PATH
  ) {
    next(AppError.badRequest("Invalid read path"));
    return;
  }

  const queryAt = path.indexOf("?");
  const parseQuery = req.app.get("query parser fn") as (query: string) => Record<string, unknown>;
  req.method = "GET";
  req.url = path;
  req.originalUrl = path;
  req.body = undefined;
  // Express parsed the (empty) query of the POST already; parse the tunnelled one.
  (req as { query: unknown }).query = parseQuery(queryAt === -1 ? "" : path.slice(queryAt + 1));
  delete req.headers["content-type"];
  delete req.headers["content-length"];
  next();
};
