/**
 * Lean read path: hot read queries (feeds, lists, profiles, auth) go straight to Postgres via
 * `pg`, bypassing the Prisma query engine (which costs ~0.5 ms and a JSON round trip per
 * query). Prisma stays the ORM for writes, transactions and migrations.
 *
 * Queries are written with `Prisma.sql` (safe parameter binding); {@link sql} sends its
 * `$1…$n` text and values. Pass a transaction client (`db`) to run inside a Prisma transaction.
 *
 * Two pools:
 * - `read`: the default (`DB_READ_POOL_SIZE`, default 20), `statement_timeout` 5 s as a safety net.
 * - `search`: a small bulkhead for full-text/trigram search (`statement_timeout` 2 s, SEC-06),
 *   so expensive searches can never starve the feed. The timeout is a connection startup
 *   parameter: no `SET` round trip per query.
 * Both run with JIT compilation off (see `getPool`).
 *
 * Every query runs as a named prepared statement (name = hash of its text), so each connection
 * parses it once and Postgres can reuse the plan. `DB_PREPARE=0` turns this off, e.g. behind a
 * pooler in transaction mode that doesn't track prepared statements.
 */
import type { Prisma } from "@prisma/client";
import { createHash } from "node:crypto";
import pg from "pg";
import { getEnv } from "../config/env.js";
import { AppError } from "../lib/AppError.js";
import type { Db } from "../lib/relationships.js";

// `timestamp(3)` columns hold UTC (Prisma's convention): parse them as UTC, not local time.
pg.types.setTypeParser(pg.types.builtins.TIMESTAMP, (value) => new Date(`${value.replace(" ", "T")}Z`));

type PoolName = "read" | "search";

const POOL_CONFIG = {
  read: { sizeVariable: "DB_READ_POOL_SIZE", statementTimeoutMs: 5_000 },
  search: { sizeVariable: "DB_SEARCH_POOL_SIZE", statementTimeoutMs: 2_000 },
} as const satisfies Record<PoolName, { sizeVariable: string; statementTimeoutMs: number }>;

const pools = new Map<PoolName, pg.Pool>();

/** Translate Prisma's schema option to a PostgreSQL startup setting. */
const connectionString = (): string => {
  const raw = process.env.DATABASE_URL;
  if (!raw) throw new Error("DATABASE_URL is not set");
  const url = new URL(raw);
  const schema = url.searchParams.get("schema") || "public";
  const searchPath = pg.escapeIdentifier(schema).replace(/[\\\s]/g, "\\$&");
  const existingOptions = url.searchParams.get("options") ?? "";
  url.searchParams.set("options", `${existingOptions} -c jit=off -c search_path=${searchPath}`.trim());
  for (const key of [
    "schema",
    "connection_limit",
    "pool_timeout",
    "pgbouncer",
    "statement_cache_size",
    "socket_timeout",
  ]) {
    url.searchParams.delete(key);
  }
  return url.toString();
};

const getPool = (name: PoolName): pg.Pool => {
  let pool = pools.get(name);
  if (!pool) {
    const config = POOL_CONFIG[name];
    pool = new pg.Pool({
      connectionString: connectionString(),
      max: getEnv()[config.sizeVariable],
      statement_timeout: config.statementTimeoutMs,
      idleTimeoutMillis: 30_000,
      application_name: `odin-book-api:${name}`,
    });
    // An idle client erroring (e.g. the server restarted) must not crash the process.
    pool.on("error", () => undefined);
    pools.set(name, pool);
  }
  return pool;
};

export interface SqlOptions {
  /** Run on this Prisma client/transaction instead of the read pool. */
  db?: Db;
  /** Run on this already checked-out `pg` client (e.g. inside a scoped `BEGIN … SET LOCAL … COMMIT`). */
  client?: pg.PoolClient;
  pool?: PoolName;
  /** Named prepared statement (parsed and planned once per connection). Text must be constant. */
  name?: string;
  /**
   * `false`: send as an unnamed statement, planned for its actual parameters every time. For
   * queries whose best plan depends on the values (search patterns), where a cached generic
   * plan can be several times slower.
   */
  prepare?: boolean;
}

/** Statement name for a query text: the same text always maps to the same prepared statement. */
const statementName = (text: string): string => `q${createHash("sha1").update(text).digest("base64url").slice(0, 20)}`;

/** Runs a callback with a checked-out client from the named pool (always released). */
export async function withSqlClient<T>(name: PoolName, fn: (client: pg.PoolClient) => Promise<T>): Promise<T> {
  const client = await getPool(name).connect();
  try {
    return await fn(client);
  } finally {
    client.release();
  }
}

/** Runs a `Prisma.sql` query and returns its rows. */
export async function sql<T>(query: Prisma.Sql, options: SqlOptions = {}): Promise<T[]> {
  if (options.db) return options.db.$queryRawUnsafe<T[]>(query.text, ...query.values);
  const prepare = options.prepare !== false && getEnv().DB_PREPARE === "1";
  const name = prepare ? (options.name ?? statementName(query.text)) : undefined;
  const target = options.client ?? getPool(options.pool ?? "read");
  const result = await target.query<T & pg.QueryResultRow>({
    text: query.text,
    values: query.values,
    ...(name ? { name } : {}),
  });
  return result.rows;
}

/** True for Postgres `query_canceled` (statement timeout), from either driver. */
export const isStatementTimeout = (error: unknown): boolean => (error as { code?: string } | null)?.code === "57014";

/** Error handler for `search` pool queries: a statement timeout becomes a friendly 400. */
export const rethrowSearchError = (error: unknown): never => {
  if (isStatementTimeout(error)) throw AppError.badRequest("Search took too long; try a more specific query");
  throw error;
};

/** Closes the pools (graceful shutdown, tests). */
export async function closeSqlPools(): Promise<void> {
  const all = [...pools.values()];
  pools.clear();
  await Promise.allSettled(all.map((pool) => pool.end()));
}
