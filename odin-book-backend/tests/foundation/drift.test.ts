import { execFileSync } from "node:child_process";
import { describe, expect, it } from "vitest";

const shadow = process.env.SHADOW_DATABASE_URL;

/**
 * schema.prisma must match the migration history exactly (BE-13). Needs an
 * empty scratch database in SHADOW_DATABASE_URL; CI can run
 * `npm run db:check-drift` instead.
 */
describe.skipIf(!shadow)("prisma schema drift", () => {
  it("migrate diff between migrations and schema.prisma is empty", () => {
    const output = execFileSync(
      "npx",
      [
        "prisma",
        "migrate",
        "diff",
        "--from-migrations",
        "prisma/migrations",
        "--to-schema-datamodel",
        "prisma/schema.prisma",
        "--shadow-database-url",
        shadow as string,
        "--script",
      ],
      { encoding: "utf8" },
    );
    expect(output.trim()).toMatch(/^(-- This is an empty migration\.)?$/);
  }, 120_000);
});
