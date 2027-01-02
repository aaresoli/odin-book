import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { resetEnvCache } from "../../src/config/env.js";
import {
  clearQueryEmbeddingCache,
  getSemanticSearchStats,
  resetSemanticSearchStats,
  setTestEmbedder,
} from "../../src/modules/posts/services/semantic/embedder.js";
import {
  MAX_EMBEDDING_ATTEMPTS,
  processEmbeddingJobsBatch,
} from "../../src/modules/posts/services/semantic/embeddingQueue.js";
import {
  ensureSemanticSearchSchema,
  hasSemanticSearchSchema,
  hashPostContent,
  normalizeTextForEmbedding,
  resetSemanticSchemaCache,
  toPgVectorLiteral,
} from "../../src/modules/posts/services/semantic/schema.js";
import { computeRrfScore } from "../../src/modules/posts/services/search.service.js";
import { api, authHeader, block, createTestUser, mute, post, prisma } from "./support.js";

const DIMS = 384;

/** Deterministic unit vector with 1.0 in the chosen axis slot(s). */
const unitVec = (weights: Record<number, number>): number[] => {
  const vec = new Array<number>(DIMS).fill(0);
  let normSq = 0;
  for (const [axis, value] of Object.entries(weights)) {
    const idx = Number(axis);
    vec[idx] = value;
    normSq += value * value;
  }
  const norm = Math.sqrt(normSq) || 1;
  return vec.map((v) => v / norm);
};

/** Toy semantic encoder keyed by marker words so tests run deterministically offline. */
const toyVectorFor = (text: string): number[] => {
  const lower = text.toLowerCase();
  const weights: Record<number, number> = {};
  if (/(database|postgres|latency|slow query|sql)/.test(lower)) weights[0] = 1;
  if (/(coffee|espresso|roast|barista)/.test(lower)) weights[1] = 1;
  if (/(hiking|mountain|trail|alpine)/.test(lower)) weights[2] = 1;
  if (/(sleep|insomnia|bedtime|rest)/.test(lower)) weights[3] = 1;
  if (/(unrelated|noise|filler)/.test(lower)) weights[10] = 1;
  if (Object.keys(weights).length === 0) weights[99] = 1;
  return unitVec(weights);
};

const savedEnv: Record<string, string | undefined> = {};
const ENV_KEYS = [
  "SEMANTIC_SEARCH_ENABLED",
  "EMBEDDING_QUERY_TIMEOUT_MS",
  "SEMANTIC_SEARCH_MIN_SIMILARITY",
  "SEMANTIC_SEARCH_RRF_K",
  "SEMANTIC_SEARCH_WEIGHT",
  "EMBEDDING_MODEL",
];

const setEnv = (overrides: Record<string, string | undefined>) => {
  for (const [key, value] of Object.entries(overrides)) {
    if (value === undefined) delete process.env[key];
    else process.env[key] = value;
  }
  resetEnvCache();
  clearQueryEmbeddingCache();
  resetSemanticSchemaCache();
  resetSemanticSearchStats();
};

const insertEmbedding = async (postId: string, vec: number[], model = "Xenova/all-MiniLM-L6-v2", content = "x") => {
  const literal = toPgVectorLiteral(vec, DIMS);
  const hash = hashPostContent(content);
  await prisma.$executeRawUnsafe(
    `INSERT INTO odin_semantic.post_embedding ("postId", "embedding", "model", "contentHash", "embeddedAt")
     VALUES ($1, $2::vector, $3, $4, now())
     ON CONFLICT ("postId") DO UPDATE SET "embedding" = EXCLUDED."embedding", "model" = EXCLUDED."model", "contentHash" = EXCLUDED."contentHash", "embeddedAt" = now()`,
    postId,
    literal,
    model,
    hash,
  );
};

let pgvectorAvailable = false;

beforeEach(async () => {
  for (const key of ENV_KEYS) savedEnv[key] = process.env[key];
  setTestEmbedder((texts) => Promise.resolve(texts.map(toyVectorFor)));
  pgvectorAvailable = (await ensureSemanticSearchSchema(prisma)).available;
});

afterEach(() => {
  setTestEmbedder(null);
  for (const key of ENV_KEYS) {
    if (savedEnv[key] === undefined) delete process.env[key];
    else process.env[key] = savedEnv[key];
  }
  resetEnvCache();
  clearQueryEmbeddingCache();
  resetSemanticSchemaCache();
  resetSemanticSearchStats();
});

