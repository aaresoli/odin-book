/**
 * Postgres-backed background embedding queue (ADR-018).
 *
 * Uses `odin_semantic.embedding_job` with `FOR UPDATE SKIP LOCKED` and a visibility lease so
 * multiple API instances never double-embed the same post and Redis stays optional (ADR-004).
 * Failures retry with exponential backoff up to {@link MAX_EMBEDDING_ATTEMPTS}.
 */
import { Prisma } from "@prisma/client";
import { getEnv } from "../../../../config/env.js";
import prisma from "../../../../db/prisma.js";
import logger from "../../../../lib/logger.js";
import { embedTexts } from "./embedder.js";
import {
  hasSemanticSearchSchema,
  hashPostContent,
  isSemanticSchemaError,
  normalizeTextForEmbedding,
  resetSemanticSchemaCache,
  toPgVectorLiteral,
} from "./schema.js";

export const MAX_EMBEDDING_ATTEMPTS = 5;
const LEASE_SECONDS = 60;
const BASE_BACKOFF_SECONDS = 5;
const EMBED_BATCH_TIMEOUT_MS = 30_000;

export type QueueBatchResult = {
  claimed: number;
  embedded: number;
  skipped: number;
  deleted: number;
  failed: number;
};

const errMessage = (error: unknown): string => {
  const raw = error instanceof Error ? error.message : String(error);
  return raw.slice(0, 500);
};

/** Best-effort enqueue after a top-level post with content is created or edited. Never throws. */
export async function enqueuePostEmbedding(postId: string): Promise<boolean> {
  if (!getEnv().semanticSearchEnabled) return false;
  try {
    if (!(await hasSemanticSearchSchema())) return false;
    await prisma.$executeRaw(Prisma.sql`
      INSERT INTO odin_semantic.embedding_job ("postId", "attempts", "nextAttemptAt", "lastError", "createdAt", "updatedAt")
      VALUES (${postId}, 0, now(), NULL, now(), now())
      ON CONFLICT ("postId") DO UPDATE SET
        "attempts" = 0,
        "nextAttemptAt" = now(),
        "lastError" = NULL,
        "updatedAt" = now()
    `);
    return true;
  } catch (error) {
    if (isSemanticSchemaError(error)) resetSemanticSchemaCache();
    logger.warn({ err: error, postId }, "Failed to enqueue post embedding (ignored)");
    return false;
  }
}

/** Best-effort removal of a post's embedding and queued job on soft delete. Never throws. */
export async function removePostEmbedding(postId: string): Promise<boolean> {
  if (!getEnv().semanticSearchEnabled) return false;
  try {
    if (!(await hasSemanticSearchSchema())) return false;
    await prisma.$executeRaw(Prisma.sql`DELETE FROM odin_semantic.post_embedding WHERE "postId" = ${postId}`);
    await prisma.$executeRaw(Prisma.sql`DELETE FROM odin_semantic.embedding_job WHERE "postId" = ${postId}`);
    return true;
  } catch (error) {
    if (isSemanticSchemaError(error)) resetSemanticSchemaCache();
    logger.warn({ err: error, postId }, "Failed to remove post embedding (ignored)");
    return false;
  }
}

type ClaimedJob = { postId: string; attempts: number; claimedAt: string };
type PostRow = { id: string; content: string | null; parentId: string | null; deletedAt: Date | null };
type ExistingEmbedding = { postId: string; model: string; contentHash: string };

/**
 * Claims and processes one bounded batch of due embedding jobs.
 * Returns zeros immediately when disabled or when `odin_semantic` does not exist.
 */
