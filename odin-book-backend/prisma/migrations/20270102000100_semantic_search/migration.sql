-- Optional semantic search schema (ADR-018).
-- Safe on Postgres images without pgvector (e.g. plain postgres:16-alpine in local dev and CI):
-- creates nothing unless the `vector` extension is installed or available.
-- Uses a separate `odin_semantic` schema so Prisma's `migrate diff` against `public` stays empty
-- on both plain Postgres and pgvector Postgres.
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
