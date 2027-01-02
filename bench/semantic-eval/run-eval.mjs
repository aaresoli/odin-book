#!/usr/bin/env node
/**
 * Quality evaluation for lexical vs hybrid semantic post search (ADR-018).
 *
 * DISCLOSURE: Queries and relevance labels in queries.json were written by Gemini Helium
 * and have NOT been human-reviewed.
 *
 * Modes:
 *   node bench/semantic-eval/run-eval.mjs dev-sweep
 *     Evaluates parameter grid on the `dev` split ONLY (never touches `test`).
 *   node bench/semantic-eval/run-eval.mjs test-eval --min-sim 0.25 --weight 1.0 --rrf-k 60
 *     Evaluates baseline lexical, default hybrid, and frozen tuned hybrid on `dev` and `test`
 *     with 95% bootstrap confidence intervals and per-type breakdown.
 *
 * Env:
 *   EVAL_DATABASE_URL (required; must point to an isolated test/eval/bench database)
 *   EMBEDDING_CACHE_DIR (optional)
 *   EMBEDDING_MODEL (default: Xenova/all-MiniLM-L6-v2)
 */
import { readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const here = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(here, "../..");

const dbUrl = process.env.EVAL_DATABASE_URL;
if (!dbUrl) {
  console.error("Set EVAL_DATABASE_URL to your isolated pgvector eval database.");
  process.exit(1);
}
const parsedUrl = new URL(dbUrl);
const dbName = parsedUrl.pathname.replace(/^\//, "");
if (!/(eval|test|bench)/i.test(dbName)) {
  console.error(`Refusing to run against database "${dbName}" (must include eval/test/bench).`);
  process.exit(1);
}
console.log(`Eval target: ${parsedUrl.hostname}:${parsedUrl.port || "5432"}/${dbName}`);

// Point backend modules explicitly at the eval DB BEFORE importing them.
process.env.DATABASE_URL = dbUrl;
process.env.JWT_SECRET = process.env.JWT_SECRET || "eval-only-secret-at-least-32-characters-long";
process.env.SKIP_REDIS = "true";
process.env.NODE_ENV = "test";
process.env.LOG_LEVEL = "silent";
process.env.SEMANTIC_SEARCH_ENABLED = "true";

const mode = process.argv[2] ?? "test-eval";
const getArg = (flag, fallback) => {
  const idx = process.argv.indexOf(flag);
  return idx === -1 ? fallback : process.argv[idx + 1];
};

const MODEL = process.env.EMBEDDING_MODEL ?? "Xenova/all-MiniLM-L6-v2";
const DIMS = 384;
const VECTOR_CANDIDATES = 150;
const TOP_K = 10;

const { resetEnvCache } = await import(path.join(root, "odin-book-backend/dist/odin-book-backend/src/config/env.js"));
resetEnvCache();

const { default: prisma } = await import(path.join(root, "odin-book-backend/dist/odin-book-backend/src/db/prisma.js"));
const { closeSqlPools } = await import(path.join(root, "odin-book-backend/dist/odin-book-backend/src/db/sql.js"));
const { searchPostsLexical, searchPostsHybridWithVector, normalizeSearchQuery } = await import(
  path.join(root, "odin-book-backend/dist/odin-book-backend/src/modules/posts/services/search.service.js")
);
const { embedTexts, shutdownEmbedder } = await import(
  path.join(root, "odin-book-backend/dist/odin-book-backend/src/modules/posts/services/semantic/embedder.js")
);
const { ensureSemanticSearchSchema, hashPostContent, normalizeTextForEmbedding, toPgVectorLiteral } = await import(
  path.join(root, "odin-book-backend/dist/odin-book-backend/src/modules/posts/services/semantic/schema.js")
);

const corpus = JSON.parse(readFileSync(path.join(here, "corpus.json"), "utf8"));
const queryFile = JSON.parse(readFileSync(path.join(here, "queries.json"), "utf8"));
const allQueries = queryFile.queries;

// Deterministic PRNG (mulberry32) for bootstrap intervals.
function makeRng(seed) {
  let a = seed >>> 0;
  return () => {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function recallAtK(rankedIds, expected, k = TOP_K) {
  const relIds = Object.keys(expected);
  if (relIds.length === 0) return 0;
  const top = new Set(rankedIds.slice(0, k));
  let hits = 0;
  for (const id of relIds) if (top.has(id)) hits += 1;
  return hits / relIds.length;
}

function ndcgAtK(rankedIds, expected, k = TOP_K) {
  let dcg = 0;
  for (let i = 0; i < Math.min(k, rankedIds.length); i += 1) {
    const rel = expected[rankedIds[i]] ?? 0;
    if (rel > 0) dcg += (2 ** rel - 1) / Math.log2(i + 2);
  }
  const idealRels = Object.values(expected)
    .sort((a, b) => b - a)
    .slice(0, k);
  let idcg = 0;
  for (let i = 0; i < idealRels.length; i += 1) {
    idcg += (2 ** idealRels[i] - 1) / Math.log2(i + 2);
  }
  return idcg === 0 ? 0 : dcg / idcg;
}

function mean(values) {
  if (values.length === 0) return 0;
  return values.reduce((a, b) => a + b, 0) / values.length;
}

function bootstrapCI(values, iterations = 2000, seed = 20270102) {
  if (values.length === 0) return { mean: 0, low: 0, high: 0 };
  const rng = makeRng(seed);
  const means = [];
  for (let i = 0; i < iterations; i += 1) {
    let sum = 0;
    for (let j = 0; j < values.length; j += 1) {
      sum += values[Math.floor(rng() * values.length)];
    }
    means.push(sum / values.length);
  }
  means.sort((a, b) => a - b);
  return {
    mean: round(mean(values)),
    low: round(means[Math.floor(0.025 * iterations)]),
    high: round(means[Math.floor(0.975 * iterations)]),
  };
}

function round(n, digits = 4) {
  return Math.round(n * 10 ** digits) / 10 ** digits;
}

async function seedCorpus() {
  const schema = await ensureSemanticSearchSchema(prisma);
  if (!schema.available) throw new Error(`pgvector unavailable: ${schema.reason}`);

  await prisma.$executeRawUnsafe(
    `TRUNCATE "Post", "User", odin_semantic.post_embedding, odin_semantic.embedding_job RESTART IDENTITY CASCADE`,
  );

  const authors = [...new Set(corpus.map((p) => p.author))];
  for (const handle of authors) {
    await prisma.user.create({
      data: {
        id: `u_${handle}`,
        email: `${handle}@eval.local`,
        username: handle.replace(/_/g, " "),
        handler: handle,
        password: "not-used-in-eval-hash",
      },
    });
  }
  const viewer = await prisma.user.create({
    data: {
      id: "u_eval_viewer",
      email: "viewer@eval.local",
      username: "Eval Viewer",
      handler: "eval_viewer",
      password: "not-used-in-eval-hash",
    },
  });

  // Neutral, deterministic timestamps spaced 1 second apart (no recency bias across topics).
  const baseTime = new Date("2026-12-01T00:00:00.000Z").getTime();
  const postData = corpus.map((item, idx) => ({
    id: item.id,
    content: item.content,
    authorId: `u_${item.author}`,
    createdAt: new Date(baseTime + idx * 1000),
    updatedAt: new Date(baseTime + idx * 1000),
  }));
  await prisma.post.createMany({ data: postData });

  const embedStart = performance.now();
  const texts = corpus.map((p) => normalizeTextForEmbedding(p.content));
  const vectors = [];
  for (let i = 0; i < texts.length; i += 32) {
    const batch = texts.slice(i, i + 32);
    const out = await embedTexts(batch, { timeoutMs: 60_000 });
    vectors.push(...out);
  }
  const embedMs = Math.round(performance.now() - embedStart);

  for (let i = 0; i < corpus.length; i += 1) {
    const literal = toPgVectorLiteral(vectors[i], DIMS);
    const hash = hashPostContent(corpus[i].content);
    await prisma.$executeRawUnsafe(
      `INSERT INTO odin_semantic.post_embedding ("postId", "embedding", "model", "contentHash", "embeddedAt")
       VALUES ($1, $2::vector, $3, $4, now())`,
      corpus[i].id,
      literal,
      MODEL,
      hash,
    );
  }

  return { viewerId: viewer.id, embedMs };
}

async function embedQueries(queries) {
  const texts = queries.map((q) => normalizeSearchQuery(q.query));
  const vectors = await embedTexts(texts, { timeoutMs: 60_000 });
  const map = new Map();
  for (let i = 0; i < queries.length; i += 1) map.set(queries[i].id, vectors[i]);
  return map;
}

async function evaluateQueries(viewerId, queries, queryVecs, hybridParams) {
  const rows = [];
  for (const q of queries) {
    const norm = normalizeSearchQuery(q.query);
    const res = hybridParams
      ? await searchPostsHybridWithVector(viewerId, norm, 0, TOP_K, {
          model: MODEL,
          vector: queryVecs.get(q.id),
          dimensions: DIMS,
          vectorCandidates: VECTOR_CANDIDATES,
          ...hybridParams,
        })
      : await searchPostsLexical(viewerId, norm, 0, TOP_K);
    const ids = res.posts.map((p) => p.id);
    rows.push({
      id: q.id,
      split: q.split,
      type: q.type,
      query: q.query,
      recall10: round(recallAtK(ids, q.expected, TOP_K)),
      ndcg10: round(ndcgAtK(ids, q.expected, TOP_K)),
      topIds: ids,
      expectedIds: Object.keys(q.expected),
    });
  }
  return rows;
}

function summarize(lexRows, hybRows) {
  const types = ["all", "paraphrase", "exact", "typo", "hashtag"];
  const byType = {};
  for (const type of types) {
    const lr = type === "all" ? lexRows : lexRows.filter((r) => r.type === type);
    const hr = type === "all" ? hybRows : hybRows.filter((r) => r.type === type);
    const deltaRecall = hr.map((h, i) => h.recall10 - lr[i].recall10);
    const deltaNdcg = hr.map((h, i) => h.ndcg10 - lr[i].ndcg10);
    byType[type] = {
      n: lr.length,
      lexicalRecall10: bootstrapCI(lr.map((r) => r.recall10)),
      hybridRecall10: bootstrapCI(hr.map((r) => r.recall10)),
      deltaRecall10: bootstrapCI(deltaRecall),
      lexicalNdcg10: bootstrapCI(lr.map((r) => r.ndcg10)),
      hybridNdcg10: bootstrapCI(hr.map((r) => r.ndcg10)),
      deltaNdcg10: bootstrapCI(deltaNdcg),
    };
  }
  const regressions = [];
  const improvements = [];
  for (let i = 0; i < lexRows.length; i += 1) {
    const l = lexRows[i];
    const h = hybRows[i];
    const dNdcg = round(h.ndcg10 - l.ndcg10);
    const dRec = round(h.recall10 - l.recall10);
    if (dNdcg < 0 || dRec < 0) {
      regressions.push({
        id: l.id,
        type: l.type,
        query: l.query,
        lexNdcg: l.ndcg10,
        hybNdcg: h.ndcg10,
        deltaNdcg: dNdcg,
        lexRecall: l.recall10,
        hybRecall: h.recall10,
        deltaRecall: dRec,
        lexTop3: l.topIds.slice(0, 3),
        hybTop3: h.topIds.slice(0, 3),
      });
    } else if (dNdcg > 0 || dRec > 0) {
      improvements.push({ id: l.id, type: l.type, query: l.query, deltaNdcg: dNdcg, deltaRecall: dRec });
    }
  }
  return { byType, regressions, improvements };
}

try {
  const { viewerId, embedMs } = await seedCorpus();
  console.log(`Seeded ${corpus.length} posts and embedded in ${embedMs} ms (model=${MODEL})`);

  if (mode === "dev-sweep") {
    const devQueries = allQueries.filter((q) => q.split === "dev");
    const devVecs = await embedQueries(devQueries);
    const lexDev = await evaluateQueries(viewerId, devQueries, devVecs, null);
    console.log(
      `DEV lexical baseline (n=${devQueries.length}): recall@10=${round(mean(lexDev.map((r) => r.recall10)))}, nDCG@10=${round(mean(lexDev.map((r) => r.ndcg10)))}`,
    );

    const grid = [];
    for (const minSimilarity of [0.15, 0.25, 0.35]) {
      for (const semWeight of [0.5, 0.75, 1.0, 1.25]) {
        for (const rrfK of [20, 60]) {
          const hybDev = await evaluateQueries(viewerId, devQueries, devVecs, { minSimilarity, semWeight, rrfK });
          const rec = round(mean(hybDev.map((r) => r.recall10)));
          const ndcg = round(mean(hybDev.map((r) => r.ndcg10)));
          const sum = summarize(lexDev, hybDev);
          grid.push({
            minSimilarity,
            semWeight,
            rrfK,
            recall10: rec,
            ndcg10: ndcg,
            hashtagNdcg10: sum.byType.hashtag.hybridNdcg10.mean,
            paraphraseNdcg10: sum.byType.paraphrase.hybridNdcg10.mean,
            exactNdcg10: sum.byType.exact.hybridNdcg10.mean,
            typoNdcg10: sum.byType.typo.hybridNdcg10.mean,
            regressions: sum.regressions.length,
          });
        }
      }
    }
    grid.sort((a, b) => b.ndcg10 - a.ndcg10 || b.recall10 - a.recall10 || a.regressions - b.regressions);
    console.table(grid.slice(0, 10));
    writeFileSync(
      path.join(here, "dev-sweep.json"),
      JSON.stringify(
        { disclosure: queryFile.metadata.disclosure, model: MODEL, embedMs, split: "dev", grid },
        null,
        2,
      ) + "\n",
    );
  } else {
    const minSimilarity = Number(getArg("--min-sim", "0.25"));
    const semWeight = Number(getArg("--weight", "1.0"));
    const rrfK = Number(getArg("--rrf-k", "60"));
    const params = { minSimilarity, semWeight, rrfK };
    console.log("Running frozen evaluation on dev and test:", params);

    const queryVecs = await embedQueries(allQueries);
    const devQueries = allQueries.filter((q) => q.split === "dev");
    const testQueries = allQueries.filter((q) => q.split === "test");

    const [lexDev, hybDev, lexTest, hybTest] = await Promise.all([
      evaluateQueries(viewerId, devQueries, queryVecs, null),
      evaluateQueries(viewerId, devQueries, queryVecs, params),
      evaluateQueries(viewerId, testQueries, queryVecs, null),
      evaluateQueries(viewerId, testQueries, queryVecs, params),
    ]);

    const output = {
      disclosure: queryFile.metadata.disclosure,
      at: new Date().toISOString(),
      model: MODEL,
      corpusPosts: corpus.length,
      corpusEmbedMs: embedMs,
      params: { ...params, vectorCandidates: VECTOR_CANDIDATES, topK: TOP_K },
      dev: summarize(lexDev, hybDev),
      test: summarize(lexTest, hybTest),
    };

    writeFileSync(path.join(here, "results-final.json"), JSON.stringify(output, null, 2) + "\n");
    console.log("\n=== TEST SPLIT SUMMARY (n=40, unreviewed Gemini Helium labels) ===");
    console.table(
      Object.entries(output.test.byType).map(([type, s]) => ({
        type,
        n: s.n,
        lexR10: `${s.lexicalRecall10.mean} [${s.lexicalRecall10.low},${s.lexicalRecall10.high}]`,
        hybR10: `${s.hybridRecall10.mean} [${s.hybridRecall10.low},${s.hybridRecall10.high}]`,
        lexNdcg10: `${s.lexicalNdcg10.mean} [${s.lexicalNdcg10.low},${s.lexicalNdcg10.high}]`,
        hybNdcg10: `${s.hybridNdcg10.mean} [${s.hybridNdcg10.low},${s.hybridNdcg10.high}]`,
        deltaNdcg10: `${s.deltaNdcg10.mean} [${s.deltaNdcg10.low},${s.deltaNdcg10.high}]`,
      })),
    );
    console.log(`\nTest regressions (${output.test.regressions.length}):`);
    for (const r of output.test.regressions)
      console.log(
        `  - ${r.id} [${r.type}] "${r.query}": nDCG ${r.lexNdcg} -> ${r.hybNdcg} (${r.deltaNdcg}), R@10 ${r.lexRecall} -> ${r.hybRecall}`,
      );
    console.log(`\nTest improvements: ${output.test.improvements.length}`);
  }
} finally {
  await Promise.allSettled([shutdownEmbedder(), prisma.$disconnect(), closeSqlPools()]);
}
