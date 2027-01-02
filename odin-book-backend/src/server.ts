import "dotenv/config";
import type { Server } from "node:http";
import * as Sentry from "@sentry/node";
import { EnvValidationError, getEnv } from "./config/env.js";
import logger from "./lib/logger.js";

/**
 * Process entry point. Start in production with
 *   node --import ./dist/odin-book-backend/src/instrument.js dist/odin-book-backend/src/server.js
 */

let env;
try {
  env = getEnv();
} catch (error) {
  if (error instanceof EnvValidationError) {
    // Plain stderr so the message is readable even when log shipping is not set up yet.
    console.error(error.message);
    process.exit(1);
  }
  throw error;
}

if (env.RATE_LIMITS === "off" && env.isProduction) {
  logger.warn("RATE_LIMITS=off is ignored in production");
}

const [
  { buildApp },
  { default: prisma },
  { initRedis, disconnectRedis },
  { startJobs, stopJobs },
  { closeAllRealtimeStreams },
  { resetLocalRealtimeState },
  { closeSqlPools },
  { waitForPendingDestroys },
  { shutdownEmbedder },
] = await Promise.all([
  import("./app.js"),
  import("./db/prisma.js"),
  import("./lib/redis.js"),
  import("./lib/jobs.js"),
  import("./modules/realtime/streams.js"),
  import("./lib/realtime.js"),
  import("./db/sql.js"),
  import("./lib/media.js"),
  import("./modules/posts/services/semantic/embedder.js"),
]);

initRedis();

const app = buildApp();
const server: Server = app.listen(env.PORT, (error) => {
  // Express 5 reports listen failures (e.g. EADDRINUSE) here; rethrow so the process exits.
  if (error) throw error;
  logger.info({ port: env.PORT, env: env.NODE_ENV }, "Server listening");
});
// Keep-alive longer than typical proxy idle timeouts (Fly: 60 s) to avoid 502 races.
server.keepAliveTimeout = 65_000;
server.headersTimeout = 66_000;

startJobs();

const SHUTDOWN_TIMEOUT_MS = 10_000;
let shuttingDown = false;

const shutdown = async (signal: string, exitCode = 0) => {
  if (shuttingDown) return;
  shuttingDown = true;
  logger.info({ signal }, "Shutting down");

  const hardExit = setTimeout(() => {
    logger.error("Graceful shutdown timed out; forcing exit");
    process.exit(1);
  }, SHUTDOWN_TIMEOUT_MS);
  hardExit.unref();

  // 1. Stop accepting new connections; 2. end SSE streams (they would keep close() pending);
  // 3. drop idle keep-alive sockets; in-flight requests finish normally.
  const serverClosed = new Promise<void>((resolve) => server.close(() => resolve()));
  await closeAllRealtimeStreams();
  server.closeIdleConnections();
  await stopJobs({ finalFlush: true });
  await serverClosed;

  resetLocalRealtimeState();
  // Background media destroys may still be running; hardExit bounds the wait if Cloudinary hangs.
  await Promise.allSettled([
    prisma.$disconnect(),
    closeSqlPools(),
    disconnectRedis(),
    shutdownEmbedder(),
    waitForPendingDestroys(),
    Sentry.close(2_000),
  ]);
  clearTimeout(hardExit);
  logger.info("Shutdown complete");
  process.exit(exitCode);
};

for (const signal of ["SIGINT", "SIGTERM"] as const) {
  process.on(signal, () => {
    void shutdown(signal);
  });
}

process.on("unhandledRejection", (reason) => {
  logger.error({ err: reason }, "Unhandled promise rejection");
  Sentry.captureException(reason);
});

process.on("uncaughtException", (error) => {
  logger.fatal({ err: error }, "Uncaught exception");
  Sentry.captureException(error);
  void shutdown("uncaughtException", 1);
});
