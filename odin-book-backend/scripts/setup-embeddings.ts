import "dotenv/config";
import prisma from "../src/db/prisma.js";
import { ensureSemanticSearchSchema } from "../src/modules/posts/services/semantic/schema.js";

/**
 * Idempotently creates the optional `odin_semantic` schema when pgvector is available.
 * Safe on plain Postgres (prints notice and exits 0 without error).
 */
const describeTarget = (): string => {
  try {
    const url = new URL(process.env.DATABASE_URL ?? "");
    return `${url.hostname}:${url.port || "5432"}${url.pathname}`;
  } catch {
    return "(DATABASE_URL not set or invalid)";
  }
};

const main = async () => {
  console.log(`Semantic schema setup target: ${describeTarget()}`);
  const result = await ensureSemanticSearchSchema(prisma);
  if (result.available) {
    console.log("odin_semantic schema is ready.");
  } else {
    console.log(`Skipped odin_semantic setup: ${result.reason}`);
  }
};

main()
  .catch((error: unknown) => {
    console.error("Failed to set up semantic search schema:", error);
    process.exitCode = 1;
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
