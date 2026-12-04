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
  // Keep HSTS on every response. CORS can finish a bodyless preflight without document headers.
  app.use(helmet.strictTransportSecurity());
  app.use(
    cors({
      origin: env.clientOrigins.length === 1 ? env.clientOrigins[0] : env.clientOrigins,
      methods: ["GET", "POST", "PUT", "PATCH", "DELETE"],
      allowedHeaders: ["Authorization", "Content-Type", "X-Request-Id"],
      exposedHeaders: ["X-Request-Id", "Retry-After", "RateLimit", "RateLimit-Policy"],
      credentials: false,
      maxAge: 600,
    }),
  );
  app.use(helmet({ crossOriginEmbedderPolicy: false, strictTransportSecurity: false }));
  app.use(compression());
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

  app.use("/api", limiters.api);
  app.use("/api", createApiRouter(limiters));

  app.use(notFoundHandler);
  app.use(errorHandler);

  return app;
}
