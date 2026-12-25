import { closeSqlPools } from "../src/db/sql.js";
import { afterAll, beforeAll, beforeEach } from "vitest";
import { buildApp } from "../src/app.js";
import prisma from "../src/db/prisma.js";
import { setTestApp } from "./testApp.js";
import { requireTestDatabaseUrl } from "./testDatabase.js";

beforeAll(async () => {
  requireTestDatabaseUrl();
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
