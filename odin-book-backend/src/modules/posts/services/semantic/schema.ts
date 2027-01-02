/**
 * Shared DDL and helpers for the optional `odin_semantic` schema (ADR-018).
 * Kept in sync with migration `20270102000100_semantic_search` so databases that gain pgvector
 * after migrations already ran can run `npm run embeddings:setup` idempotently.
 */
import { createHash } from "node:crypto";
import { Prisma } from "@prisma/client";
import prisma from "../../../../db/prisma.js";
import { sql } from "../../../../db/sql.js";
import type { Db } from "../../../../lib/relationships.js";

export const SEMANTIC_SCHEMA_SQL = `
DO $$
DECLARE
  ext_schema text;
  vec_type text;
BEGIN
  SELECT n.nspname INTO ext_schema
  FROM pg_extension e
  JOIN pg_namespace n ON n.oid = e.extnamespace
  WHERE e.extname = 'vector';

  IF ext_schema IS NULL AND EXISTS (SELECT 1 FROM pg_available_extensions WHERE name = 'vector') THEN
    BEGIN
      CREATE EXTENSION IF NOT EXISTS vector WITH SCHEMA public;
      ext_schema := 'public';
    EXCEPTION WHEN insufficient_privilege THEN
      RAISE NOTICE 'pgvector is available but this role lacks permission to CREATE EXTENSION vector; skipping odin_semantic schema.';
    END;
  END IF;

  IF ext_schema IS NULL THEN
    RAISE NOTICE 'pgvector extension not available; skipping odin_semantic schema.';
    RETURN;
  END IF;

  vec_type := format('%I.vector(384)', ext_schema);

  CREATE SCHEMA IF NOT EXISTS odin_semantic;

  EXECUTE format(
    $ddl$
    CREATE TABLE IF NOT EXISTS odin_semantic.post_embedding (
      "postId" text PRIMARY KEY REFERENCES public."Post"(id) ON DELETE CASCADE,
      "embedding" %s NOT NULL,
      "model" text NOT NULL,
      "contentHash" text NOT NULL,
      "embeddedAt" timestamptz NOT NULL DEFAULT now()
    )
    $ddl$,
    vec_type
  );

  EXECUTE format(
    $ddl$
    CREATE INDEX IF NOT EXISTS "post_embedding_hnsw_idx"
      ON odin_semantic.post_embedding
      USING hnsw ("embedding" %I.vector_cosine_ops)
      WITH (m = 16, ef_construction = 64)
    $ddl$,
    ext_schema
  );

  CREATE TABLE IF NOT EXISTS odin_semantic.embedding_job (
    "postId" text PRIMARY KEY REFERENCES public."Post"(id) ON DELETE CASCADE,
    "attempts" integer NOT NULL DEFAULT 0,
    "nextAttemptAt" timestamptz NOT NULL DEFAULT now(),
    "lastError" text,
    "createdAt" timestamptz NOT NULL DEFAULT now(),
    "updatedAt" timestamptz NOT NULL DEFAULT now()
  );

  CREATE INDEX IF NOT EXISTS "embedding_job_due_idx"
    ON odin_semantic.embedding_job ("nextAttemptAt")
    WHERE "attempts" < 5;
END
$$;
`;

/** Normalizes post or query text before hashing/embedding so trivial whitespace edits are no-ops. */
export const normalizeTextForEmbedding = (text: string): string => text.trim().replace(/\s+/g, " ");

/** SHA-256 hex digest of normalized post content. */
export const hashPostContent = (content: string): string =>
  createHash("sha256").update(normalizeTextForEmbedding(content)).digest("hex");

/** Serializes a float vector as a pgvector text literal (`[v0,v1,...]`). */
export const toPgVectorLiteral = (vector: ArrayLike<number>, expectedDimensions?: number): string => {
  if (expectedDimensions !== undefined && vector.length !== expectedDimensions) {
    throw new Error(`Expected embedding of length ${expectedDimensions}, received ${vector.length}`);
  }
  const parts = Array.from<string>({ length: vector.length });
  for (let i = 0; i < vector.length; i += 1) {
    const value = vector[i];
    if (!Number.isFinite(value)) {
      throw new Error(`Embedding contains non-finite value at index ${i}`);
    }
    // 7 significant digits matches float32 precision while keeping SQL payloads compact.
    parts[i] = Number(value).toPrecision(7);
  }
  return `[${parts.join(",")}]`;
};

const SCHEMA_CHECK_TTL_MS = 60_000;
let cachedSchemaStatus: { available: boolean; expiresAt: number } | undefined;

export const resetSemanticSchemaCache = (): void => {
  cachedSchemaStatus = undefined;
};

/** Checks whether `vector` extension and both `odin_semantic` tables exist in the database. */
export async function hasSemanticSearchSchema(options: { db?: Db; fresh?: boolean } = {}): Promise<boolean> {
  const now = Date.now();
  if (!options.fresh && !options.db && cachedSchemaStatus && cachedSchemaStatus.expiresAt > now) {
    return cachedSchemaStatus.available;
  }

  let available: boolean;
  try {
    const rows = await sql<{ ok: boolean }>(
      Prisma.sql`
        SELECT (
          EXISTS (SELECT 1 FROM pg_extension WHERE extname = 'vector')
          AND to_regclass('odin_semantic.post_embedding') IS NOT NULL
          AND to_regclass('odin_semantic.embedding_job') IS NOT NULL
        ) AS ok`,
      { db: options.db, pool: options.db ? undefined : "read" },
    );
    available = Boolean(rows[0]?.ok);
  } catch {
    available = false;
  }

  if (!options.db) {
    cachedSchemaStatus = { available, expiresAt: now + SCHEMA_CHECK_TTL_MS };
  }
  return available;
}

/** Idempotently ensures the `odin_semantic` schema exists if pgvector is available. */
export async function ensureSemanticSearchSchema(db: Db = prisma): Promise<{ available: boolean; reason?: string }> {
  const hasExt = await db.$queryRaw<Array<{ installed: boolean; available: boolean }>>`
    SELECT
      EXISTS (SELECT 1 FROM pg_extension WHERE extname = 'vector') AS installed,
      EXISTS (SELECT 1 FROM pg_available_extensions WHERE name = 'vector') AS available
  `;
  const row = hasExt[0];
  if (!row?.installed && !row?.available) {
    resetSemanticSchemaCache();
    return { available: false, reason: "pgvector extension is not installed or available on this Postgres server" };
  }

  await db.$executeRawUnsafe(SEMANTIC_SCHEMA_SQL);
  const ok = await hasSemanticSearchSchema({ db, fresh: true });
  resetSemanticSchemaCache();
  if (!ok) {
    return {
      available: false,
      reason: "pgvector extension could not be enabled (check database privileges for CREATE EXTENSION vector)",
    };
  }
  return { available: true };
}

/** True for Postgres errors indicating pgvector or `odin_semantic` tables are absent. */
export const isSemanticSchemaError = (error: unknown): boolean => {
  const code = (error as { code?: string; meta?: { code?: string } } | null)?.code;
  const metaCode = (error as { meta?: { code?: string } } | null)?.meta?.code;
  return ["42P01", "42883", "42704", "3F000"].includes(code ?? metaCode ?? "");
};
