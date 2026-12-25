#!/usr/bin/env node
/**
 * Page-load benchmark (Playwright + Chrome DevTools Protocol) on a throttled "fast 4G phone":
 * 40 ms RTT, 12 Mbps down, 4× CPU slowdown. For each scenario it records the time until the
 * page shows real content, FCP/LCP, total long-task blocking time, and every request the page
 * made (bytes on the wire by type, API calls, CORS preflights).
 *
 *   node bench/web-bench.mjs <label>     (see bench/run-web.sh)
 *
 * Env: WEB_URL (default http://127.0.0.1:4173), TOKEN (a session JWT), TOKEN_KEY, RUNS (default 5),
 * SCENARIO (optional exact name, for a focused comparison).
 */
import { mkdirSync, writeFileSync } from "node:fs";
import { createRequire } from "node:module";
import path from "node:path";
import { fileURLToPath } from "node:url";

const here = path.dirname(fileURLToPath(import.meta.url));
const require = createRequire(path.join(here, "../e2e/package.json"));
const { chromium } = require("@playwright/test");

const label = process.argv[2] ?? "run";
const WEB = process.env.WEB_URL ?? "http://127.0.0.1:4173";
const TOKEN = process.env.TOKEN;
const TOKEN_KEY = process.env.TOKEN_KEY ?? "odin_book_token";
const RUNS = Number(process.env.RUNS ?? 5);
const POST_PATH = process.env.POST_PATH; // /:handle/status/:id

const NETWORK = {
  offline: false,
  latency: 40,
  downloadThroughput: (12 * 1024 * 1024) / 8,
  uploadThroughput: (4 * 1024 * 1024) / 8,
};
const CPU_RATE = 4;

const median = (xs) => {
  const s = [...xs].sort((a, b) => a - b);
  return s.length ? s[Math.floor(s.length / 2)] : null;
};

const kindOf = (r) => {
  if (r.method === "OPTIONS") return "preflight";
  if (r.url.includes("/api/")) return "api";
  if (/\.js(\?|$)/.test(r.url)) return "js";
  if (/\.css(\?|$)/.test(r.url)) return "css";
  if (/\.woff2?(\?|$)/.test(r.url)) return "font";
  if (/images\.unsplash|res\.cloudinary|\.(png|jpe?g|webp|avif|svg|ico)(\?|$)/.test(r.url)) return "image";
  if (r.type === "Document") return "document";
  return "other";
};

async function measure(browser, { name, url, ready, warm = false, action, thread = false }) {
  const context = await browser.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 2 });
  await context.addInitScript(
    ([key, token, readySel, trackThread]) => {
      try {
        localStorage.setItem(key, token);
      } catch {}
      // Exact time (ms since navigation start) the ready selector first appears.
      window.__ready = { sel: readySel, at: null };
      if (trackThread) window.__threadReady = null;
      const check = () => {
        if (
          window.__ready.at === null &&
          window.__ready.sel &&
          (!window.__ready.leave || location.pathname !== window.__ready.leave) &&
          document.querySelector(window.__ready.sel)
        ) {
          window.__ready.at = performance.now();
        }
        if (
          trackThread &&
          window.__threadReady === null &&
          document.querySelector('main textarea[placeholder="Write a reply…"]') &&
          document.querySelectorAll("main article").length >= 2
        ) {
          window.__threadReady = performance.now();
        }
      };
      new MutationObserver(check).observe(document, { childList: true, subtree: true, attributes: true });
      // Long tasks + LCP observers, registered before any app code runs.
      window.__perf = { longTasks: [], lcp: 0 };
      new PerformanceObserver((list) => {
        for (const e of list.getEntries()) window.__perf.longTasks.push({ start: e.startTime, duration: e.duration });
      }).observe({ type: "longtask", buffered: true });
      new PerformanceObserver((list) => {
        for (const e of list.getEntries()) window.__perf.lcp = e.startTime;
      }).observe({ type: "largest-contentful-paint", buffered: true });
    },
    [TOKEN_KEY, TOKEN, ready, thread],
  );
  const page = await context.newPage();
  const cdp = await context.newCDPSession(page);
  await cdp.send("Network.enable");
  // Images are third-party (Unsplash/Cloudinary): block them so runs don't depend on the
  // internet. (CDP blocking keeps the HTTP cache on; Playwright's route() would disable it.)
  await cdp.send("Network.setBlockedURLs", { urls: ["*images.unsplash.com*", "*res.cloudinary.com*"] });
  await cdp.send("Network.setCacheDisabled", { cacheDisabled: false });

  if (warm) {
    await page.goto(url);
    await page.waitForSelector(ready, { timeout: 30_000 });
    await page.waitForTimeout(500);
  }

  await cdp.send("Network.emulateNetworkConditions", NETWORK);
  await cdp.send("Emulation.setCPUThrottlingRate", { rate: CPU_RATE });

  const requests = new Map();
  cdp.on("Network.requestWillBeSent", (e) =>
    requests.set(e.requestId, { url: e.request.url, method: e.request.method, type: e.type, bytes: 0, cached: false }),
  );
  cdp.on("Network.requestServedFromCache", (e) => {
    const r = requests.get(e.requestId);
    if (r) r.cached = true;
  });
  cdp.on("Network.responseReceived", (e) => {
    const r = requests.get(e.requestId);
    if (r && e.response.fromDiskCache) r.cached = true;
  });
  cdp.on("Network.loadingFinished", (e) => {
    const r = requests.get(e.requestId);
    if (r) r.bytes = e.encodedDataLength;
  });

  let readyMs;
  if (action) {
    readyMs = await action(page);
  } else {
    await page.goto(url, { waitUntil: "commit" });
    await page.waitForFunction(() => window.__ready.at !== null, null, { timeout: 30_000 });
    readyMs = Math.round(await page.evaluate(() => window.__ready.at));
  }
  let threadReadyMs;
  if (thread) {
    await page.waitForFunction(() => window.__threadReady !== null, null, { timeout: 30_000 });
    threadReadyMs = Math.round(await page.evaluate(() => window.__threadReady));
  }
  await page.waitForTimeout(1500); // let trailing requests (sidebar, realtime) land
  const perf = await page.evaluate((isNavigation) => {
    const fcp = performance.getEntriesByName("first-contentful-paint")[0]?.startTime ?? null;
    const since = isNavigation ? window.__ready.t0 : 0;
    const tbt = window.__perf.longTasks.reduce(
      (sum, { start, duration }) => sum + (start >= since ? Math.max(0, duration - 50) : 0),
      0,
    );
    return { fcp: isNavigation ? null : fcp, lcp: isNavigation ? null : window.__perf.lcp, tbt };
  }, Boolean(action));
  await context.close();

  const list = [...requests.values()].filter(
    (r) => !r.url.startsWith("data:") && !/images\.unsplash|res\.cloudinary/.test(r.url),
  );
  const byKind = {};
  for (const r of list) {
    const k = kindOf(r);
    byKind[k] ??= { count: 0, bytes: 0 };
    byKind[k].count++;
    byKind[k].bytes += r.bytes;
  }
  return {
    name,
    readyMs,
    ...(thread ? { threadReadyMs } : {}),
    ...perf,
    requests: list.length,
    bytes: list.reduce((a, r) => a + r.bytes, 0),
    byKind,
  };
}