describe("semantic search helpers (unit)", () => {
  it("computes reciprocal rank fusion scores accurately", () => {
    const both = computeRrfScore(1, 1, 60, 1.0);
    const lexOnly = computeRrfScore(1, null, 60, 1.0);
    const semOnly = computeRrfScore(null, 1, 60, 1.0);
    const weighted = computeRrfScore(null, 1, 60, 0.5);

    expect(both).toBeCloseTo(2 / 61, 10);
    expect(lexOnly).toBeCloseTo(1 / 61, 10);
    expect(semOnly).toBeCloseTo(1 / 61, 10);
    expect(weighted).toBeCloseTo(0.5 / 61, 10);
    expect(both).toBeGreaterThan(lexOnly);
    expect(computeRrfScore(1, null, 60, 1.0)).toBeGreaterThan(computeRrfScore(5, null, 60, 1.0));
  });

  it("normalizes and hashes content identically across whitespace differences", () => {
    expect(normalizeTextForEmbedding("  hello   world\n\t! ")).toBe("hello world !");
    expect(hashPostContent("hello   world")).toBe(hashPostContent("  hello\nworld  "));
    expect(hashPostContent("hello world")).not.toBe(hashPostContent("hello world!"));
  });

  it("serializes and validates pgvector literals", () => {
    expect(toPgVectorLiteral([1, 0, -0.5], 3)).toBe("[1.000000,0.000000,-0.5000000]");
    expect(() => toPgVectorLiteral([1, 0], 3)).toThrow(/Expected embedding of length 3/);
    expect(() => toPgVectorLiteral([1, Number.NaN, 0], 3)).toThrow(/non-finite/);
    expect(() => toPgVectorLiteral([1, Number.POSITIVE_INFINITY, 0], 3)).toThrow(/non-finite/);
  });
});

describe("semantic search flag off & no-pgvector fallback", () => {
  it("behaves as lexical-only and does not call embedder when flag is off", async () => {
    setEnv({ SEMANTIC_SEARCH_ENABLED: "false" });
    let embedCalls = 0;
    setTestEmbedder((texts) => {
      embedCalls += 1;
      return Promise.resolve(texts.map(toyVectorFor));
    });

    const user = await createTestUser();
    const lexMatch = await post(user, { content: "slow query tuning tips" });
    const semanticOnly = await post(user, { content: "postgres latency optimization" });
    if (pgvectorAvailable) {
      await insertEmbedding(semanticOnly.id, toyVectorFor("postgres latency optimization"));
    }

    const res = await api().get("/api/post/search").query({ query: "slow query" }).set(authHeader(user.token));
    expect(res.status).toBe(200);
    expect(res.body.posts.map((p: { id: string }) => p.id)).toEqual([lexMatch.id]);
    expect(embedCalls).toBe(0);

    if (pgvectorAvailable) {
      const jobs = await prisma.$queryRawUnsafe<Array<{ postId: string }>>(
        `SELECT "postId" FROM odin_semantic.embedding_job`,
      );
      expect(jobs).toHaveLength(0);
    }
  });

  it("falls back cleanly to lexical search when semantic schema is unavailable", async () => {
    if (!pgvectorAvailable) {
      setEnv({ SEMANTIC_SEARCH_ENABLED: "true" });
      expect(await hasSemanticSearchSchema({ fresh: true })).toBe(false);
      const user = await createTestUser();
      const match = await post(user, { content: "postgres latency guide" });
      const res = await api().get("/api/post/search").query({ query: "postgres" }).set(authHeader(user.token));
      expect(res.status).toBe(200);
      expect(res.body.posts.map((p: { id: string }) => p.id)).toEqual([match.id]);
      expect(getSemanticSearchStats().lastFallbackReason).toBe("schema_unavailable");
      return;
    }

    // Even on a pgvector DB, verifying ensureSemanticSearchSchema is idempotent.
    expect(await ensureSemanticSearchSchema(prisma)).toEqual({ available: true });
  });
});

