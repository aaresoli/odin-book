import { spawnSync } from "node:child_process";
import { existsSync } from "node:fs";
import net from "node:net";
import path from "node:path";
import { fileURLToPath } from "node:url";

const rootDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const testEnvPath = path.join(rootDir, "odin-book-backend", ".env.test");
const defaultDatabaseUrl =
  "postgresql://odin_book:odin_book@127.0.0.1:5433/odin_book_test?schema=public";

if (!process.env.DATABASE_URL && existsSync(testEnvPath)) {
  process.loadEnvFile(testEnvPath);
}

const databaseUrl = process.env.DATABASE_URL || defaultDatabaseUrl;
let parsedDatabaseUrl;
try {
  parsedDatabaseUrl = new URL(databaseUrl);
} catch {
  console.error("DATABASE_URL is not a valid PostgreSQL URL.");
  process.exit(1);
}

if (!["postgres:", "postgresql:"].includes(parsedDatabaseUrl.protocol)) {
  console.error("DATABASE_URL must use the postgres or postgresql protocol.");
  process.exit(1);
}

const databaseName = decodeURIComponent(
  parsedDatabaseUrl.pathname.replace(/^\//, ""),
);
if (
  !databaseName.toLowerCase().includes("test") &&
  process.env.ALLOW_NON_TEST_DATABASE !== "true"
) {
  console.error(
    `Refusing to run destructive integration tests against database "${databaseName}".`,
  );
  console.error(
    "Use a database with 'test' in its name, or explicitly set ALLOW_NON_TEST_DATABASE=true for a disposable database.",
  );
  process.exit(1);
}

const host = parsedDatabaseUrl.hostname;
const port = Number(parsedDatabaseUrl.port || 5432);

const canConnect = () =>
  new Promise((resolve) => {
    const socket = net.createConnection({ host, port });
    let settled = false;
    const finish = (result) => {
      if (settled) return;
      settled = true;
      socket.destroy();
      resolve(result);
    };
    socket.setTimeout(750, () => finish(false));
    socket.once("connect", () => finish(true));
    socket.once("error", () => finish(false));
  });

let databaseReady = false;
for (let attempt = 0; attempt < 12; attempt += 1) {
  if (await canConnect()) {
    databaseReady = true;
    break;
  }
  await new Promise((resolve) => setTimeout(resolve, 500));
}

if (!databaseReady) {
  console.error(
    `Could not reach the test database at ${host}:${port}/${databaseName}.`,
  );
  console.error(
    "Start it with: docker compose -f compose.local.yml --profile test up -d postgres-test",
  );
  process.exit(1);
}

const npmCommand = process.platform === "win32" ? "npm.cmd" : "npm";
const result = spawnSync(
  npmCommand,
  ["-w", "odin-book-backend", "test"],
  {
    cwd: rootDir,
    env: {
      ...process.env,
      DATABASE_URL: databaseUrl,
      JWT_SECRET: process.env.JWT_SECRET || "local-integration-test-secret",
      NODE_ENV: "test",
      SKIP_REDIS: process.env.SKIP_REDIS || "true",
    },
    stdio: "inherit",
  },
);

process.exit(result.status ?? 1);
