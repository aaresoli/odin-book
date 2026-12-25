#!/usr/bin/env node
/**
 * Serves the SPA build the way production does (odin-book-frontend/nginx.conf): SPA fallback,
 * immutable caching for /assets, `no-cache` for the shell, on-the-fly gzip for text (or a
 * precompressed `.br`/`.gz` sibling when one exists, like nginx `gzip_static`/`brotli_static`),
 * and an optional same-origin `/api` reverse proxy (PROXY_API=http://127.0.0.1:3100).
 *
 *   node bench/static-server.mjs <distDir> <port>
 */
import { createReadStream, existsSync, readFileSync, statSync } from "node:fs";
import http from "node:http";
import path from "node:path";
import zlib from "node:zlib";

const [distArg, portArg] = process.argv.slice(2);
const dist = path.resolve(distArg);
const port = Number(portArg ?? 4173);
const proxy = process.env.PROXY_API ? new URL(process.env.PROXY_API) : null;
const agent = new http.Agent({ keepAlive: true, maxSockets: 256 });

const TYPES = {
  ".html": "text/html; charset=utf-8",
  ".js": "application/javascript",
  ".css": "text/css",
  ".json": "application/json",
  ".svg": "image/svg+xml",
  ".png": "image/png",
  ".ico": "image/x-icon",
  ".woff2": "font/woff2",
  ".webmanifest": "application/manifest+json",
};
const COMPRESSIBLE = new Set([".html", ".js", ".css", ".json", ".svg", ".webmanifest"]);

http
  .createServer((req, res) => {
    const url = new URL(req.url, "http://x");
    if (proxy && (url.pathname.startsWith("/api/") || url.pathname === "/api")) {
      const upstream = http.request(
        {
          host: proxy.hostname,
          port: proxy.port,
          method: req.method,
          path: req.url,
          agent,
          headers: { ...req.headers, host: proxy.host, "x-forwarded-for": req.socket.remoteAddress },
        },
        (up) => {
          res.writeHead(up.statusCode, up.headers);
          up.pipe(res);
        },
      );
      upstream.on("error", () => {
        res.writeHead(502);
        res.end();
      });
      req.pipe(upstream);
      return;
    }

    let file = path.join(dist, decodeURIComponent(url.pathname));
    if (!file.startsWith(dist)) file = path.join(dist, "index.html");
    let isFile = existsSync(file) && statSync(file).isFile();
    if (!isFile) {
      if (url.pathname.startsWith("/assets/")) {
        res.writeHead(404);
        res.end();
        return;
      }
      file = path.join(dist, "index.html");
      isFile = true;
    }
    const ext = path.extname(file);
    const headers = {
      "Content-Type": TYPES[ext] ?? "application/octet-stream",
      "Cache-Control": url.pathname.startsWith("/assets/") ? "public, max-age=31536000, immutable" : "no-cache",
    };
    const accept = String(req.headers["accept-encoding"] ?? "");
    if (COMPRESSIBLE.has(ext)) {
      headers.Vary = "Accept-Encoding";
      if (/\bbr\b/.test(accept) && existsSync(file + ".br")) {
        res.writeHead(200, { ...headers, "Content-Encoding": "br" });
        createReadStream(file + ".br").pipe(res);
        return;
      }
      if (/\bgzip\b/.test(accept)) {
        if (existsSync(file + ".gz")) {
          res.writeHead(200, { ...headers, "Content-Encoding": "gzip" });
          createReadStream(file + ".gz").pipe(res);
          return;
        }
        const body = readFileSync(file);
        if (body.length >= 1024) {
          res.writeHead(200, { ...headers, "Content-Encoding": "gzip" });
          res.end(zlib.gzipSync(body, { level: 1 })); // nginx default gzip_comp_level
          return;
        }
      }
    }
    res.writeHead(200, headers);
    createReadStream(file).pipe(res);
  })
  .listen(port, "127.0.0.1", () =>
    console.log(`static ${dist} on :${port}${proxy ? ` (+ /api -> ${proxy.host})` : ""}`),
  );
