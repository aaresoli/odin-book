#!/usr/bin/env node
// Reports the totals of a vitest coverage run. Information only: there is no threshold.
// Usage: node .github/scripts/coverage-summary.mjs <title> <path to coverage-summary.json>
import { readFileSync } from "node:fs";
import { report } from "./step-summary.mjs";

const [title, file] = process.argv.slice(2);
const { total } = JSON.parse(readFileSync(file, "utf8"));
const rows = ["statements", "branches", "functions", "lines"].map(
  (metric) => `| ${metric} | ${total[metric].pct}% | ${total[metric].covered} / ${total[metric].total} |`,
);
report([`### ${title}`, "", "| Metric | Covered | Count |", "| --- | ---: | ---: |", ...rows].join("\n"));
