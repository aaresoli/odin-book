import { defineConfig } from "vitest/config";

export default defineConfig({
  test: {
    globals: true,
    environment: "node",
    setupFiles: ["./tests/setup.ts"],
    testTimeout: 30_000,
    hookTimeout: 30_000,
    fileParallelism: false,
    pool: "forks",
    // Applied before any test module (and therefore src/config/env.ts) is evaluated.
    env: {
      NODE_ENV: "test",
      SKIP_REDIS: "true",
      RATE_LIMITS: "off",
      LOG_LEVEL: process.env.LOG_LEVEL ?? "silent",
      JWT_SECRET: process.env.JWT_SECRET || "test-secret-test-secret-test-secret-0123",
    },
  },
});
