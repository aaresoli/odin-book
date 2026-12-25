#!/usr/bin/env node
/**
 * One cold page load on the bench phone profile, printing every resource's start/end (ms since
 * navigation) and when the ready selector appeared: shows the critical path.
 *   WEB_URL=… TOKEN=… node bench/trace-web.mjs /home 'article'
 */
import { createRequire } from "node:module";
import path from "node:path";
import { fileURLToPath } from "node:url";

const here = path.dirname(fileURLToPath(import.meta.url));
const { chromium } = createRequire(path.join(here, "../e2e/package.json"))("@playwright/test");
const WEB = process.env.WEB_URL ?? "http://127.0.0.1:4173";
const [route = "/home", ready = "article"] = process.argv.slice(2);

const browser = await chromium.launch();
const context = await browser.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 2 });
await context.addInitScript(
  ([key, token, sel]) => {
    localStorage.setItem(key, token);
    window.__ready = null;
    new MutationObserver(() => {
      if (window.__ready === null && document.querySelector(sel)) window.__ready = performance.now();
    }).observe(document, { childList: true, subtree: true });
  },
  [process.env.TOKEN_KEY ?? "odin_book_token", process.env.TOKEN, ready],
);
const page = await context.newPage();
page.on("console", (m) => m.type() === "error" && console.error("console:", m.text()));
page.on("pageerror", (e) => console.error("pageerror:", e.message));
const cdp = await context.newCDPSession(page);
await cdp.send("Network.enable");
await cdp.send("Network.setBlockedURLs", { urls: ["*images.unsplash.com*", "*res.cloudinary.com*"] });
await cdp.send("Network.emulateNetworkConditions", {
  offline: false,
  latency: 40,
  downloadThroughput: (12 * 1024 * 1024) / 8,
  uploadThroughput: (4 * 1024 * 1024) / 8,
});
await cdp.send("Emulation.setCPUThrottlingRate", { rate: 4 });
await page.goto(WEB + route, { waitUntil: "commit" });
await page.waitForFunction(() => window.__ready !== null, null, { timeout: 30_000 });
await page.waitForTimeout(1000);
const out = await page.evaluate(() => ({
  ready: window.__ready,
  fcp: performance.getEntriesByName("first-contentful-paint")[0]?.startTime,
  nav: performance.getEntriesByType("navigation")[0].responseEnd,
  res: performance.getEntriesByType("resource").map((r) => ({
    name: r.name.replace(location.origin, "").replace(/^http:\/\/127\.0\.0\.1:\d+/, ""),
    start: r.startTime,
    end: r.responseEnd,
    size: r.transferSize,
  })),
}));
await browser.close();
console.log(`document ${out.nav.toFixed(0)}  fcp ${out.fcp?.toFixed(0)}  READY ${out.ready.toFixed(0)}`);
for (const r of out.res.sort((a, b) => a.start - b.start)) {
  console.log(
    `${r.start.toFixed(0).padStart(5)} → ${r.end.toFixed(0).padStart(5)}  ${String(r.size).padStart(7)}  ${r.name.slice(0, 90)}`,
  );
}