const scenarios = [
  { name: "home cold", url: `${WEB}/home`, ready: "article" },
  { name: "home cold via /", url: `${WEB}/`, ready: "article" },
  { name: "home warm (repeat visit)", url: `${WEB}/home`, ready: "article", warm: true },
  ...(POST_PATH ? [{ name: "post cold", url: `${WEB}${POST_PATH}`, ready: "article", thread: true }] : []),
  { name: "profile cold", url: `${WEB}/maya_codes`, ready: "article" },
  { name: "notifications cold", url: `${WEB}/notifications`, ready: "main li, main article, [data-notification]" },
  {
    name: "spa nav home→profile",
    url: `${WEB}/home`,
    ready: "article",
    warm: true,
    action: async (page) => {
      const link = page.locator('main article a[href^="/"]:not([href*="/status/"]):not([href^="/tag/"])').first();
      const sel = 'main [role="tabpanel"] article';
      await page.evaluate((s) => {
        // Ready = the profile's tab panel shows posts after leaving /home (the home timeline has a
        // tab panel with articles too, so without `leave` it would match immediately).
        window.__ready = { sel: s, at: null, t0: null, leave: location.pathname };
        document.addEventListener("click", () => (window.__ready.t0 = performance.now()), {
          capture: true,
          once: true,
        });
      }, sel);
      await link.click();
      await page.waitForFunction(() => window.__ready.at !== null, null, { timeout: 30_000 });
      return Math.round(await page.evaluate(() => window.__ready.at - window.__ready.t0));
    },
  },
];

const out = [];
const selected = process.env.SCENARIO ? scenarios.filter((s) => s.name === process.env.SCENARIO) : scenarios;
if (!selected.length || !Number.isInteger(RUNS) || RUNS <= 0) throw new Error("Invalid SCENARIO or RUNS");
const browser = await chromium.launch();
try {
  for (const s of selected) {
    const runs = [];
    for (let i = 0; i < RUNS; i++) {
      try {
        runs.push(await measure(browser, s));
      } catch (error) {
        throw new Error(`${s.name} run ${i + 1} failed`, { cause: error });
      }
    }
    const pick = (k) => median(runs.map((r) => r[k]));
    const kinds = new Set(runs.flatMap((run) => Object.keys(run.byKind)));
    const byKind = Object.fromEntries(
      [...kinds].map((kind) => [
        kind,
        {
          count: median(runs.map((run) => run.byKind[kind]?.count ?? 0)),
          bytes: median(runs.map((run) => run.byKind[kind]?.bytes ?? 0)),
        },
      ]),
    );
    out.push({
      name: s.name,
      readyMs: pick("readyMs"),
      ...(s.thread ? { threadReadyMs: pick("threadReadyMs") } : {}),
      fcp: pick("fcp") === null ? null : Math.round(pick("fcp")),
      lcp: pick("lcp") === null ? null : Math.round(pick("lcp")),
      tbt: Math.round(pick("tbt")),
      requests: pick("requests"),
      bytes: pick("bytes"),
      byKind,
    });
  }
} finally {
  await browser.close();
}

mkdirSync(path.join(here, "results"), { recursive: true });
const summary = {
  label,
  at: new Date().toISOString(),
  network: NETWORK,
  cpuRate: CPU_RATE,
  sameOrigin: process.env.SAME_ORIGIN === "1",
  runs: RUNS,
  scenarios: out,
};
writeFileSync(path.join(here, "results", `web-${label}.json`), JSON.stringify(summary, null, 2) + "\n");
console.table(
  out.map((r) => ({
    scenario: r.name,
    ready: r.readyMs,
    threadReady: r.threadReadyMs,
    fcp: r.fcp,
    lcp: r.lcp,
    tbt: r.tbt,
    reqs: r.requests,
    KB: Math.round(r.bytes / 1024),
    jsKB: Math.round((r.byKind.js?.bytes ?? 0) / 1024),
    js: r.byKind.js?.count ?? 0,
    api: r.byKind.api?.count ?? 0,
    preflight: r.byKind.preflight?.count ?? 0,
  })),
);
