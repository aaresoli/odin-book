import compression from "compression";
import cors from "cors";
import express, { type Express } from "express";
import helmet from "helmet";
import type { Logger } from "pino";
import { getEnv } from "./config/env.js";
import prisma from "./db/prisma.js";
import defaultLogger from "./lib/logger.js";
import { asyncHandler } from "./lib/asyncHandler.js";
import { pingRedis } from "./lib/redis.js";
import { errorHandler, notFoundHandler } from "./middleware/errorHandler.js";
import { createRateLimiters } from "./middleware/rateLimits.js";
import { requestId } from "./middleware/requestId.js";
import { createRequestLogger } from "./middleware/requestLogger.js";
import { createApiRouter } from "./routes/index.js";
import { READ_TUNNEL_PATH, readTunnel } from "./middleware/readTunnel.js";

export type BuildAppOptions = {
  /** Override the RATE_LIMITS env switch (tests). */
  rateLimits?: boolean;
  /** Override TRUST_PROXY (tests). */
  trustProxy?: boolean | number | string;
  /** Logger for request logs (tests capture output). */
  logger?: Logger;
};

const DB_PING_TIMEOUT_MS = 2_000;

const pingDatabase = async (): Promise<"ok" | "error"> => {
  let timer: NodeJS.Timeout | undefined;
  try {
    await Promise.race([
      prisma.$queryRaw`SELECT 1`,
      new Promise((_, reject) => {
        timer = setTimeout(() => reject(new Error("DB ping timeout")), DB_PING_TIMEOUT_MS);
      }),
    ]);
    return "ok";
  } catch {
    return "error";
  } finally {
    clearTimeout(timer);
  }
};

export function buildApp(options: BuildAppOptions = {}): Express {
  const env = getEnv();
  const app = express();

  app.disable("x-powered-by");
  app.set("trust proxy", options.trustProxy ?? env.TRUST_PROXY);

  app.use(requestId);
  app.use(createRequestLogger(options.logger ?? defaultLogger));
  // JSON-only API: keep the headers that matter for non-document responses (nosniff, HSTS and a
  // CSP that forbids rendering/framing a response); helmet's document-oriented defaults (COOP,
  // CORP, Origin-Agent-Cluster, X-Frame-Options, Referrer-Policy, …) cost ~600 bytes per
  // response and protect nothing here.
  app.use(
    helmet({
      contentSecurityPolicy: { useDefaults: false, directives: { defaultSrc: ["'none'"], frameAncestors: ["'none'"] } },
      crossOriginEmbedderPolicy: false,
      crossOriginOpenerPolicy: false,
      crossOriginResourcePolicy: false,
      originAgentCluster: false,
      referrerPolicy: false,
      xDnsPrefetchControl: false,
      xDownloadOptions: false,
      xFrameOptions: false,
      xPermittedCrossDomainPolicies: false,
      xXssProtection: false,
    }),
  );
  app.use(compression());
  app.use(
    cors({
      origin: env.clientOrigins.length === 1 ? env.clientOrigins[0] : env.clientOrigins,
      methods: ["GET", "POST", "PUT", "PATCH", "DELETE"],
      allowedHeaders: ["Authorization", "Content-Type", "X-Request-Id", "If-None-Match"],
      exposedHeaders: ["X-Request-Id", "Retry-After", "ETag"],
      credentials: false,
      // Preflight cache (per URL). Chrome caps this at 2 h, Firefox at 24 h.
      maxAge: 7200,
    }),
  );
  app.use(express.json({ limit: "1mb" }));

  // Discloses nothing (SEC-31).
  app.get("/", (_req, res) => {
    res.json({ status: "ok" });
  });
  app.get("/health", (_req, res) => {
    res.json({ status: "ok" });
  });
  app.get(
    "/health/ready",
    asyncHandler(async (_req, res) => {
      const [db, redis] = await Promise.all([pingDatabase(), pingRedis()]);
      const status = db !== "ok" ? "error" : redis === "error" ? "degraded" : "ok";
      res.status(db === "ok" ? 200 : 503).json({ status, db, redis });
    }),
  );

  const rateLimitsEnabled = options.rateLimits ?? env.rateLimitsEnabled;
  const limiters = createRateLimiters(rateLimitsEnabled);

  // Rewrites `POST /api/read {path}` into `GET path` before anything below sees it.
  app.post(READ_TUNNEL_PATH, readTunnel);
  app.use("/api", limiters.api);
  app.use("/api", createApiRouter(limiters));

  app.use(notFoundHandler);
  app.use(errorHandler);

  return app;
}
