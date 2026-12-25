import type { IncomingMessage, ServerResponse } from "node:http";
import type { Logger } from "pino";
import { pinoHttp } from "pino-http";
import { redactUrl } from "../lib/logger.js";
import { resolveRequestId } from "./requestId.js";

const QUIET_PATHS = new Set(["/health", "/health/ready"]);

/**
 * pino-http with serializers that never emit headers (so no `Authorization`/cookies) and
 * strip `token=`/`ticket=` from logged URLs (SEC-02, BE-19, OPS-01).
 */
export const createRequestLogger = (logger: Logger) =>
  pinoHttp({
    logger,
    genReqId: resolveRequestId,
    autoLogging: {
      ignore: (req) => QUIET_PATHS.has((req.url ?? "").split("?")[0]),
    },
    customLogLevel: (_req, res, err) => {
      if (err || res.statusCode >= 500) return "error";
      if (res.statusCode >= 400) return "warn";
      return "info";
    },
    customProps: (req) => {
      const user = (req as IncomingMessage & { user?: { id?: string } }).user;
      return user?.id ? { userId: user.id } : {};
    },
    serializers: {
      req: (req: IncomingMessage & { id?: unknown; originalUrl?: string }) => ({
        id: req.id,
        method: req.method,
        url: redactUrl(req.originalUrl ?? req.url),
      }),
      res: (res: ServerResponse) => ({ statusCode: res.statusCode }),
    },
  });

export default createRequestLogger;
