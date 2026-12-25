#!/usr/bin/env node
/**
 * API benchmark: per-endpoint latency (p50/p95/p99), bytes on the wire (compressed body +
 * headers) and Postgres statements per request (pg_stat_statements), then a mixed-workload
 * throughput run. Results go to bench/results/api-<label>.json.
 *
 *   node bench/api-bench.mjs <label>     (see bench/run-api.sh, which starts everything)
 *
 * Env: API_URL (default http://127.0.0.1:3100), JWT_SECRET, ITER (default 150).
 */
import { execFileSync } from "node:child_process";
import { mkdirSync, writeFileSync } from "node:fs";
import http from "node:http";
import { createRequire } from "node:module";
import path from "node:path";
import { fileURLToPath } from "node:url";

const here = path.dirname(fileURLToPath(import.meta.url));
const require = createRequire(path.join(here, "../odin-book-backend/package.json"));
const jwt = require("jsonwebtoken");

const label = process.argv[2] ?? "run";
const API = new URL(process.env.API_URL ?? "http://127.0.0.1:3100");
const SECRET = process.env.JWT_SECRET;
const ITER = Number(process.env.ITER ?? 150);
const WARMUP = 15;
const agent = new http.Agent({ keepAlive: true, maxSockets: 64 });

const psql = (sql) =>
  execFileSync(
    "docker",
    [
      "exec",
      "odin-book-bench-postgres",
      "psql",
      "-U",
      "odin_book",
      "-d",
      "odin_book_bench",
      "-At",
      "-F",
      "\t",
      "-c",
      sql,
    ],
    { encoding: "utf8" },
  ).trim();

// ---- Fixtures ------------------------------------------------------------------------------
const viewers = psql(
  `SELECT id, "tokenVersion", handler FROM "User" WHERE handler NOT LIKE 'bench\\_%' AND NOT "isDemo" ORDER BY handler`,
)
  .split("\n")
  .map((line) => {
    const [id, tv, handler] = line.split("\t");
    return {
      id,
      handler,
      token: jwt.sign({ tv: Number(tv) }, SECRET, {
        algorithm: "HS256",
        subject: id,
        issuer: "odin-book",
        audience: "odin-book-web",
        expiresIn: "1h",
      }),
    };
  });
const main = viewers.find((v) => v.handler === "maya_codes");
const popularPost = psql(
  `SELECT id FROM "Post" WHERE "parentId" IS NULL AND "deletedAt" IS NULL ORDER BY "replyCount" DESC, id LIMIT 1`,
);
const quotePost = psql(`SELECT id FROM "Post" WHERE "quotedPostId" IS NOT NULL ORDER BY "createdAt" DESC LIMIT 1`);
const dmPeer = psql(
  `SELECT "senderId" FROM "Message" WHERE "recipientId" = '${main.id}' GROUP BY 1 ORDER BY count(*) DESC LIMIT 1`,
);
const benchHandle = psql(`SELECT handler FROM "User" WHERE handler LIKE 'bench\\_%' ORDER BY handler LIMIT 1`);

// ---- HTTP ----------------------------------------------------------------------------------
let ipCounter = 1;
const request = (method, pathname, { token = main.token, body } = {}) =>
  new Promise((resolve, reject) => {
    const payload = body ? JSON.stringify(body) : undefined;
    const ip = `10.${(ipCounter >> 16) & 255}.${(ipCounter >> 8) & 255}.${ipCounter++ & 255}`;
    const start = process.hrtime.bigint();
    const req = http.request(
      {
        host: API.hostname,
        port: API.port,
        method,
        path: pathname,
        agent,
        headers: {
          Authorization: `Bearer ${token}`,
          "Accept-Encoding": "gzip, deflate, br",
          Accept: "application/json",
          Origin: "http://localhost:4173",
          "X-Forwarded-For": ip,
          ...(payload ? { "Content-Type": "application/json", "Content-Length": Buffer.byteLength(payload) } : {}),
        },
      },
      (res) => {
        let bytes = 0;
        res.on("data", (chunk) => (bytes += chunk.length));
        res.on("end", () => {
          const ms = Number(process.hrtime.bigint() - start) / 1e6;
          const headerBytes = res.rawHeaders.reduce((n, h) => n + h.length + 2, 0) + 17;
          if (res.statusCode !== 200) {
            reject(new Error(`${method} ${pathname} returned HTTP ${res.statusCode}`));
            return;
          }
          resolve({ status: res.statusCode, ms, bytes, headerBytes });
        });
        res.on("error", reject);
      },
    );
    req.on("error", reject);
    if (payload) req.write(payload);
    req.end();
  });