describe("hybrid semantic search (pgvector + RRF)", () => {
  it("fuses lexical and semantic results, respects visibility/soft-delete/reply rules, and paginates", async () => {
    if (!pgvectorAvailable) return;
    setEnv({ SEMANTIC_SEARCH_ENABLED: "true", SEMANTIC_SEARCH_MIN_SIMILARITY: "0.5" });

    const [me, alice, blocked, muted] = await Promise.all([
      createTestUser(),
      createTestUser(),
      createTestUser(),
      createTestUser(),
    ]);
    await block(me.id, blocked.id);
    await mute(me.id, muted.id);

    const bothMatch = await post(alice, { content: "slow query tuning on postgres latency" });
    const semOnly = await post(alice, { content: "database optimization with lateral joins" });
    const lexOnly = await post(alice, { content: "slow query in an unrelated spreadsheet" });
    const noise = await post(alice, { content: "totally unrelated filler post" });
    const blockedPost = await post(blocked, { content: "postgres latency secret" });
    const mutedPost = await post(muted, { content: "postgres latency muted" });
    const deletedPost = await post(alice, { content: "postgres latency deleted" });
    const replyPost = await post(alice, { content: "postgres latency reply", parentId: noise.id });

    await insertEmbedding(bothMatch.id, unitVec({ 0: 1 }));
    await insertEmbedding(semOnly.id, unitVec({ 0: 0.95, 10: 0.1 }));
    await insertEmbedding(lexOnly.id, unitVec({ 10: 1 })); // orthogonal: lexical only
    await insertEmbedding(noise.id, unitVec({ 10: 1 }));
    await insertEmbedding(blockedPost.id, unitVec({ 0: 1 }));
    await insertEmbedding(mutedPost.id, unitVec({ 0: 1 }));
    await insertEmbedding(deletedPost.id, unitVec({ 0: 1 }));
    await insertEmbedding(replyPost.id, unitVec({ 0: 1 }));
    // Stale model embedding must be ignored by search.
    const staleModel = await post(alice, { content: "stale vector item" });
    await insertEmbedding(staleModel.id, unitVec({ 0: 1 }), "old-model-v0");

    await api().delete(`/api/post/${deletedPost.id}`).set(authHeader(alice.token)).expect(204);

    // Page size 1 verifies offset pagination across fused results.
    const seen: string[] = [];
    let cursor: string | null = null;
    for (let i = 0; i < 10; i += 1) {
      const res: { status: number; body: { posts: Array<{ id: string }>; nextCursor: string | null } } = await api()
        .get("/api/post/search")
        .query({ query: "slow query", limit: 1, ...(cursor ? { cursor } : {}) })
        .set(authHeader(me.token));
      expect(res.status).toBe(200);
      seen.push(...res.body.posts.map((p) => p.id));
      cursor = res.body.nextCursor;
      if (!cursor) break;
    }

    // `bothMatch` hits both branches so RRF places it first.
    expect(seen[0]).toBe(bothMatch.id);
    expect(seen).toContain(semOnly.id);
    expect(seen).toContain(lexOnly.id);
    expect(seen).not.toContain(noise.id);
    expect(seen).not.toContain(blockedPost.id);
    expect(seen).not.toContain(mutedPost.id);
    expect(seen).not.toContain(deletedPost.id);
    expect(seen).not.toContain(replyPost.id);
    expect(seen).not.toContain(staleModel.id);
    expect(new Set(seen).size).toBe(seen.length);
  });

  it("falls back to lexical search on embedder error or timeout", async () => {
    if (!pgvectorAvailable) return;
    setEnv({ SEMANTIC_SEARCH_ENABLED: "true", EMBEDDING_QUERY_TIMEOUT_MS: "50" });

    const user = await createTestUser();
    const lexMatch = await post(user, { content: "espresso extraction guide" });
    const semOnly = await post(user, { content: "morning barista pour over" });
    await insertEmbedding(semOnly.id, unitVec({ 1: 1 }));

    // Error fallback
    setTestEmbedder(() => Promise.reject(new Error("worker crashed")));
    const errRes = await api().get("/api/post/search").query({ query: "espresso" }).set(authHeader(user.token));
    expect(errRes.status).toBe(200);
    expect(errRes.body.posts.map((p: { id: string }) => p.id)).toEqual([lexMatch.id]);
    expect(getSemanticSearchStats().lastFallbackReason).toBe("embed_error");

    // Timeout fallback
    clearQueryEmbeddingCache();
    setTestEmbedder(
      async (texts) =>
        new Promise((resolve) => {
          const t = setTimeout(() => resolve(texts.map(toyVectorFor)), 250);
          t.unref();
        }),
    );
    const timeoutRes = await api().get("/api/post/search").query({ query: "espresso" }).set(authHeader(user.token));
    expect(timeoutRes.status).toBe(200);
    expect(timeoutRes.body.posts.map((p: { id: string }) => p.id)).toEqual([lexMatch.id]);
    expect(getSemanticSearchStats().lastFallbackReason).toBe("embed_timeout");
  });

  it("enqueues on create/edit, skips unchanged edits, removes on delete, and retries failures with backoff", async () => {
    if (!pgvectorAvailable) return;
    setEnv({ SEMANTIC_SEARCH_ENABLED: "true" });

    const user = await createTestUser();
    const created = await post(user, { content: "postgres latency check" });
    // Reply should not be enqueued.
    await post(user, { content: "reply with postgres latency", parentId: created.id });

    // Wait briefly for fire-and-forget enqueue.
    await new Promise((r) => setTimeout(r, 50));

    const firstBatch = await processEmbeddingJobsBatch({ ignoreFlag: true });
    expect(firstBatch).toMatchObject({ claimed: 1, embedded: 1, skipped: 0, deleted: 0, failed: 0 });

    const [stored] = await prisma.$queryRawUnsafe<Array<{ postId: string; contentHash: string }>>(
      `SELECT "postId", "contentHash" FROM odin_semantic.post_embedding WHERE "postId" = $1`,
      created.id,
    );
    expect(stored?.contentHash).toBe(hashPostContent("postgres latency check"));

    // Manually re-queue with identical content -> skipped without re-embedding.
    await prisma.$executeRawUnsafe(
      `INSERT INTO odin_semantic.embedding_job ("postId", "attempts", "nextAttemptAt") VALUES ($1, 0, now())`,
      created.id,
    );
    const skippedBatch = await processEmbeddingJobsBatch({ ignoreFlag: true });
    expect(skippedBatch).toMatchObject({ claimed: 1, embedded: 0, skipped: 1, failed: 0 });

    // Edit post -> re-enqueued & updated hash.
    await api()
      .patch(`/api/post/${created.id}`)
      .set(authHeader(user.token))
      .send({ content: "alpine trail hiking guide" })
      .expect(200);
    await new Promise((r) => setTimeout(r, 50));

    // Simulate failure -> attempts increments with backoff and lastError stored.
    setTestEmbedder(() => Promise.reject(new Error("onnx boom")));
    const failedBatch = await processEmbeddingJobsBatch({ ignoreFlag: true });
    expect(failedBatch).toMatchObject({ claimed: 1, embedded: 0, failed: 1 });
    const [failedJob] = await prisma.$queryRawUnsafe<Array<{ attempts: number; lastError: string | null }>>(
      `SELECT attempts, "lastError" FROM odin_semantic.embedding_job WHERE "postId" = $1`,
      created.id,
    );
    expect(failedJob?.attempts).toBe(1);
    expect(failedJob?.lastError).toContain("onnx boom");

    // Exhausted jobs (attempts >= MAX_EMBEDDING_ATTEMPTS) are not claimed again.
    await prisma.$executeRawUnsafe(
      `UPDATE odin_semantic.embedding_job SET attempts = $2, "nextAttemptAt" = now() WHERE "postId" = $1`,
      created.id,
      MAX_EMBEDDING_ATTEMPTS,
    );
    const exhaustedBatch = await processEmbeddingJobsBatch({ ignoreFlag: true });
    expect(exhaustedBatch.claimed).toBe(0);

    // Now make it due and recover with working embedder.
    setTestEmbedder((texts) => Promise.resolve(texts.map(toyVectorFor)));
    await prisma.$executeRawUnsafe(
      `UPDATE odin_semantic.embedding_job SET attempts = 0, "nextAttemptAt" = now() WHERE "postId" = $1`,
      created.id,
    );
    const recoveredBatch = await processEmbeddingJobsBatch({ ignoreFlag: true });
    expect(recoveredBatch).toMatchObject({ claimed: 1, embedded: 1, failed: 0 });

    const [updated] = await prisma.$queryRawUnsafe<Array<{ contentHash: string }>>(
      `SELECT "contentHash" FROM odin_semantic.post_embedding WHERE "postId" = $1`,
      created.id,
    );
    expect(updated?.contentHash).toBe(hashPostContent("alpine trail hiking guide"));

    // Soft delete removes embedding & queued job.
    await api().delete(`/api/post/${created.id}`).set(authHeader(user.token)).expect(204);
    await new Promise((r) => setTimeout(r, 50));
    const remaining = await prisma.$queryRawUnsafe<Array<{ postId: string }>>(
      `SELECT "postId" FROM odin_semantic.post_embedding WHERE "postId" = $1`,
      created.id,
    );
    expect(remaining).toHaveLength(0);
  });
});
