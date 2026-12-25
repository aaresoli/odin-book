#!/usr/bin/env node
// Keeps the two copies of the SPA's security headers in sync:
//   odin-book-frontend/nginx/security-headers.conf.template (Docker/nginx; API origin from env)
//   odin-book-frontend/vercel.json                          (Vercel; API origin is a literal)
// and checks that vercel.json's connect-src allows the production API origin.
//
// Expected API origin: $VERCEL_API_ORIGIN, else the origin of $VITE_API_URL when it is https,
// else https://<app>.fly.dev from fly.toml.
// Usage: node .github/scripts/check-csp.mjs
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";

const root = fileURLToPath(new URL("../../", import.meta.url));
const read = (p) => readFileSync(root + p, "utf8");

function expectedOrigin() {
  if (process.env.VERCEL_API_ORIGIN) return new URL(process.env.VERCEL_API_ORIGIN).origin;
  const vite = process.env.VITE_API_URL;
  if (vite && vite.startsWith("https://")) return new URL(vite).origin;
  const app = /^app\s*=\s*"([^"]+)"/m.exec(read("fly.toml"))?.[1];
  if (!app) throw new Error("fly.toml has no app name");
  return `https://${app}.fly.dev`;
}

const origin = expectedOrigin();
const template = read("odin-book-frontend/nginx/security-headers.conf.template");
const nginx = Object.fromEntries(
  [...template.matchAll(/^add_header (\S+) "([^"]*)" always;$/gm)].map((m) => [m[1], m[2]]),
);
nginx["Content-Security-Policy"] = nginx["Content-Security-Policy"]
  .replace("${API_ORIGIN}", origin)
  .replace("${CSP_UPGRADE}", "; upgrade-insecure-requests");

const vercel = JSON.parse(read("odin-book-frontend/vercel.json"));
const global = vercel.headers.find((h) => h.source === "/(.*)");
const vercelHeaders = Object.fromEntries(global.headers.map((h) => [h.key, h.value]));

const errors = [];
for (const [key, value] of Object.entries(nginx)) {
  if (vercelHeaders[key] !== value) {
    errors.push(`${key} differs:\n  nginx : ${value}\n  vercel: ${vercelHeaders[key] ?? "(missing)"}`);
  }
}
const connect = /connect-src ([^;]*)/.exec(vercelHeaders["Content-Security-Policy"] ?? "")?.[1] ?? "";
if (!connect.split(/\s+/).includes(origin)) {
  errors.push(`vercel.json connect-src does not allow the API origin ${origin}`);
}

if (errors.length) {
  console.error(errors.join("\n\n"));
  console.error("\nUpdate both files (see docs/deployment.md → Content-Security-Policy).");
  process.exit(1);
}
console.log(`CSP OK: nginx template and vercel.json agree; API origin ${origin}`);
