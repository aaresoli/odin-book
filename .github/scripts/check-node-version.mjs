#!/usr/bin/env node
// Fails when a Dockerfile's Node base image and .nvmrc (local development and CI) are on different minor versions.
// Usage: node .github/scripts/check-node-version.mjs
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";

const root = fileURLToPath(new URL("../../", import.meta.url));
const read = (p) => readFileSync(root + p, "utf8");
const minor = (version) => version.split(".").slice(0, 2).join(".");

const expected = minor(read(".nvmrc").trim().replace(/^v/, ""));
const errors = [];
for (const file of ["odin-book-backend/Dockerfile", "odin-book-frontend/Dockerfile"]) {
  const versions = [...read(file).matchAll(/^FROM (?:--\S+ )*node:([\d.]+)/gm)].map((m) => m[1]);
  if (!versions.length) errors.push(`${file}: no "FROM node:<version>" line found`);
  for (const version of versions) {
    if (minor(version) !== expected) errors.push(`${file}: node:${version}, but .nvmrc is on ${expected}`);
  }
}

if (errors.length) {
  console.error(errors.join("\n"));
  console.error("\nUpdate .nvmrc, both Dockerfiles and CONTRIBUTING.md together.");
  process.exit(1);
}
console.log(`Node OK: .nvmrc and both Dockerfiles use ${expected}`);
