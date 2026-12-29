import { config } from "dotenv";
import { defineConfig } from "prisma/config";

// Prisma 7 no longer reads .env by itself. Variables that are already set win.
config({ quiet: true });

const shadowDatabaseUrl = process.env.SHADOW_DATABASE_URL;

export default defineConfig({
  schema: "prisma/schema.prisma",
  migrations: { path: "prisma/migrations" },
  datasource: {
    // Not `env()`, which throws when the variable is missing: `prisma generate` needs no database.
    url: process.env.DATABASE_URL ?? "",
    ...(shadowDatabaseUrl ? { shadowDatabaseUrl } : {}),
  },
});
