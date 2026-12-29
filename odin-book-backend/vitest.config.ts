import { availableParallelism } from "node:os";
import { defineConfig } from "vitest/config";

/** Each worker has its own database. Four is enough: beyond that a 16 GB laptop loses more than it gains. */
const workers = Number(process.env.TEST_WORKERS) || Math.min(4, availableParallelism());

export default defineConfig({
  test: {
    globals: true,
    environment: "node",
    globalSetup: ["./tests/globalSetup.ts"],
    setupFiles: ["./tests/workerDatabase.ts", "./tests/setup.ts"],
    testTimeout: 30_000,
    hookTimeout: 30_000,
    maxWorkers: workers,
    pool: "forks",
    // Only with --coverage (CI).
    coverage: { provider: "v8", include: ["src/**/*.ts"], reporter: ["text-summary", "json-summary"] },
    // Applied before any test module (and therefore src/config/env.ts) is evaluated.
    env: {
      NODE_ENV: "test",
      TEST_WORKERS: String(workers),
      SKIP_REDIS: "true",
      RATE_LIMITS: "off",
      LOG_LEVEL: process.env.LOG_LEVEL ?? "silent",
      JWT_SECRET: process.env.JWT_SECRET || "test-secret-test-secret-test-secret-0123",
    },
  },
});
