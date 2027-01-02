#!/usr/bin/env node
/**
 * Scale reproduction & quality evaluation (ADR-018):
 *   - Hides the 160 curated corpus posts inside 10,000 filler posts (10,160 total) so the
 *     pgvector HNSW index is genuinely exercised.
 *   - Mode `seed`: migrates/seeds/embeds all 10,160 posts and runs ANALYZE.
 *   - Mode `repro`: prints EXPLAIN (ANALYZE, BUFFERS) for the semantic vector scan under
 *     `ef_search=40, iterative_scan=off` (pgvector 0.8 default), `ef_search=40, iterative_scan=strict_order`
 *     (pgvector 1.0 default), and `ef_search=150, iterative_scan=relaxed_order, max_scan_tuples=2000`,
 *     including with blocked authors owning many nearest matches.
 *   - Mode `eval`: evaluates the exact frozen settings (`minSimilarity=0.15, semWeight=1.0, rrfK=60,
 *     vectorCandidates=150`) and exact same dev/test queries (no tuning!) and writes
 *     `bench/semantic-eval/results-scale.json`.
 *
 * DISCLOSURE: The 160 curated posts, 80 queries, and relevance labels were written by Gemini Helium
 * and are NOT human-reviewed. Moreover, unlabeled filler posts among the 10,000 background posts
 * may be genuinely relevant to some queries (false negatives in recall/nDCG).
 */
import { readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const here = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(here, "../..");

const dbUrl = process.env.SCALE_DATABASE_URL;
if (!dbUrl) {
  console.error("Set SCALE_DATABASE_URL to your isolated pgvector scale-eval database.");
  process.exit(1);
}
const parsedUrl = new URL(dbUrl);
const dbName = parsedUrl.pathname.replace(/^\//, "");
if (!/(scale|eval|test|bench)/i.test(dbName)) {
  console.error(`Refusing to run against database "${dbName}"`);
  process.exit(1);
}
console.log(`Scale eval target: ${parsedUrl.hostname}:${parsedUrl.port || "5432"}/${dbName}`);

const FILLER_POSTS = Number(process.env.FILLER_POSTS ?? 10000);
const FILLER_USERS = Number(process.env.FILLER_USERS ?? 500);
const MODEL = process.env.EMBEDDING_MODEL ?? "Xenova/all-MiniLM-L6-v2";
const DIMS = 384;
const VECTOR_CANDIDATES = 150;
const MIN_SIMILARITY = 0.15;
const SEM_WEIGHT = 1.0;
const RRF_K = 60;
const TOP_K = 10;

process.env.DATABASE_URL = dbUrl;
process.env.JWT_SECRET = process.env.JWT_SECRET || "scale-eval-only-secret-at-least-32-chars";
process.env.SKIP_REDIS = "true";
process.env.NODE_ENV = "test";
process.env.LOG_LEVEL = "silent";
process.env.SEMANTIC_SEARCH_ENABLED = "true";

const mode = process.argv[2] ?? "eval";

const { resetEnvCache } = await import(path.join(root, "odin-book-backend/dist/odin-book-backend/src/config/env.js"));
resetEnvCache();

const { default: prisma } = await import(path.join(root, "odin-book-backend/dist/odin-book-backend/src/db/prisma.js"));
const { closeSqlPools, sql } = await import(path.join(root, "odin-book-backend/dist/odin-book-backend/src/db/sql.js"));
const { Prisma } = await import(path.join(root, "odin-book-backend/node_modules/@prisma/client/default.js"));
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

// Same realistic filler topics as run-speed.mjs.
const FILLER_TOPICS = [
  "Postgres indexing and query planner tuning for low latency reads #postgres #sql",
  "React optimistic UI updates with TanStack Query cache rollback #react #typescript",
  "Shipping fast Docker multi-stage builds running as non-root user #docker #devops",
  "Sourdough fermentation temperature and hydration tips for airy crumb #baking #cooking",
  "Pour over Ethiopian coffee ratio, grind size, and bloom time #coffee",
  "Easy weekday running workouts and recovery tips to avoid shin splints #running #fitness",
  "Hiking alpine trails with lightweight gear and trekking poles #hiking #travel",
  "Improving sleep quality by cooling the bedroom and avoiding screens #sleep #health",
  "Keeping houseplants healthy with chunky bark mix and bottom watering #plants #gardening",
  "Automating savings transfers into a high-yield emergency fund #finance",
  "Running async remote teams with written updates instead of status calls #remotework",
  "Isolating smart home IoT devices onto a separate guest VLAN #networking #security",
  "Shooting portraits on overcast afternoons for soft diffused light #photography",
  "Sharpening hand plane blades on water stones for smooth walnut curls #woodworking",
  "Training a rescue dog using sniff walks and clicker reinforcement #dogs #pets",
  "Preventing kidney failure by keeping lilies away from curious cats #cats #pets",
];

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
const round = (n, d = 4) => Math.round(n * 10 ** d) / 10 ** d;
const mean = (vals) => (vals.length === 0 ? 0 : vals.reduce((a, b) => a + b, 0) / vals.length);

function bootstrapCI(values, iterations = 2000, seed = 20270102) {
  if (values.length === 0) return { mean: 0, low: 0, high: 0 };
  const rng = makeRng(seed);
  const means = [];
  for (let i = 0; i < iterations; i += 1) {
    let sum = 0;
    for (let j = 0; j < values.length; j += 1) sum += values[Math.floor(rng() * values.length)];
    means.push(sum / values.length);
  }
  means.sort((a, b) => a - b);
  return {
    mean: round(mean(values)),
    low: round(means[Math.floor(0.025 * iterations)]),
    high: round(means[Math.floor(0.975 * iterations)]),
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
  const ideal = Object.values(expected)
    .sort((a, b) => b - a)
    .slice(0, k);
  let idcg = 0;
  for (let i = 0; i < ideal.length; i += 1) idcg += (2 ** ideal[i] - 1) / Math.log2(i + 2);
  return idcg === 0 ? 0 : dcg / idcg;
}

async function seedScaleDb() {
  const schema = await ensureSemanticSearchSchema(prisma);
  if (!schema.available) throw new Error(`pgvector unavailable: ${schema.reason}`);

  await prisma.$executeRawUnsafe(
    `TRUNCATE "Post", "User", "Block", "Mute", odin_semantic.post_embedding, odin_semantic.embedding_job RESTART IDENTITY CASCADE`,
  );

  // Curated authors + viewer.
  const authors = [...new Set(corpus.map((p) => p.author))];
  for (const handle of authors) {
    await prisma.user.create({
      data: {
        id: `u_${handle}`,
        email: `${handle}@eval.local`,
        username: handle.replace(/_/g, " "),
        handler: handle,
        password: "unused",
      },
    });
  }
  await prisma.user.create({
    data: {
      id: "u_eval_viewer",
      email: "viewer@eval.local",
      username: "Eval Viewer",
      handler: "eval_viewer",
      password: "unused",
    },
  });

  // Filler users.
  await prisma.$executeRawUnsafe(`
    INSERT INTO "User" (id, email, username, handler, password, "createdAt")
    SELECT 'fu_' || g, 'fu' || g || '@filler.local', 'Filler User ' || g, 'filler_' || g, 'unused', now() - (g || ' minutes')::interval
    FROM generate_series(1, ${FILLER_USERS}) g
  `);

  // Spread curated posts across the same timestamp window as filler posts so recency is neutral.
  const baseTime = Date.now() - 10_000 * 60_000;
  await prisma.post.createMany({
    data: corpus.map((item, idx) => ({
      id: item.id,
      content: item.content,
      authorId: `u_${item.author}`,
      createdAt: new Date(baseTime + idx * 50 * 60_000),
      updatedAt: new Date(baseTime + idx * 50 * 60_000),
    })),
  });

  // 10,000 filler posts.
  const arrayLiteral = FILLER_TOPICS.map((t) => `'${t.replaceAll("'", "''")}'`).join(",");
  await prisma.$executeRawUnsafe(`
    INSERT INTO "Post" (id, content, "authorId", "createdAt", "updatedAt")
    SELECT 'fp_' || lpad(g::text, 6, '0'),
           'Post #' || g || ': ' || (ARRAY[${arrayLiteral}])[1 + (g % ${FILLER_TOPICS.length})] || ' variation ' || (g % 97),
           'fu_' || (1 + (g % ${FILLER_USERS})),
           now() - ((g % 10000) || ' minutes')::interval,
           now() - ((g % 10000) || ' minutes')::interval
    FROM generate_series(1, ${FILLER_POSTS}) g
  `);

  // Embed curated + filler posts in batches using the real CPU worker thread.
  const t0 = performance.now();
  const rows = await prisma.$queryRawUnsafe(`
    SELECT id, content FROM public."Post" WHERE "deletedAt" IS NULL AND "parentId" IS NULL AND content IS NOT NULL ORDER BY id
  `);
  const BATCH = 64;
  for (let i = 0; i < rows.length; i += BATCH) {
    const batch = rows.slice(i, i + BATCH);
    const texts = batch.map((r) => normalizeTextForEmbedding(r.content));
    const vectors = await embedTexts(texts, { timeoutMs: 60_000 });
    const values = batch.map(
      (r, idx) =>
        Prisma.sql`(${r.id}, ${toPgVectorLiteral(vectors[idx], DIMS)}::vector, ${MODEL}, ${hashPostContent(r.content)}, now())`,
    );
    await prisma.$executeRaw(Prisma.sql`
      INSERT INTO odin_semantic.post_embedding ("postId", "embedding", "model", "contentHash", "embeddedAt")
      VALUES ${Prisma.join(values)}
      ON CONFLICT ("postId") DO UPDATE SET "embedding" = EXCLUDED."embedding", "model" = EXCLUDED."model", "contentHash" = EXCLUDED."contentHash", "embeddedAt" = now()
    `);
  }
  await prisma.$executeRawUnsafe(`ANALYZE public."Post", public."User", odin_semantic.post_embedding`);
  console.log(`Seeded and embedded ${rows.length} posts in ${Math.round(performance.now() - t0)} ms`);
}

async function runRepro() {
  const [vec] = await embedTexts(["postgres indexing and query planner tuning"], { timeoutMs: 30_000 });
  const vecLiteral = toPgVectorLiteral(vec, DIMS);

  // Measure with a single viewer who has NO blocks first (pure ef_search=40 truncation test),
  // then with 100 nearest posts blocked (filter starvation test).
  const cases = [
    {
      name: "ef_search=40, iterative_scan=off (pgvector 0.8 default)",
      settings: ["SET LOCAL hnsw.ef_search = 40", "SET LOCAL hnsw.iterative_scan = 'off'"],
    },
    {
      name: "ef_search=40, iterative_scan=strict_order (pgvector 1.0 default)",
      settings: ["SET LOCAL hnsw.ef_search = 40", "SET LOCAL hnsw.iterative_scan = 'strict_order'"],
    },
    {
      name: "ef_search=150, iterative_scan=relaxed_order, max_scan_tuples=2000 (proposed fix)",
      settings: [
        "SET LOCAL hnsw.ef_search = 150",
        "SET LOCAL hnsw.iterative_scan = 'relaxed_order'",
        "SET LOCAL hnsw.max_scan_tuples = 2000",
      ],
    },
  ];

  // Temporarily block the authors of the nearest 100 filler posts for a dedicated repro viewer.
  await prisma.$executeRawUnsafe(`DELETE FROM "Block" WHERE "blockerId" = 'u_eval_viewer'`);

  for (const forceNoBlocks of [true, false]) {
    if (!forceNoBlocks) {
      await prisma.$executeRawUnsafe(`
        INSERT INTO "Block" ("blockerId", "blockedUserId", "createdAt")
        SELECT DISTINCT 'u_eval_viewer', p."authorId", now()
        FROM (
          SELECT e."postId"
          FROM odin_semantic.post_embedding e
          ORDER BY e."embedding" <=> '${vecLiteral}'::vector ASC
          LIMIT 120
        ) near
        JOIN public."Post" p ON p.id = near."postId"
        WHERE p."authorId" <> 'u_eval_viewer'
        ON CONFLICT DO NOTHING
      `);
      const [{ blocked_authors }] = await prisma.$queryRawUnsafe(
        `SELECT count(*)::int AS blocked_authors FROM "Block" WHERE "blockerId" = 'u_eval_viewer'`,
      );
      console.log(`\n=== WITH ${blocked_authors} BLOCKED AUTHORS (owning nearest 120 posts) ===`);
    } else {
      console.log("\n=== NO BLOCKS (pure LIMIT 150 vs ef_search=40) ===");
    }

    for (const c of cases) {
      await prisma.$transaction(async (tx) => {
        for (const stmt of c.settings) await tx.$executeRawUnsafe(stmt);
        const planRows = await tx.$queryRawUnsafe(`
          EXPLAIN (ANALYZE, BUFFERS, FORMAT TEXT)
          SELECT e."postId", (e."embedding" <=> '${vecLiteral}'::vector) AS dist
          FROM odin_semantic.post_embedding e
          JOIN public."Post" p ON p.id = e."postId"
          WHERE e."model" = '${MODEL}'
            AND p."deletedAt" IS NULL
            AND p."parentId" IS NULL
            AND NOT EXISTS (
              SELECT 1 FROM "Block" b
              WHERE (b."blockerId" = 'u_eval_viewer' AND b."blockedUserId" = p."authorId")
                 OR (b."blockerId" = p."authorId" AND b."blockedUserId" = 'u_eval_viewer')
            )
            AND NOT EXISTS (SELECT 1 FROM "Mute" m WHERE m."muterId" = 'u_eval_viewer' AND m."mutedUserId" = p."authorId")
          ORDER BY e."embedding" <=> '${vecLiteral}'::vector ASC
          LIMIT 150
        `);
        const lines = planRows.map((r) => r["QUERY PLAN"]);
        const topLine = lines[0];
        const execLine = lines.find((l) => l.includes("Execution Time:"));
        const hnswLine = lines.find((l) => l.includes("post_embedding_hnsw_idx"));
        console.log(`\n[${c.name}]`);
        console.log(" ", topLine);
        if (hnswLine) console.log(" ", hnswLine.trim());
        if (execLine) console.log(" ", execLine.trim());
      });
    }
  }
  await prisma.$executeRawUnsafe(`DELETE FROM "Block" WHERE "blockerId" = 'u_eval_viewer'`);
}

function summarize(lexRows, hybRows) {
  const types = ["all", "paraphrase", "exact", "typo", "hashtag"];
  const byType = {};
  for (const type of types) {
    const lr = type === "all" ? lexRows : lexRows.filter((r) => r.type === type);
    const hr = type === "all" ? hybRows : hybRows.filter((r) => r.type === type);
    byType[type] = {
      n: lr.length,
      lexicalRecall10: bootstrapCI(lr.map((r) => r.recall10)),
      hybridRecall10: bootstrapCI(hr.map((r) => r.recall10)),
      deltaRecall10: bootstrapCI(hr.map((h, i) => h.recall10 - lr[i].recall10)),
      lexicalNdcg10: bootstrapCI(lr.map((r) => r.ndcg10)),
      hybridNdcg10: bootstrapCI(hr.map((r) => r.ndcg10)),
      deltaNdcg10: bootstrapCI(hr.map((h, i) => h.ndcg10 - lr[i].ndcg10)),
    };
  }
  const regressions = [];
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
        hybTop3: h.topIds.slice(0, 3),
      });
    }
  }
  return { byType, regressions };
}

