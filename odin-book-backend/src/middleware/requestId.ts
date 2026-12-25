import { randomUUID } from "node:crypto";
import type { IncomingMessage, ServerResponse } from "node:http";
import type { RequestHandler } from "express";

const INCOMING_ID = /^[A-Za-z0-9._:-]{1,128}$/;

/**
 * Accepts a well-formed incoming `X-Request-Id` (from a proxy) or generates a UUID, stores it
 * on `req.id` and echoes it in the `X-Request-Id` response header. Used as pino-http's
 * `genReqId` so log lines and error bodies share the same id.
 */
export const resolveRequestId = (req: IncomingMessage, res: ServerResponse): string => {
  const existing = (req as IncomingMessage & { id?: unknown }).id;
  if (typeof existing === "string" && existing) return existing;

  const header = req.headers["x-request-id"];
  const incoming = Array.isArray(header) ? header[0] : header;
  const id = incoming && INCOMING_ID.test(incoming) ? incoming : randomUUID();

  (req as IncomingMessage & { id?: string }).id = id;
  if (!res.headersSent) res.setHeader("X-Request-Id", id);
  return id;
};

export const requestId: RequestHandler = (req, res, next) => {
  resolveRequestId(req, res);
  next();
};

export const getRequestId = (req: IncomingMessage): string | undefined => {
  const id = (req as IncomingMessage & { id?: unknown }).id;
  return typeof id === "string" ? id : undefined;
};

export default requestId;
