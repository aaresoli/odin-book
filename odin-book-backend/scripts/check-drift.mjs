// Fails if the migrations and schema.prisma differ. SHADOW_DATABASE_URL must point to an empty scratch database.
import { spawnSync } from "node:child_process";
import { createRequire } from "node:module";

const shadow = process.env.SHADOW_DATABASE_URL;
if (!shadow) {
  console.error("Set SHADOW_DATABASE_URL to an empty scratch database.");
  process.exit(1);
}
const prisma = createRequire(import.meta.url).resolve("prisma/build/index.js");
const { status } = spawnSync(
  process.execPath,
  [
    prisma,
    "migrate",
    "diff",
    "--from-migrations",
    "prisma/migrations",
    "--to-schema-datamodel",
    "prisma/schema.prisma",
    "--shadow-database-url",
    shadow,
    "--exit-code",
  ],
  { stdio: "inherit" },
);
process.exitCode = status ?? 1;
