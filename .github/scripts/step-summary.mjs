import { appendFileSync } from "node:fs";

/** Prints Markdown to the log and, in GitHub Actions, to the job's summary page. */
export function report(markdown) {
  console.log(markdown);
  if (process.env.GITHUB_STEP_SUMMARY) appendFileSync(process.env.GITHUB_STEP_SUMMARY, `${markdown}\n\n`);
}
