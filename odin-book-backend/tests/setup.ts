import { execSync } from "node:child_process";
import { closeSqlPools } from "../src/db/sql.js";
import { afterAll, beforeAll, beforeEach } from "vitest";
import { buildApp } from "../src/app.js";
import prisma from "../src/db/prisma.js";
import { setTestApp } from "./testApp.js";

/**
 * Every test TRUNCATEs all tables, so refuse to run against anything that doesn't look like a
 * disposable test database (name must contain "test"), unless explicitly overridden.
 */
const ensureTestEnv = () => {
  const url = process.env.DATABASE_URL;
  if (!url) {
    throw new Error("DATABASE_URL must be set for tests (point at a disposable test DB).");
  }
  let dbName: string;
  try {
    dbName = decodeURIComponent(new URL(url).pathname.replace(/^\//, ""));
  } catch {
    throw new Error("DATABASE_URL is not a valid URL.");
  }
  if (!/test/i.test(dbName) && process.env.ALLOW_TEST_DB_TRUNCATE !== "1") {
    throw new Error(
      `Refusing to run tests against database "${dbName}": the suite TRUNCATEs every table. ` +
        'Use a database whose name contains "test" (e.g. odin_book_test) or set ALLOW_TEST_DB_TRUNCATE=1.',
    );
  }
};

const runMigrations = () => {
  execSync("npx prisma migrate deploy", { stdio: "inherit" });
};

beforeAll(async () => {
  ensureTestEnv();
  runMigrations();
  await prisma.$connect();
  setTestApp(buildApp());
});

beforeEach(async () => {
  const tables = await prisma.$queryRawUnsafe<{ tablename: string }[]>(
    `SELECT tablename FROM pg_tables WHERE schemaname='public' AND tablename NOT IN ('_prisma_migrations')`,
  );
  if (tables.length === 0) return;
  const quoted = tables.map((t) => `"${t.tablename}"`).join(", ");
  await prisma.$executeRawUnsafe(`TRUNCATE ${quoted} RESTART IDENTITY CASCADE;`);
});

afterAll(async () => {
  await Promise.all([prisma.$disconnect(), closeSqlPools()]);
});