const pct = (sorted, p) => sorted[Math.min(sorted.length - 1, Math.floor((p / 100) * sorted.length))];
const round = (n, d = 2) => Math.round(n * 10 ** d) / 10 ** d;

const resetStatements = () => psql("SELECT pg_stat_statements_reset()");
const countStatements = () =>
  Number(
    psql(
      `SELECT coalesce(sum(calls),0) FROM pg_stat_statements WHERE query NOT ILIKE '%pg_stat_statements%' AND dbid = (SELECT oid FROM pg_database WHERE datname = 'odin_book_bench')`,
    ),
  );

// ---- Scenarios -----------------------------------------------------------------------------
let feedCursor = null;
let likeToggle = false;
const rotating = (() => {
  let i = 0;
  return () => viewers[i++ % viewers.length].token;
})();

const scenarios = [
  { name: "auth/me", run: () => request("GET", "/api/auth/me") },
  { name: "feed for-you p1", run: () => request("GET", "/api/post?feedType=for-you") },
  {
    name: "feed for-you p2",
    run: () => request("GET", `/api/post?feedType=for-you&cursor=${encodeURIComponent(feedCursor)}`),
  },
  { name: "feed following p1", run: () => request("GET", "/api/post?feedType=following") },
  { name: "post detail", run: () => request("GET", `/api/post/${popularPost}`) },
  { name: "post replies", run: () => request("GET", `/api/post/${popularPost}/replies`) },
  { name: "quote post detail", run: () => request("GET", `/api/post/${quotePost}`) },
  { name: "profile user", run: () => request("GET", "/api/user/maya_codes") },
  { name: "profile posts tab", run: () => request("GET", "/api/post/user/maya_codes?tab=posts") },
  { name: "profile media tab", run: () => request("GET", `/api/post/user/${benchHandle}?tab=media`) },
  { name: "profile likes tab", run: () => request("GET", "/api/post/user/maya_codes?tab=likes") },
  { name: "followers list", run: () => request("GET", "/api/user/maya_codes/followers") },
  { name: "trends", run: () => request("GET", "/api/post/trends") },
  { name: "suggested users", run: () => request("GET", "/api/user/suggested?limit=3") },
  { name: "notifications", run: () => request("GET", "/api/user/notifications") },
  { name: "notif unread-count", run: () => request("GET", "/api/user/notifications/unread-count") },
  { name: "conversations", run: () => request("GET", "/api/messages/conversations") },
  { name: "dm unread-count", run: () => request("GET", "/api/messages/unread-count") },
  { name: "dm thread", run: () => request("GET", `/api/messages/${dmPeer}`) },
  { name: "bookmarks", run: () => request("GET", "/api/post/bookmarks") },
  { name: "hashtag feed", run: () => request("GET", "/api/post/tag/webdev") },
  { name: "post search", run: () => request("GET", "/api/post/search?query=compiler", { token: rotating() }) },
  { name: "user search", run: () => request("GET", "/api/user/search?query=bench_12", { token: rotating() }) },
  {
    name: "like toggle",
    run: () => {
      likeToggle = !likeToggle;
      return request(likeToggle ? "PUT" : "DELETE", `/api/post/${popularPost}/like`, { token: rotating() });
    },
  },
];

// The SPA's home-page boot burst (fired in parallel on first load).
const homeBurst = () =>
  Promise.all([
    request("GET", "/api/auth/me"),
    request("GET", "/api/post?feedType=for-you"),
    request("GET", "/api/post/trends"),
    request("GET", "/api/user/suggested?limit=3"),
    request("GET", "/api/user/notifications/unread-count"),
    request("GET", "/api/messages/unread-count"),
  ]);