export async function processEmbeddingJobsBatch(
  options: { batchSize?: number; timeoutMs?: number; ignoreFlag?: boolean } = {},
): Promise<QueueBatchResult> {
  const result: QueueBatchResult = { claimed: 0, embedded: 0, skipped: 0, deleted: 0, failed: 0 };
  const env = getEnv();
  if (!options.ignoreFlag && !env.semanticSearchEnabled) return result;
  if (!(await hasSemanticSearchSchema())) return result;

  const batchSize = options.batchSize ?? env.EMBEDDING_JOB_BATCH_SIZE;
  const timeoutMs = options.timeoutMs ?? EMBED_BATCH_TIMEOUT_MS;
  const model = env.EMBEDDING_MODEL;
  const dims = env.EMBEDDING_DIMENSIONS;

  let claimed: ClaimedJob[];
  try {
    claimed = await prisma.$queryRaw<ClaimedJob[]>(Prisma.sql`
      WITH due AS (
        SELECT "postId"
        FROM odin_semantic.embedding_job
        WHERE "attempts" < ${MAX_EMBEDDING_ATTEMPTS}
          AND "nextAttemptAt" <= now()
        ORDER BY "nextAttemptAt" ASC, "postId" ASC
        LIMIT ${batchSize}
        FOR UPDATE SKIP LOCKED
      )
      UPDATE odin_semantic.embedding_job j
      SET "nextAttemptAt" = now() + make_interval(secs => ${LEASE_SECONDS})
      FROM due
      WHERE j."postId" = due."postId"
      RETURNING j."postId", j."attempts", j."updatedAt"::text AS "claimedAt"
    `);
  } catch (error) {
    if (isSemanticSchemaError(error)) resetSemanticSchemaCache();
    logger.warn({ err: error }, "Failed to claim embedding jobs");
    return result;
  }

  result.claimed = claimed.length;
  if (claimed.length === 0) return result;

  const claimedById = new Map(claimed.map((job) => [job.postId, job]));
  const ids = claimed.map((job) => job.postId);

  const [posts, existing] = await Promise.all([
    prisma.$queryRaw<PostRow[]>(Prisma.sql`
      SELECT id, content, "parentId", "deletedAt"
      FROM public."Post"
      WHERE id = ANY(${ids}::text[])
    `),
    prisma.$queryRaw<ExistingEmbedding[]>(Prisma.sql`
      SELECT "postId", model, "contentHash"
      FROM odin_semantic.post_embedding
      WHERE "postId" = ANY(${ids}::text[])
    `),
  ]);

  const postById = new Map(posts.map((p) => [p.id, p]));
  const existingById = new Map(existing.map((e) => [e.postId, e]));

  const toEmbed: Array<{ postId: string; text: string; contentHash: string; claimedAt: string }> = [];
  const toDeleteJobs: Array<{ postId: string; claimedAt: string }> = [];
  const toDeleteEmbeddings: string[] = [];

  for (const job of claimed) {
    const post = postById.get(job.postId);
    const normalized = post?.content ? normalizeTextForEmbedding(post.content) : "";
    if (!post || post.deletedAt !== null || post.parentId !== null || normalized.length === 0) {
      toDeleteEmbeddings.push(job.postId);
      toDeleteJobs.push({ postId: job.postId, claimedAt: job.claimedAt });
      result.deleted += 1;
      continue;
    }

    const contentHash = hashPostContent(normalized);
    const current = existingById.get(job.postId);
    if (current && current.model === model && current.contentHash === contentHash) {
      toDeleteJobs.push({ postId: job.postId, claimedAt: job.claimedAt });
      result.skipped += 1;
      continue;
    }

    toEmbed.push({ postId: job.postId, text: normalized, contentHash, claimedAt: job.claimedAt });
  }

  if (toDeleteEmbeddings.length > 0) {
    await prisma.$executeRaw(Prisma.sql`
      DELETE FROM odin_semantic.post_embedding WHERE "postId" = ANY(${toDeleteEmbeddings}::text[])
    `);
  }

  for (const item of toDeleteJobs) {
    await prisma.$executeRaw(Prisma.sql`
      DELETE FROM odin_semantic.embedding_job
      WHERE "postId" = ${item.postId} AND "updatedAt" <= ${item.claimedAt}::timestamptz
    `);
  }

  if (toEmbed.length === 0) return result;

  let vectors: number[][];
  try {
    vectors = await embedTexts(
      toEmbed.map((item) => item.text),
      { timeoutMs },
    );
    if (vectors.length !== toEmbed.length) {
      throw new Error(`Embedder returned ${vectors.length} vectors for ${toEmbed.length} posts`);
    }
  } catch (error) {
    const message = errMessage(error);
    logger.warn({ err: error, count: toEmbed.length }, "Embedding batch failed; scheduling retries");
    for (const item of toEmbed) {
      const prev = claimedById.get(item.postId);
      const nextAttempts = (prev?.attempts ?? 0) + 1;
      const delaySec = BASE_BACKOFF_SECONDS * 2 ** (nextAttempts - 1);
      await prisma.$executeRaw(Prisma.sql`
        UPDATE odin_semantic.embedding_job
        SET "attempts" = "attempts" + 1,
            "lastError" = ${message},
            "nextAttemptAt" = now() + make_interval(secs => ${delaySec})
        WHERE "postId" = ${item.postId} AND "updatedAt" <= ${item.claimedAt}::timestamptz
      `);
      result.failed += 1;
    }
    return result;
  }

  for (let i = 0; i < toEmbed.length; i += 1) {
    const item = toEmbed[i];
    const vecLiteral = toPgVectorLiteral(vectors[i], dims);
    try {
      await prisma.$executeRaw(Prisma.sql`
        INSERT INTO odin_semantic.post_embedding ("postId", "embedding", "model", "contentHash", "embeddedAt")
        SELECT p.id, ${vecLiteral}::vector, ${model}, ${item.contentHash}, now()
        FROM public."Post" p
        WHERE p.id = ${item.postId}
          AND p."deletedAt" IS NULL
          AND p."parentId" IS NULL
        ON CONFLICT ("postId") DO UPDATE SET
          "embedding" = EXCLUDED."embedding",
          "model" = EXCLUDED."model",
          "contentHash" = EXCLUDED."contentHash",
          "embeddedAt" = now()
      `);
      await prisma.$executeRaw(Prisma.sql`
        DELETE FROM odin_semantic.embedding_job
        WHERE "postId" = ${item.postId} AND "updatedAt" <= ${item.claimedAt}::timestamptz
      `);
      result.embedded += 1;
    } catch (error) {
      const message = errMessage(error);
      const prev = claimedById.get(item.postId);
      const nextAttempts = (prev?.attempts ?? 0) + 1;
      const delaySec = BASE_BACKOFF_SECONDS * 2 ** (nextAttempts - 1);
      await prisma.$executeRaw(Prisma.sql`
        UPDATE odin_semantic.embedding_job
        SET "attempts" = "attempts" + 1,
            "lastError" = ${message},
            "nextAttemptAt" = now() + make_interval(secs => ${delaySec})
        WHERE "postId" = ${item.postId} AND "updatedAt" <= ${item.claimedAt}::timestamptz
      `);
      result.failed += 1;
    }
  }

  return result;
}
