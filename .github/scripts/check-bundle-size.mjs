#!/usr/bin/env node
// Fails when the files every page downloads first are over budget: the scripts, module preloads and
// stylesheets in the built index.html, plus whatever those scripts import statically.
// Also fails when one of them is a chunk that must stay lazy.
// Usage: node .github/scripts/check-bundle-size.mjs [dist directory]
import { readFileSync, readdirSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { brotliCompressSync } from "node:zlib";
import { report } from "./step-summary.mjs";

/** Brotli bytes, about 5% over the size when this was last set. Raise it only for a change that is worth the download. */
const BUDGET = 97_500;
/** Chunk names (vite.config.ts) that only load when their picker opens. */
const LAZY_CHUNKS = ["emoji", "giphy"];

const dist = path.resolve(process.argv[2] ?? fileURLToPath(new URL("../../odin-book-frontend/dist", import.meta.url)));
const read = (file) => readFileSync(path.join(dist, file));
const attribute = (tag, name) => new RegExp(`\\s${name}="([^"]*)"`).exec(tag)?.[1];

const files = new Set();
/** Adds a script or stylesheet and, for scripts, its static imports (`import("…")` is lazy and has a parenthesis). */
const add = (file) => {
  if (files.has(file)) return;
  files.add(file);
  if (!file.endsWith(".js")) return;
  for (const [, specifier] of read(file)
    .toString("utf8")
    .matchAll(/(?:\bimport|\bfrom)\s*["'](\.{1,2}\/[^"']+)["']/g)) {
    add(path.posix.join(path.posix.dirname(file), specifier));
  }
};

const html = read("index.html").toString("utf8");
for (const [tag] of html.matchAll(/<(?:script|link)\b[^>]*>/g)) {
  const url = tag.startsWith("<script")
    ? attribute(tag, "src")
    : /^(modulepreload|stylesheet)$/.test(attribute(tag, "rel") ?? "") && attribute(tag, "href");
  if (url) add(url.replace(/^\//, ""));
}

const sizes = [...files]
  .map((file) => ({ file, bytes: brotliCompressSync(read(file)).length }))
  .sort((a, b) => b.bytes - a.bytes);
const total = sizes.reduce((sum, { bytes }) => sum + bytes, 0);
const kb = (bytes) => `${(bytes / 1000).toFixed(1)} kB`;

report(
  [
    `### First-load bundle: ${kb(total)} of ${kb(BUDGET)} (brotli)`,
    "",
    "| File | Brotli |",
    "| --- | ---: |",
    ...sizes.map(({ file, bytes }) => `| ${path.posix.basename(file)} | ${kb(bytes)} |`),
  ].join("\n"),
);

const errors = [];
if (![...files].some((file) => file.endsWith(".js")) || ![...files].some((file) => file.endsWith(".css"))) {
  errors.push("index.html has no script or no stylesheet: is this a finished build?");
}
if (total > BUDGET) errors.push(`The first load is ${kb(total)}, over the budget of ${kb(BUDGET)}.`);
const assets = readdirSync(path.join(dist, "assets"));
for (const name of LAZY_CHUNKS) {
  const isChunk = (file) => file.startsWith(`${name}-`) && file.endsWith(".js");
  if (!assets.some(isChunk)) errors.push(`There is no "${name}" chunk any more: update LAZY_CHUNKS.`);
  const loaded = [...files].map((file) => path.posix.basename(file)).find(isChunk);
  if (loaded) errors.push(`${loaded} must load on demand, but every page downloads it.`);
}
if (errors.length) {
  console.error(`\n${errors.join("\n")}`);
  process.exit(1);
}
