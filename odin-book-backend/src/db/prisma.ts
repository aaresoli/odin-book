import { PrismaClient } from "@prisma/client";

const globalForPrisma = globalThis as unknown as { prisma?: PrismaClient };

/**
 * `DATABASE_URL` with an explicit pool size. Prisma's own default is 2 × CPUs + 1: three
 * connections on a one-CPU machine, where concurrent writes mostly wait for each other. A
 * `connection_limit` already in the URL wins. Reads `process.env` because scripts import this
 * module without the API's other settings; `config/env.ts` validates the size at boot.
 */
export const prismaDatasourceUrl = (source: NodeJS.ProcessEnv = process.env): string | undefined => {
  const url = source.DATABASE_URL;
  if (!url || /[?&]connection_limit=/.test(url)) return url;
  return `${url}${url.includes("?") ? "&" : "?"}connection_limit=${source.DB_WRITE_POOL_SIZE || 10}`;
};

const prisma =
  globalForPrisma.prisma ??
  new PrismaClient({
    datasourceUrl: prismaDatasourceUrl(),
    log: process.env.NODE_ENV === "development" ? ["warn", "error"] : ["error"],
  });

if (process.env.NODE_ENV !== "production") {
  globalForPrisma.prisma = prisma;
}

export default prisma;
