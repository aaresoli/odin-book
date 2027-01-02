#!/usr/bin/env node
/**
 * Speed, backfill, index-size, and API memory benchmark for semantic search (ADR-018).
 *
 * Uses a synthetic dataset of `BENCH_POSTS` top-level posts (default: 10000) in a dedicated
 * pgvector database (`SPEED_DATABASE_URL`, must include bench/test/eval in DB name).
 * Measures:
 *   1. Backfill wall time & throughput using the real `scripts/backfill-embeddings.js`
 *   2. Table & HNSW index sizes in Postgres
 *   3. Express API server process RSS with flag OFF vs flag ON (cold idle, warmed, after load)
 *   4. Search latency p50 / p95 / p99 before (lexical) and after (hybrid uncached & cached)
 */
import { execFileSync, spawn } from "node:child_process";
import { writeFileSync } from "node:fs";
import http from "node:http";
import { createRequire } from "node:module";
import path from "node:path";
import { fileURLToPath } from "node:url";

const here = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(here, "../..");
const require = createRequire(path.join(root, "odin-book-backend/package.json"));
const jwt = require("jsonwebtoken");

const dbUrl = process.env.SPEED_DATABASE_URL;
if (!dbUrl) {
  console.error("Set SPEED_DATABASE_URL to your isolated pgvector speed-benchmark database.");
  process.exit(1);
}
const parsedUrl = new URL(dbUrl);
const dbName = parsedUrl.pathname.replace(/^\//, "");
if (!/(bench|test|eval|speed)/i.test(dbName)) {
  console.error(`Refusing to run against database "${dbName}"`);
  process.exit(1);
}
console.log(`Speed bench target: ${parsedUrl.hostname}:${parsedUrl.port || "5432"}/${dbName}`);

const POST_COUNT = Number(process.env.BENCH_POSTS ?? 10000);
const USER_COUNT = Number(process.env.BENCH_USERS ?? 500);
const JWT_SECRET = "speed-bench-only-secret-at-least-32-characters";
const MODEL = process.env.EMBEDDING_MODEL ?? "Xenova/all-MiniLM-L6-v2";
const CACHE_DIR = process.env.EMBEDDING_CACHE_DIR;

process.env.DATABASE_URL = dbUrl;
process.env.JWT_SECRET = JWT_SECRET;
process.env.SKIP_REDIS = "true";
process.env.NODE_ENV = "test";
process.env.LOG_LEVEL = "silent";

const { default: prisma } = await import(path.join(root, "odin-book-backend/dist/odin-book-backend/src/db/prisma.js"));
const { closeSqlPools } = await import(path.join(root, "odin-book-backend/dist/odin-book-backend/src/db/sql.js"));
const { ensureSemanticSearchSchema } = await import(
  path.join(root, "odin-book-backend/dist/odin-book-backend/src/modules/posts/services/semantic/schema.js")
);

const TOPICS = [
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

const pct = (sorted, p) => sorted[Math.min(sorted.length - 1, Math.floor((p / 100) * sorted.length))];
const round = (n, d = 2) => Math.round(n * 10 ** d) / 10 ** d;

async function seedDataset() {
  const schema = await ensureSemanticSearchSchema(prisma);
  if (!schema.available) throw new Error(`pgvector unavailable: ${schema.reason}`);

  await prisma.$executeRawUnsafe(
    `TRUNCATE "Post", "User", odin_semantic.post_embedding, odin_semantic.embedding_job RESTART IDENTITY CASCADE`,
  );

  // Fast SQL seed of users and top-level posts.
  await prisma.$executeRawUnsafe(`
    INSERT INTO "User" (id, email, username, handler, password, "createdAt")
    SELECT 'su_' || g, 'su' || g || '@bench.local', 'Speed User ' || g, 'speed_' || g, 'unused', now() - (g || ' minutes')::interval
    FROM generate_series(1, ${USER_COUNT}) g
  `);

  const arrayLiteral = TOPICS.map((t) => `'${t.replaceAll("'", "''")}'`).join(",");
  await prisma.$executeRawUnsafe(`
    INSERT INTO "Post" (id, content, "authorId", "createdAt", "updatedAt")
    SELECT 'sp_' || lpad(g::text, 6, '0'),
           'Post #' || g || ': ' || (ARRAY[${arrayLiteral}])[1 + (g % ${TOPICS.length})] || ' variation ' || (g % 97),
           'su_' || (1 + (g % ${USER_COUNT})),
           now() - ((g % 10000) || ' minutes')::interval,
           now() - ((g % 10000) || ' minutes')::interval
    FROM generate_series(1, ${POST_COUNT}) g
  `);
  await prisma.$executeRawUnsafe(`ANALYZE "Post", "User"`);
  return { viewerId: "su_1" };
}

function readProcRssMb(pid) {
  try {
    const status = execFileSync("cat", [`/proc/${pid}/status`], { encoding: "utf8" });
    const match = /^VmRSS:\s+(\d+)\s+kB$/m.exec(status);
    return match ? round(Number(match[1]) / 1024, 1) : null;
  } catch {
    return null;
  }
}

function httpGet(port, pathname, token, ip = "10.0.0.1") {
  return new Promise((resolve, reject) => {
    const start = process.hrtime.bigint();
    const req = http.request(
      {
        host: "127.0.0.1",
        port,
        path: pathname,
        method: "GET",
        headers: { Authorization: `Bearer ${token}`, "X-Forwarded-For": ip },
      },
      (res) => {
        let body = "";
        res.on("data", (chunk) => (body += chunk));
        res.on("end", () => {
          const ms = Number(process.hrtime.bigint() - start) / 1e6;
          if (res.statusCode !== 200) reject(new Error(`HTTP ${res.statusCode}: ${body}`));
          else resolve({ ms, count: JSON.parse(body).posts?.length ?? 0 });
        });
      },
    );
    req.on("error", reject);
    req.end();
  });
}

async function waitForHealth(port) {
  for (let i = 0; i < 60; i += 1) {
    try {
      await new Promise((resolve, reject) => {
        const req = http.get(`http://127.0.0.1:${port}/health`, (res) => {
          res.resume();
          if (res.statusCode === 200) resolve();
          else reject(new Error(`status ${res.statusCode}`));
        });
        req.on("error", reject);
      });
      return;
    } catch {
      await new Promise((r) => setTimeout(r, 250));
    }
  }
  throw new Error(`API on port ${port} failed to become healthy`);
}

async function startServer({ port, semanticEnabled }) {
  const child = spawn(process.execPath, [path.join(root, "odin-book-backend/dist/odin-book-backend/src/server.js")], {
    env: {
      ...process.env,
      PORT: String(port),
      NODE_ENV: "production",
      CLIENT_URL: "http://127.0.0.1:4173",
      DATABASE_URL: dbUrl,
      JWT_SECRET,
      SKIP_REDIS: "true",
      LOG_LEVEL: "warn",
      SEMANTIC_SEARCH_ENABLED: semanticEnabled ? "true" : "false",
      EMBEDDING_MODEL: MODEL,
      ...(CACHE_DIR ? { EMBEDDING_CACHE_DIR: CACHE_DIR } : {}),
      EMBEDDING_QUERY_TIMEOUT_MS: "2000",
      TRUST_PROXY: "1",
    },
    stdio: ["ignore", "pipe", "pipe"],
  });
  await waitForHealth(port);
  return child;
}

async function stopServer(child) {
  if (child.exitCode !== null) return;
  await new Promise((resolve) => {
    const t = setTimeout(() => {
      child.kill("SIGKILL");
      resolve();
    }, 5000);
    child.once("exit", () => {
      clearTimeout(t);
      resolve();
    });
    child.kill("SIGTERM");
  });
}

const QUERIES = [
  "speeding up slow database queries",
  "postgres indexing planner",
  "optimistic ui rollback",
  "docker non root build",
  "airy sourdough fermentation",
  "espresso grind bloom ratio",
  "shin splints running recovery",
  "alpine hiking poles",
  "better sleep bedroom temp",
  "houseplant bark mix roots",
  "automatic emergency fund savings",
  "async remote team meetings",
  "iot guest vlan security",
  "overcast portrait lighting",
  "hand plane walnut sharpening",
  "rescue dog clicker training",
  "lilies toxic to cats",
  "#postgres",
  "#coffee",
  "#security",
];

async function measureQueries(port, tokens, queries, iterations = 3) {
  const times = [];
  let reqIdx = 0;
  for (let i = 0; i < iterations; i += 1) {
    for (const q of queries) {
      const token = tokens[reqIdx % tokens.length];
      const ip = `10.${(reqIdx >> 8) & 255}.${reqIdx & 255}.1`;
      reqIdx += 1;
      const { ms } = await httpGet(port, `/api/post/search?query=${encodeURIComponent(q)}&limit=10`, token, ip);
      times.push(ms);
    }
  }
  times.sort((a, b) => a - b);
  return {
    samples: times.length,
    p50Ms: round(pct(times, 50)),
    p95Ms: round(pct(times, 95)),
    p99Ms: round(pct(times, 99)),
    meanMs: round(times.reduce((a, b) => a + b, 0) / times.length),
  };
}

try {
  await seedDataset();
  console.log(`Seeded ${USER_COUNT} users and ${POST_COUNT} top-level posts.`);

  // 1. Backfill timing using the real compiled backfill script.
  const backfillStart = performance.now();
  const backfillStdout = execFileSync(
    process.execPath,
    [
      path.join(root, "odin-book-backend/dist/odin-book-backend/scripts/backfill-embeddings.js"),
      "--batch-size",
      "64",
      "--limit",
      String(POST_COUNT),
    ],
    {
      env: {
        ...process.env,
        DATABASE_URL: dbUrl,
        EMBEDDING_MODEL: MODEL,
        ...(CACHE_DIR ? { EMBEDDING_CACHE_DIR: CACHE_DIR } : {}),
      },
      encoding: "utf8",
    },
  );
  const backfillWallMs = Math.round(performance.now() - backfillStart);
  const backfillLines = backfillStdout.trim().split("\n");
  const backfillSummary = JSON.parse(backfillLines[backfillLines.length - 1]);
  console.log("Backfill complete:", backfillSummary, `wallMs=${backfillWallMs}`);

  // Update planner stats after bulk embedding insert.
  await prisma.$executeRawUnsafe(`ANALYZE odin_semantic.post_embedding`);

  // 2. Sizes
  const [sizes] = await prisma.$queryRawUnsafe(`
    SELECT
      pg_table_size('public."Post"')::bigint AS post_heap_bytes,
      pg_indexes_size('public."Post"')::bigint AS post_indexes_bytes,
      pg_table_size('odin_semantic.post_embedding')::bigint AS emb_heap_bytes,
      pg_relation_size('odin_semantic.post_embedding_hnsw_idx')::bigint AS hnsw_index_bytes,
      pg_total_relation_size('odin_semantic.post_embedding')::bigint AS emb_total_bytes
  `);

  const tokens = Array.from({ length: Math.min(USER_COUNT, 200) }, (_, i) =>
    jwt.sign({ tv: 0 }, JWT_SECRET, {
      algorithm: "HS256",
      subject: `su_${i + 1}`,
      issuer: "odin-book",
      audience: "odin-book-web",
      expiresIn: "1h",
    }),
  );

  // 3. Measure flag OFF API RSS + latency
  const offPort = 3411;
  const offProc = await startServer({ port: offPort, semanticEnabled: false });
  const rssOffIdleMb = readProcRssMb(offProc.pid);
  // Warmup
  await httpGet(offPort, "/api/post/search?query=postgres&limit=10", tokens[0], "10.1.0.1");
  const latencyLexical = await measureQueries(offPort, tokens, QUERIES, 5);
  const rssOffAfterMb = readProcRssMb(offProc.pid);
  await stopServer(offProc);

  // 4. Measure flag ON API RSS + latency (cold embedder warmup, uncached unique queries, cached repeat queries)
  const onPort = 3412;
  const onProc = await startServer({ port: onPort, semanticEnabled: true });
  const rssOnIdleMb = readProcRssMb(onProc.pid);
  // First call loads the ONNX model in the worker.
  const coldStart = performance.now();
  await httpGet(onPort, "/api/post/search?query=warmup%20semantic%20query&limit=10", tokens[0], "10.2.0.1");
  const coldFirstQueryMs = round(performance.now() - coldStart);
  const rssOnWarmMb = readProcRssMb(onProc.pid);

  // Uncached: distinct query strings so the LRU cache misses every time.
  const uniqueQueries = Array.from({ length: 60 }, (_, i) => `${QUERIES[i % QUERIES.length]} case ${i}`);
  const latencyHybridUncached = await measureQueries(onPort, tokens, uniqueQueries, 1);

  // Cached: repeat the 20 queries 5 times after priming once.
  await measureQueries(onPort, tokens, QUERIES, 1);
  const latencyHybridCached = await measureQueries(onPort, tokens, QUERIES, 5);
  const rssOnAfterMb = readProcRssMb(onProc.pid);
  await stopServer(onProc);

  const mb = (bytes) => round(Number(bytes) / (1024 * 1024), 2);
  const output = {
    at: new Date().toISOString(),
    hardware:
      "NVIDIA DGX Spark (aarch64, 20 CPUs: Cortex-X925/Cortex-A725); much faster than a 1-CPU shared Fly machine, so Fly latency will be slower.",
    model: MODEL,
    dataset: { users: USER_COUNT, topLevelPosts: POST_COUNT },
    backfill: {
      ...backfillSummary,
      wallMs: backfillWallMs,
      postsPerSec: round(POST_COUNT / (backfillWallMs / 1000), 1),
    },
    sizes: {
      postHeapMB: mb(sizes.post_heap_bytes),
      postIndexesMB: mb(sizes.post_indexes_bytes),
      embeddingTableMB: mb(sizes.emb_heap_bytes),
      hnswIndexMB: mb(sizes.hnsw_index_bytes),
      embeddingTotalMB: mb(sizes.emb_total_bytes),
    },
    memoryRssMB: {
      flagOffIdle: rssOffIdleMb,
      flagOffAfterLoad: rssOffAfterMb,
      flagOnIdleBeforeFirstQuery: rssOnIdleMb,
      flagOnAfterWarmup: rssOnWarmMb,
      flagOnAfterLoad: rssOnAfterMb,
    },
    latency: {
      coldFirstQueryMs,
      lexicalBefore: latencyLexical,
      hybridUncached: latencyHybridUncached,
      hybridCached: latencyHybridCached,
    },
  };

  writeFileSync(path.join(here, "speed-results.json"), JSON.stringify(output, null, 2) + "\n");
  console.log(JSON.stringify(output, null, 2));
} finally {
  await Promise.allSettled([prisma.$disconnect(), closeSqlPools()]);
}
