/** Which databases the suite may use. Shared by the global setup, the workers and tests/setup.ts. */

const nameOf = (url: string) => decodeURIComponent(new URL(url).pathname.replace(/^\//, ""));

const withName = (url: string, name: string) => {
  const next = new URL(url);
  next.pathname = `/${encodeURIComponent(name)}`;
  return next.toString();
};

/**
 * Every test TRUNCATEs all tables, so refuse to run against anything that doesn't look like a
 * disposable test database (name must contain "test"), unless explicitly overridden.
 */
export const requireTestDatabaseUrl = (): string => {
  const url = process.env.DATABASE_URL;
  if (!url) {
    throw new Error("DATABASE_URL must be set for tests (point at a disposable test DB).");
  }
  let dbName: string;
  try {
    dbName = nameOf(url);
  } catch {
    throw new Error("DATABASE_URL is not a valid URL.");
  }
  if (!/test/i.test(dbName) && process.env.ALLOW_TEST_DB_TRUNCATE !== "1") {
    throw new Error(
      `Refusing to run tests against database "${dbName}": the suite TRUNCATEs every table. ` +
        'Use a database whose name contains "test" (e.g. odin_book_test) or set ALLOW_TEST_DB_TRUNCATE=1.',
    );
  }
  return url;
};

/** Each parallel worker gets its own copy of the migrated database: odin_book_test_w1, _w2, … */
export const workerDatabase = (baseUrl: string, worker: number | string) => {
  const base = nameOf(baseUrl);
  // The copies are dropped and recreated, so their names must always say "test".
  const name = `${/test/i.test(base) ? base : `${base}_test`}_w${worker}`;
  return { base, name, url: withName(baseUrl, name), adminUrl: withName(baseUrl, "postgres") };
};
