import "dotenv/config";
import { Prisma } from "@prisma/client";
import { resetEnvCache } from "../src/config/env.js";
import prisma from "../src/db/prisma.js";
import { closeSqlPools } from "../src/db/sql.js";
import { embedTexts, shutdownEmbedder } from "../src/modules/posts/services/semantic/embedder.js";
import {
  ensureSemanticSearchSchema,
  hashPostContent,
  normalizeTextForEmbedding,
  toPgVectorLiteral,
} from "../src/modules/posts/services/semantic/schema.js";

/**
 * Bounded, resumable embedding backfill CLI (ADR-018).
 *
 * Usage:
 *   npm run embeddings:backfill -- [--batch-size 32] [--limit 5000] [--cursor <postId>] [--model <id>] [--force]
 */

const describeTarget = (): string => {
  try {
    const url = new URL(process.env.DATABASE_URL ?? "");
    return `${url.hostname}:${url.port || "5432"}${url.pathname}`;
  } catch {
    return "(DATABASE_URL not set or invalid)";
  }
};

const getArg = (flag: string): string | undefined => {
  const idx = process.argv.indexOf(flag);
  if (idx === -1) return undefined;
  return process.argv[idx + 1];
};

const hasFlag = (flag: string): boolean => process.argv.includes(flag);

const parsePositiveInt = (raw: string | undefined, fallback: number, max: number): number => {
  if (!raw) return fallback;
  const parsed = Number(raw);
  if (!Number.isInteger(parsed) || parsed < 1) {
    throw new Error(`Expected positive integer, got "${raw}"`);
  }
  return Math.min(parsed, max);
};

type CandidateRow = { id: string; content: string };

const main = async () => {
  const batchSize = parsePositiveInt(getArg("--batch-size"), 32, 128);
  const limit = getArg("--limit") ? parsePositiveInt(getArg("--limit"), 1000, 1_000_000) : 10_000;
  const model = getArg("--model") ?? process.env.EMBEDDING_MODEL ?? "Xenova/all-MiniLM-L6-v2";
  const dims = parsePositiveInt(process.env.EMBEDDING_DIMENSIONS, 384, 4096);
  const force = hasFlag("--force");
  let cursor = getArg("--cursor") ?? "";
  let stopRequested = false;

  const onSignal = (signal: string) => {
    console.log(`\nReceived ${signal}; finishing current batch and exiting cleanly...`);
    stopRequested = true;
  };
  process.on("SIGINT", () => onSignal("SIGINT"));
  process.on("SIGTERM", () => onSignal("SIGTERM"));

  console.log(`Backfill target: ${describeTarget()}`);
  console.log(
    `Options: model=${model} batchSize=${batchSize} limit=${limit} force=${force} cursor=${cursor || "(start)"}`,
  );

  // Ensure embedder uses requested model regardless of flag default.
  process.env.EMBEDDING_MODEL = model;
  resetEnvCache();

  const schema = await ensureSemanticSearchSchema(prisma);
  if (!schema.available) {
    console.error(`Cannot backfill embeddings: ${schema.reason}`);
    process.exitCode = 1;
    return;
  }

  const startedAt = performance.now();
  let scanned = 0;
  let embedded = 0;
  let skipped = 0;

  while (embedded + skipped < limit && !stopRequested) {
    const remaining = limit - (embedded + skipped);
    const take = Math.min(batchSize, remaining);

    const rows = await prisma.$queryRaw<CandidateRow[]>(Prisma.sql`
      SELECT p.id, p.content
      FROM public."Post" p
      LEFT JOIN odin_semantic.post_embedding e
        ON e."postId" = p.id
      WHERE p."deletedAt" IS NULL
        AND p."parentId" IS NULL
        AND p.content IS NOT NULL
        AND length(btrim(p.content)) > 0
        ${cursor ? Prisma.sql`AND p.id > ${cursor}` : Prisma.empty}
        ${force ? Prisma.empty : Prisma.sql`AND (e."postId" IS NULL OR e.model <> ${model})`}
      ORDER BY p.id ASC
      LIMIT ${take}
    `);

    if (rows.length === 0) break;
    scanned += rows.length;

    const existingHashes = force
      ? new Map<string, { model: string; contentHash: string }>()
      : new Map(
          (
            await prisma.$queryRaw<Array<{ postId: string; model: string; contentHash: string }>>(Prisma.sql`
              SELECT "postId", model, "contentHash"
              FROM odin_semantic.post_embedding
              WHERE "postId" = ANY(${rows.map((r) => r.id)}::text[])
            `)
          ).map((r) => [r.postId, r]),
        );

    const toEmbed: Array<{ id: string; text: string; contentHash: string }> = [];
    for (const row of rows) {
      const normalized = normalizeTextForEmbedding(row.content);
      if (!normalized) {
        skipped += 1;
        continue;
      }
      const contentHash = hashPostContent(normalized);
      const existing = existingHashes.get(row.id);
      if (!force && existing && existing.model === model && existing.contentHash === contentHash) {
        skipped += 1;
        continue;
      }
      toEmbed.push({ id: row.id, text: normalized, contentHash });
    }

    if (toEmbed.length > 0) {
      const vectors = await embedTexts(
        toEmbed.map((item) => item.text),
        { timeoutMs: 60_000 },
      );
      if (vectors.length !== toEmbed.length) {
        throw new Error(`Expected ${toEmbed.length} vectors, got ${vectors.length}`);
      }

      const values = toEmbed.map(
        (item, idx) =>
          Prisma.sql`(${item.id}, ${toPgVectorLiteral(vectors[idx], dims)}::vector, ${model}, ${item.contentHash}, now())`,
      );
      await prisma.$executeRaw(Prisma.sql`
        INSERT INTO odin_semantic.post_embedding ("postId", "embedding", "model", "contentHash", "embeddedAt")
        VALUES ${Prisma.join(values)}
        ON CONFLICT ("postId") DO UPDATE SET
          "embedding" = EXCLUDED."embedding",
          "model" = EXCLUDED."model",
          "contentHash" = EXCLUDED."contentHash",
          "embeddedAt" = now()
      `);
      embedded += toEmbed.length;
    }

    cursor = rows[rows.length - 1].id;
    const elapsedSec = ((performance.now() - startedAt) / 1000).toFixed(1);
    console.log(
      `Progress: scanned=${scanned} embedded=${embedded} skipped=${skipped} elapsed=${elapsedSec}s lastCursor=${cursor}`,
    );
  }

  const totalMs = Math.round(performance.now() - startedAt);
  const rssMb = Math.round(process.memoryUsage().rss / 1e6);
  console.log(
    JSON.stringify({
      done: !stopRequested,
      model,
      scanned,
      embedded,
      skipped,
      elapsedMs: totalMs,
      rssMb,
      nextCursor: cursor || null,
    }),
  );
};

main()
  .catch((error: unknown) => {
    console.error("Backfill failed:", error);
    process.exitCode = 1;
  })
  .finally(async () => {
    await Promise.allSettled([shutdownEmbedder(), prisma.$disconnect(), closeSqlPools()]);
  });
