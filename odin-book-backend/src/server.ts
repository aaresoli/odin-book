import "dotenv/config";
import * as Sentry from "@sentry/node";
import cron from "node-cron";
import { buildApp } from "./app.js";
import prisma from "./db/prisma.js";
import logger from "./lib/logger.js";
import { disconnectRealtime } from "./lib/realtime.js";
import { getCommandClient } from "./lib/redis.js";

if (process.env.SENTRY_DSN) {
  Sentry.init({
    dsn: process.env.SENTRY_DSN,
    environment: process.env.NODE_ENV || "development",
    tracesSampleRate: 0.1,
  });
  logger.info("Sentry initialized");
}

const PORT = Number(process.env.PORT) || 3000;

const app = await buildApp();
const server = app.listen(PORT, () => {
  logger.info(`Server listening on port ${PORT}`);
});

const flushViewCounts = async () => {
  try {
    const client = await getCommandClient();
    if (!client) return;

    const pending = await client.hGetAll("post:views:pending");
    const entries = Object.entries(pending);
    if (entries.length === 0) return;

    await client.del("post:views:pending");

    await Promise.all(
      entries.map(([postId, count]) =>
        prisma.post
          .update({
            where: { id: postId },
            data: { viewCount: { increment: Number(count) } },
          })
          .catch(() => null),
      ),
    );

    logger.debug({ count: entries.length }, "Flushed pending view counts");
  } catch (error) {
    logger.warn({ err: error }, "View count flush failed");
  }
};

const cronTask = cron.schedule("0 * * * *", flushViewCounts);

const shutdown = async () => {
  logger.info("Shutting down");
  cronTask.stop();
  await flushViewCounts();
  await disconnectRealtime();
  server.close(() => process.exit(0));
};

process.on("SIGINT", shutdown);
process.on("SIGTERM", shutdown);
