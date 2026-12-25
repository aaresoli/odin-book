import { requireTestDatabaseUrl, workerDatabase } from "./testDatabase.js";

/**
 * Listed before setup.ts in vitest.config.ts, so DATABASE_URL names this worker's own database
 * before any module creates a Prisma client.
 */
if (process.env.TEST_WORKERS !== "1") {
  process.env.DATABASE_URL = workerDatabase(requireTestDatabaseUrl(), process.env.VITEST_POOL_ID ?? "1").url;
}
