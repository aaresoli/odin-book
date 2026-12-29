/** Connection settings shared by the Prisma adapter (`prisma.ts`) and the lean read pools (`sql.ts`). */
import pg from "pg";

/** Options of a Prisma `DATABASE_URL` that PostgreSQL and `pg` do not know. */
const PRISMA_OPTIONS = [
  "schema",
  "connection_limit",
  "pool_timeout",
  "pgbouncer",
  "statement_cache_size",
  "socket_timeout",
];

const databaseUrl = (): URL => {
  const raw = process.env.DATABASE_URL;
  if (!raw) throw new Error("DATABASE_URL is not set");
  return new URL(raw);
};

const schemaOf = (url: URL): string => url.searchParams.get("schema") || "public";

/** `DATABASE_URL` for `pg`: Prisma's schema option becomes a startup setting, its other options are removed. */
export const connectionString = (): string => {
  const url = databaseUrl();
  const searchPath = pg.escapeIdentifier(schemaOf(url)).replace(/[\\\s]/g, "\\$&");
  const existingOptions = url.searchParams.get("options") ?? "";
  url.searchParams.set("options", `${existingOptions} -c jit=off -c search_path=${searchPath}`.trim());
  for (const key of PRISMA_OPTIONS) url.searchParams.delete(key);
  return url.toString();
};

/** The first of `candidates` that is a whole number of at least `min`. */
const firstNumber = (min: number, fallback: number, ...candidates: (string | null | undefined)[]): number =>
  candidates.flatMap((raw) => (raw ? [Number(raw)] : [])).find((n) => Number.isInteger(n) && n >= min) ?? fallback;

/**
 * Pool settings for Prisma's `pg` adapter. The size is `DB_WRITE_POOL_SIZE` unless `DATABASE_URL` has
 * a `connection_limit`. That option and `pool_timeout` (seconds, 0 waits forever) still work, although
 * Prisma itself ignores them since version 7. Reads `process.env` because scripts import this module
 * without the API's other settings; `config/env.ts` validates the size at boot.
 */
export const prismaPoolSettings = (): { schema: string; pool: pg.PoolConfig } => {
  const url = databaseUrl();
  return {
    schema: schemaOf(url),
    pool: {
      connectionString: connectionString(),
      max: firstNumber(1, 10, url.searchParams.get("connection_limit"), process.env.DB_WRITE_POOL_SIZE),
      // Covers both waiting for a free connection and opening a new one. `pg` would wait forever.
      connectionTimeoutMillis: firstNumber(0, 10, url.searchParams.get("pool_timeout")) * 1_000,
      // `pg` closes idle connections after 10 s, so quiet periods would end in a slow write.
      idleTimeoutMillis: 300_000,
      application_name: "odin-book-api:prisma",
    },
  };
};
