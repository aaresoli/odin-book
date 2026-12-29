import { execSync } from "node:child_process";
import { PrismaPg } from "@prisma/adapter-pg";
import { PrismaClient } from "@prisma/client";
import type { TestProject } from "vitest/node";
import { requireTestDatabaseUrl, workerDatabase } from "./testDatabase.js";

const quote = (identifier: string) => `"${identifier.replaceAll('"', '""')}"`;

/**
 * Runs once per `vitest` call: migrates the test database, then copies it once per worker, so test
 * files can run in parallel without truncating each other's rows. With one worker there is nothing
 * to copy and the suite uses DATABASE_URL itself.
 */
export default async function globalSetup(project: TestProject) {
  const url = requireTestDatabaseUrl();
  execSync("npx prisma migrate deploy", { stdio: "inherit" });

  const workers = project.config.maxWorkers;
  if (workers === 1) return;

  const { adminUrl } = workerDatabase(url, 1);
  const admin = new PrismaClient({ adapter: new PrismaPg({ connectionString: adminUrl }) });
  try {
    for (let worker = 1; worker <= workers; worker++) {
      const { base, name } = workerDatabase(url, worker);
      await admin.$executeRawUnsafe(`DROP DATABASE IF EXISTS ${quote(name)} WITH (FORCE)`);
      await admin.$executeRawUnsafe(`CREATE DATABASE ${quote(name)} TEMPLATE ${quote(base)}`);
    }
  } catch (cause) {
    throw new Error(
      "Could not create the per-worker test databases. The database user needs CREATEDB, and nothing " +
        "else may be connected to the test database. TEST_WORKERS=1 runs the suite without them.",
      { cause },
    );
  } finally {
    await admin.$disconnect();
  }
}
