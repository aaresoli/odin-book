import { z } from "zod";

/**
 * Environment configuration, validated with zod.
 *
 * - `loadEnv()` parses a source object and throws a readable error listing every problem.
 * - `getEnv()` parses `process.env` lazily once and caches the result; `server.ts` calls it at
 *   boot so a misconfigured deployment fails fast instead of 500-ing at runtime.
 * - Tests can mutate `process.env` and call `resetEnvCache()`.
 */

const LOG_LEVELS = ["fatal", "error", "warn", "info", "debug", "trace", "silent"] as const;

const optionalString = z.preprocess(
  (value) => (typeof value === "string" && value.trim() === "" ? undefined : value),
  z.string().optional(),
);

/** A connection count; unset or blank means `fallback`. */
const poolSize = (fallback: number) =>
  z.preprocess(
    (value) => (typeof value === "string" && value.trim() === "" ? undefined : value),
    z.coerce.number().int().min(1).default(fallback),
  );

const envBool = (fallback: "true" | "false") =>
  z.preprocess(
    (value) => (typeof value === "string" && value.trim() === "" ? undefined : value),
    z.enum(["true", "false"]).default(fallback),
  );

const envInt = (min: number, max: number, fallback: number) =>
  z.preprocess(
    (value) => (typeof value === "string" && value.trim() === "" ? undefined : value),
    z.coerce.number().int().min(min).max(max).default(fallback),
  );

const envNumber = (min: number, max: number, fallback: number) =>
  z.preprocess(
    (value) => (typeof value === "string" && value.trim() === "" ? undefined : value),
    z.coerce.number().min(min).max(max).default(fallback),
  );

const envSchema = z
  .object({
    NODE_ENV: z.enum(["development", "test", "production"]).default("development"),
    PORT: z.coerce.number().int().min(1).max(65535).default(3000),
    DATABASE_URL: optionalString,
    /** Connections of Prisma's pool (`src/db/prisma.ts`), unless DATABASE_URL sets `connection_limit`. */
    DB_WRITE_POOL_SIZE: poolSize(10),
    JWT_SECRET: optionalString,
    CLIENT_URL: optionalString,
    /** Connections of the `pg` pools in `src/db/sql.ts`, on top of Prisma's own pool. */
    DB_READ_POOL_SIZE: poolSize(20),
    DB_SEARCH_POOL_SIZE: poolSize(3),
    /** "0" turns off named prepared statements on those pools. */
    DB_PREPARE: z.preprocess((value) => (value === "" ? undefined : value), z.enum(["0", "1"]).default("1")),
    REDIS_URL: optionalString,
    SKIP_REDIS: z.enum(["true", "false"]).optional(),
    /** Express `trust proxy` setting: "loopback" (default), a hop count, "true"/"false", or a list. */
    TRUST_PROXY: z.string().default("loopback"),
    /** "off" disables every rate limiter, but only outside production. */
    RATE_LIMITS: z.enum(["on", "off"]).default("on"),
    LOG_LEVEL: z.enum(LOG_LEVELS).optional(),
    SENTRY_DSN: optionalString,
    SENTRY_TRACES_SAMPLE_RATE: z.coerce.number().min(0).max(1).optional(),
    CLOUDINARY_CLOUD_NAME: optionalString,
    CLOUDINARY_API_KEY: optionalString,
    CLOUDINARY_API_SECRET: optionalString,
    /** Hybrid semantic search (ADR-018): off by default. */
    SEMANTIC_SEARCH_ENABLED: envBool("false"),
    EMBEDDING_MODEL: z.preprocess(
      (value) => (typeof value === "string" && value.trim() === "" ? undefined : value),
      z.string().trim().min(1).default("Xenova/all-MiniLM-L6-v2"),
    ),
    EMBEDDING_DIMENSIONS: envInt(1, 4096, 384),
    EMBEDDING_CACHE_DIR: optionalString,
    EMBEDDING_ALLOW_REMOTE_DOWNLOAD: envBool("true"),
    EMBEDDING_QUERY_TIMEOUT_MS: envInt(10, 2000, 250),
    EMBEDDING_JOB_INTERVAL_MS: envInt(500, 60_000, 2000),
    EMBEDDING_JOB_BATCH_SIZE: envInt(1, 128, 16),
    SEMANTIC_SEARCH_MIN_SIMILARITY: envNumber(0, 1, 0.15),
    SEMANTIC_SEARCH_RRF_K: envInt(1, 1000, 60),
    SEMANTIC_SEARCH_WEIGHT: envNumber(0, 10, 1.0),
    SEMANTIC_SEARCH_VECTOR_CANDIDATES: envInt(10, 600, 150),
  })
  .superRefine((env, ctx) => {
    if (!env.DATABASE_URL) {
      ctx.addIssue({ code: "custom", path: ["DATABASE_URL"], message: "is required" });
    }
    if (!env.JWT_SECRET) {
      ctx.addIssue({ code: "custom", path: ["JWT_SECRET"], message: "is required" });
    }
    if (env.NODE_ENV === "production") {
      if (env.JWT_SECRET && (env.JWT_SECRET.length < 32 || /change-me/i.test(env.JWT_SECRET))) {
        ctx.addIssue({
          code: "custom",
          path: ["JWT_SECRET"],
          message: "must be at least 32 characters and not a placeholder in production",
        });
      }
      if (!env.CLIENT_URL) {
        ctx.addIssue({ code: "custom", path: ["CLIENT_URL"], message: "is required in production" });
      }
    }
  });

