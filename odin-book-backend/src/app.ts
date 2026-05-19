import compression from "compression";
import cors from "cors";
import express from "express";
import helmet from "helmet";
import { pinoHttp } from "pino-http";
import logger from "./lib/logger.js";
import { makeRedisAwareLimiter } from "./lib/rateLimitFactory.js";
import { errorHandler } from "./middleware/errorHandler.js";
import { createApiRouter } from "./routes/index.js";

export async function buildApp() {
  const app = express();

  app.set("trust proxy", 1);

  app.use(
    pinoHttp({
      logger,
      autoLogging: { ignore: (req) => req.url === "/health" },
      customLogLevel: (_req, res, err) => {
        if (err) return "error";
        if (res.statusCode >= 500) return "error";
        if (res.statusCode >= 400) return "warn";
        return "info";
      },
    }),
  );

  app.use(helmet({ crossOriginEmbedderPolicy: false }));
  app.use(compression());
  app.use(express.json({ limit: "1mb" }));
  app.use(express.urlencoded({ extended: true, limit: "1mb" }));

  const allowedOrigins = (process.env.CLIENT_URL || "http://localhost:5173")
    .split(",")
    .map((origin) => origin.trim())
    .filter(Boolean);

  app.use(
    cors({
      origin:
        allowedOrigins.length === 1 ? allowedOrigins[0] : allowedOrigins,
      methods: ["GET", "POST", "PUT", "PATCH", "DELETE"],
      credentials: true,
    }),
  );

  const apiLimiter = await makeRedisAwareLimiter({
    prefix: "rl:api",
    windowMs: 15 * 60 * 1000,
    limit: 1000,
    message: { message: "Too many requests, please try again later." },
  });

  const authLimiter = await makeRedisAwareLimiter({
    prefix: "rl:auth",
    windowMs: 15 * 60 * 1000,
    limit: 30,
    message: { message: "Too many auth attempts, slow down" },
  });

  const uploadLimiter = await makeRedisAwareLimiter({
    prefix: "rl:upload",
    windowMs: 15 * 60 * 1000,
    limit: 120,
    message: { message: "Too many upload signature requests" },
  });

  app.get("/", (_req, res) => {
    res.json({
      message: "Odin Book API",
      version: "2.0.0",
      endpoints: [
        "/api/auth",
        "/api/post",
        "/api/user",
        "/api/messages",
        "/api/realtime",
        "/api/uploads",
      ],
    });
  });

  app.get("/health", (_req, res) => {
    res.json({ status: "ok", uptime: process.uptime() });
  });

  app.use("/api", apiLimiter);
  app.use(
    "/api",
    createApiRouter({ auth: authLimiter, upload: uploadLimiter }),
  );

  app.use(errorHandler);

  return app;
}