async function runEval() {
  const viewerId = "u_eval_viewer";
  await prisma.$executeRawUnsafe(`DELETE FROM "Block" WHERE "blockerId" = '${viewerId}'`);
  const [{ count: totalPosts }] = await prisma.$queryRawUnsafe(`SELECT count(*)::int AS count FROM public."Post"`);
  console.log(
    `Evaluating ${allQueries.length} queries over ${totalPosts} posts (160 curated + ${totalPosts - 160} filler)`,
  );

  // Verify the HNSW index is actually used in the hybrid query plan!
  const [probeVec] = await embedTexts([allQueries[0].query], { timeoutMs: 30_000 });
  const probeLit = toPgVectorLiteral(probeVec, DIMS);
  const planRows = await prisma.$transaction(async (tx) => {
    await tx.$executeRawUnsafe(`SET LOCAL hnsw.ef_search = ${VECTOR_CANDIDATES}`);
    return tx.$queryRawUnsafe(`
      EXPLAIN (ANALYZE, FORMAT TEXT)
      SELECT e."postId" FROM odin_semantic.post_embedding e
      JOIN public."Post" p ON p.id = e."postId"
      WHERE e."model" = '${MODEL}' AND p."deletedAt" IS NULL AND p."parentId" IS NULL
      ORDER BY e."embedding" <=> '${probeLit}'::vector ASC
      LIMIT ${VECTOR_CANDIDATES}
    `);
  });
  const usesHnsw = planRows.some((r) => String(r["QUERY PLAN"]).includes("post_embedding_hnsw_idx"));
  console.log("HNSW index used in plan:", usesHnsw);
  if (!usesHnsw) console.log(planRows.map((r) => r["QUERY PLAN"]).join("\n"));

  const queryVecs = await embedTexts(
    allQueries.map((q) => normalizeSearchQuery(q.query)),
    { timeoutMs: 60_000 },
  );
  const lexRows = [];
  const hybRows = [];
  for (let i = 0; i < allQueries.length; i += 1) {
    const q = allQueries[i];
    const norm = normalizeSearchQuery(q.query);
    const [lexRes, hybRes] = await Promise.all([
      searchPostsLexical(viewerId, norm, 0, TOP_K),
      searchPostsHybridWithVector(viewerId, norm, 0, TOP_K, {
        model: MODEL,
        vector: queryVecs[i],
        dimensions: DIMS,
        minSimilarity: MIN_SIMILARITY,
        rrfK: RRF_K,
        semWeight: SEM_WEIGHT,
        vectorCandidates: VECTOR_CANDIDATES,
      }),
    ]);
    const lexIds = lexRes.posts.map((p) => p.id);
    const hybIds = hybRes.posts.map((p) => p.id);
    lexRows.push({
      id: q.id,
      split: q.split,
      type: q.type,
      query: q.query,
      recall10: round(recallAtK(lexIds, q.expected)),
      ndcg10: round(ndcgAtK(lexIds, q.expected)),
      topIds: lexIds,
    });
    hybRows.push({
      id: q.id,
      split: q.split,
      type: q.type,
      query: q.query,
      recall10: round(recallAtK(hybIds, q.expected)),
      ndcg10: round(ndcgAtK(hybIds, q.expected)),
      topIds: hybIds,
    });
  }

  const output = {
    disclosure:
      "Curated 160 posts, 80 queries, and relevance labels were written by Gemini Helium (NOT human-reviewed). Unlabeled filler posts among the 10,000 background posts may also be relevant to some queries.",
    at: new Date().toISOString(),
    hardware:
      "NVIDIA DGX Spark (aarch64, 20 CPUs: Cortex-X925/Cortex-A725); much faster than a 1-CPU shared Fly machine.",
    model: MODEL,
    dataset: { curatedPosts: corpus.length, fillerPosts: totalPosts - corpus.length, totalPosts },
    usesHnswIndex: usesHnsw,
    params: {
      minSimilarity: MIN_SIMILARITY,
      semWeight: SEM_WEIGHT,
      rrfK: RRF_K,
      vectorCandidates: VECTOR_CANDIDATES,
      topK: TOP_K,
    },
    dev: summarize(
      lexRows.filter((r) => r.split === "dev"),
      hybRows.filter((r) => r.split === "dev"),
    ),
    test: summarize(
      lexRows.filter((r) => r.split === "test"),
      hybRows.filter((r) => r.split === "test"),
    ),
  };
  writeFileSync(path.join(here, "results-scale.json"), JSON.stringify(output, null, 2) + "\n");

  console.log("\n=== SCALE TEST SPLIT (10,160 posts, frozen params, n=40) ===");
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
  console.log(`Test regressions (${output.test.regressions.length}):`);
  for (const r of output.test.regressions)
    console.log(
      `  - ${r.id} [${r.type}] "${r.query}": nDCG ${r.lexNdcg} -> ${r.hybNdcg} (${r.deltaNdcg}), R@10 ${r.lexRecall} -> ${r.hybRecall}`,
    );
  console.log(`Dev regressions (${output.dev.regressions.length}):`);
  for (const r of output.dev.regressions)
    console.log(
      `  - ${r.id} [${r.type}] "${r.query}": nDCG ${r.lexNdcg} -> ${r.hybNdcg} (${r.deltaNdcg}), R@10 ${r.lexRecall} -> ${r.hybRecall}`,
    );
}

try {
  // Keep `sql` import unused-lint quiet.
  void sql;
  if (mode === "seed") await seedScaleDb();
  else if (mode === "repro") await runRepro();
  else await runEval();
} finally {
  await Promise.allSettled([shutdownEmbedder(), prisma.$disconnect(), closeSqlPools()]);
}
