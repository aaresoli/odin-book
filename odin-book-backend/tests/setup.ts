import { execSync } from "node:child_process";
import { afterAll, beforeAll, beforeEach } from "vitest";
import { buildApp } from "../src/app.js";
import prisma from "../src/db/prisma.js";
import { setTestApp } from "./testApp.js";

const ensureTestEnv = () => {
  process.env.NODE_ENV = "test";
  process.env.JWT_SECRET = process.env.JWT_SECRET || "test-secret";
  process.env.SKIP_REDIS = "true";
  if (!process.env.DATABASE_URL) {
    throw new Error(
      "DATABASE_URL must be set for tests (point at a disposable test DB).",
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
  setTestApp(await buildApp());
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
  await prisma.$disconnect();
});