type ParsedEnv = z.infer<typeof envSchema>;

export type Env = Omit<ParsedEnv, "DATABASE_URL" | "JWT_SECRET" | "CLIENT_URL" | "TRUST_PROXY"> & {
  DATABASE_URL: string;
  JWT_SECRET: string;
  CLIENT_URL: string;
  /** Parsed value suitable for `app.set("trust proxy", …)`. */
  TRUST_PROXY: boolean | number | string;
  /** Allowed CORS origins (from the comma-separated CLIENT_URL). */
  clientOrigins: string[];
  /** Redis is used only when REDIS_URL is set and SKIP_REDIS is not "true". */
  redisUrl: string | null;
  /** Effective rate-limit switch (RATE_LIMITS=off is ignored in production). */
  rateLimitsEnabled: boolean;
  /** Effective hybrid semantic search switch (ADR-018). */
  semanticSearchEnabled: boolean;
  /** Whether the embedding worker may download model files from Hugging Face. */
  embeddingAllowRemoteDownload: boolean;
  isProduction: boolean;
  isDevelopment: boolean;
  isTest: boolean;
};

export class EnvValidationError extends Error {
  constructor(public readonly problems: string[]) {
    super(`Invalid environment configuration:\n${problems.map((p) => `  - ${p}`).join("\n")}`);
    this.name = "EnvValidationError";
  }
}

const parseTrustProxy = (value: string): boolean | number | string => {
  const trimmed = value.trim();
  if (trimmed === "true") return true;
  if (trimmed === "false") return false;
  if (/^\d+$/.test(trimmed)) return Number(trimmed);
  return trimmed;
};

export const loadEnv = (source: NodeJS.ProcessEnv = process.env): Env => {
  const result = envSchema.safeParse(source);
  if (!result.success) {
    throw new EnvValidationError(
      result.error.issues.map((issue) => `${issue.path.join(".") || "(root)"}: ${issue.message}`),
    );
  }

  const parsed = result.data;
  const isProduction = parsed.NODE_ENV === "production";
  const clientUrl = parsed.CLIENT_URL ?? "http://localhost:5173";

  return {
    ...parsed,
    DATABASE_URL: parsed.DATABASE_URL as string,
    JWT_SECRET: parsed.JWT_SECRET as string,
    CLIENT_URL: clientUrl,
    TRUST_PROXY: parseTrustProxy(parsed.TRUST_PROXY),
    clientOrigins: clientUrl
      .split(",")
      .map((origin) => origin.trim().replace(/\/+$/, ""))
      .filter(Boolean),
    redisUrl: parsed.REDIS_URL && parsed.SKIP_REDIS !== "true" ? parsed.REDIS_URL : null,
    rateLimitsEnabled: isProduction || parsed.RATE_LIMITS !== "off",
    semanticSearchEnabled: parsed.SEMANTIC_SEARCH_ENABLED === "true",
    embeddingAllowRemoteDownload: parsed.EMBEDDING_ALLOW_REMOTE_DOWNLOAD === "true",
    isProduction,
    isDevelopment: parsed.NODE_ENV === "development",
    isTest: parsed.NODE_ENV === "test",
  };
};

let cached: Env | undefined;

export const getEnv = (): Env => {
  cached ??= loadEnv();
  return cached;
};

/** Test helper: forget the cached env so the next `getEnv()` re-reads `process.env`. */
export const resetEnvCache = (): void => {
  cached = undefined;
};