// ---- Run -----------------------------------------------------------------------------------
await request("GET", "/api/post?feedType=for-you");
feedCursor = await new Promise((resolve) =>
  http.get(
    {
      host: API.hostname,
      port: API.port,
      path: "/api/post?feedType=for-you",
      agent,
      headers: { Authorization: `Bearer ${main.token}` },
    },
    (res) => {
      let s = "";
      res.on("data", (c) => (s += c));
      res.on("end", () => resolve(JSON.parse(s).nextCursor));
    },
  ),
);
if (!feedCursor) throw new Error("Expected a second page of feed results");

const results = [];
for (const scenario of scenarios) {
  for (let i = 0; i < WARMUP; i++) await scenario.run();
  resetStatements();
  const samples = [];
  for (let i = 0; i < ITER; i++) samples.push(await scenario.run());
  const statements = countStatements();
  const ms = samples.map((s) => s.ms).sort((a, b) => a - b);
  results.push({
    name: scenario.name,
    p50: round(pct(ms, 50)),
    p95: round(pct(ms, 95)),
    p99: round(pct(ms, 99)),
    mean: round(ms.reduce((a, b) => a + b, 0) / ms.length),
    bodyBytes: Math.round(samples.reduce((a, s) => a + s.bytes, 0) / samples.length),
    headerBytes: Math.round(samples.reduce((a, s) => a + s.headerBytes, 0) / samples.length),
    queries: round(statements / ITER, 1),
  });
}

// Home burst: wall time for the parallel boot requests.
const burst = [];
for (let i = 0; i < 10; i++) await homeBurst();
for (let i = 0; i < 60; i++) {
  const t = process.hrtime.bigint();
  const res = await homeBurst();
  burst.push({
    ms: Number(process.hrtime.bigint() - t) / 1e6,
    bytes: res.reduce((a, r) => a + r.bytes + r.headerBytes, 0),
  });
}
const burstMs = burst.map((b) => b.ms).sort((a, b) => a - b);

// Throughput: 32 concurrent clients on the read mix for 8 s.
const mix = scenarios.filter((s) => !["like toggle", "post search", "user search"].includes(s.name));
const DURATION = 8_000;
const deadline = Date.now() + DURATION;
const loadMs = [];
await Promise.all(
  Array.from({ length: 32 }, async (_, w) => {
    let i = w;
    while (Date.now() < deadline) {
      const r = await mix[i++ % mix.length].run();
      loadMs.push(r.ms);
    }
  }),
);
loadMs.sort((a, b) => a - b);

const summary = {
  label,
  at: new Date().toISOString(),
  iterations: ITER,
  dbDelayMsEachWay: Number(process.env.DB_DELAY ?? 1),
  redisDelayMsEachWay: Number(process.env.REDIS_DELAY ?? 0.5),
  endpoints: results,
  totals: {
    sumP50: round(results.reduce((a, r) => a + r.p50, 0)),
    sumP95: round(results.reduce((a, r) => a + r.p95, 0)),
    sumBodyBytes: results.reduce((a, r) => a + r.bodyBytes, 0),
    sumHeaderBytes: results.reduce((a, r) => a + r.headerBytes, 0),
    sumQueries: round(
      results.reduce((a, r) => a + r.queries, 0),
      1,
    ),
  },
  homeBurst: {
    p50: round(pct(burstMs, 50)),
    p95: round(pct(burstMs, 95)),
    bytes: Math.round(burst.reduce((a, b) => a + b.bytes, 0) / burst.length),
  },
  load: {
    concurrency: 32,
    rps: round(loadMs.length / (DURATION / 1000), 0),
    p50: round(pct(loadMs, 50)),
    p99: round(pct(loadMs, 99)),
  },
};

mkdirSync(path.join(here, "results"), { recursive: true });
writeFileSync(path.join(here, "results", `api-${label}.json`), JSON.stringify(summary, null, 2) + "\n");

console.table(
  results.map((r) => ({
    endpoint: r.name,
    p50: r.p50,
    p95: r.p95,
    p99: r.p99,
    body: r.bodyBytes,
    hdr: r.headerBytes,
    queries: r.queries,
  })),
);
console.log("totals", summary.totals);
console.log("home burst", summary.homeBurst);
console.log("load", summary.load);
agent.destroy();
