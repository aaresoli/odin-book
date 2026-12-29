import { Prisma } from "@prisma/client";
import { afterEach, describe, expect, it, vi } from "vitest";
import { connectionString, prismaPoolSettings } from "../../src/db/connection.js";
import prisma from "../../src/db/prisma.js";
import { isStatementTimeout, rethrowSearchError, sql } from "../../src/db/sql.js";
import {
  isForeignKeyViolation,
  isRecordNotFound,
  isUniqueViolation,
  postgresErrorCode,
} from "../../src/lib/prismaErrors.js";
import { createTestUser } from "../helpers.js";

const failure = async (work: Promise<unknown>): Promise<unknown> => {
  try {
    await work;
  } catch (error) {
    return error;
  }
  throw new Error("expected a failure");
};

describe("database errors through the pg adapter", () => {
  it("names the field of a unique violation", async () => {
    const user = await createTestUser();
    const sameEmail = await failure(createTestUser({ email: user.email.toUpperCase() }));
    expect(isUniqueViolation(sameEmail)).toBe(true);
    expect(isUniqueViolation(sameEmail, "email")).toBe(true);
    expect(isUniqueViolation(sameEmail, "handler")).toBe(false);

    const sameHandle = await failure(createTestUser({ handler: user.handler }));
    expect(isUniqueViolation(sameHandle, "handler")).toBe(true);
    expect(isUniqueViolation(sameHandle, "email")).toBe(false);
  });

  it("recognizes missing records and foreign keys", async () => {
    expect(isRecordNotFound(await failure(prisma.user.delete({ where: { id: "missing" } })))).toBe(true);
    const orphan = prisma.post.create({ data: { authorId: "missing", content: "x" } });
    expect(isForeignKeyViolation(await failure(orphan))).toBe(true);
  });

  it("recognizes a statement timeout from Prisma and from the lean pools", async () => {
    const inPrisma = prisma.$transaction(async (tx) => {
      await tx.$executeRaw`SET LOCAL statement_timeout = 50`;
      await tx.$queryRaw`SELECT pg_sleep(5)::text`;
    });
    const inPool = sql(Prisma.sql`SELECT pg_sleep(5)::text`, { pool: "search" });
    const errors = await Promise.all([failure(inPrisma), failure(inPool)]);
    expect(errors.map(isStatementTimeout)).toEqual([true, true]);
    for (const error of errors) {
      expect(() => rethrowSearchError(error)).toThrow(expect.objectContaining({ status: 400 }));
    }

    const other = await failure(prisma.$queryRaw`SELECT 1 / 0`);
    expect(isStatementTimeout(other)).toBe(false);
    expect(() => rethrowSearchError(other)).toThrow(other);
  });

  it("reports the Postgres code of a deadlock", async () => {
    const [a, b] = await Promise.all([createTestUser(), createTestUser()]);
    // Each transaction locks its first row, waits until the other has too, then wants the other's row.
    let locked = 0;
    let release = () => {};
    const bothLocked = new Promise<void>((resolve) => (release = resolve));
    const touch = (tx: Prisma.TransactionClient, id: string) =>
      tx.$executeRaw`UPDATE "User" SET about = 'x' WHERE id = ${id}`;
    const cross = (first: string, second: string) =>
      prisma.$transaction(async (tx) => {
        await touch(tx, first);
        if (++locked === 2) release();
        await bothLocked;
        await touch(tx, second);
      });
    const results = await Promise.allSettled([cross(a.id, b.id), cross(b.id, a.id)]);
    const errors = results.flatMap((r) => (r.status === "rejected" ? [r.reason as unknown] : []));
    expect(errors.map(postgresErrorCode)).toEqual(["40P01"]);
  });
});

describe("timestamps", () => {
  // db/sql.ts replaces the timestamp parser of the `pg` package, which the adapter uses too.
  it.each([
    "2026-01-02T03:04:05.678Z",
    "2026-07-01T23:59:59.999Z",
    "1999-12-31T23:59:59.000Z",
    "2026-03-29T02:30:00.010Z",
  ])("round-trips %s the same way through every path", async (iso) => {
    const date = new Date(iso);
    const { id } = await createTestUser();
    const stored = Prisma.sql`SELECT "createdAt" FROM "User" WHERE id = ${id}`;
    const text = () => prisma.$queryRaw<{ t: string }[]>`SELECT "createdAt"::text AS t FROM "User" WHERE id = ${id}`;

    await prisma.$executeRaw`UPDATE "User" SET "createdAt" = ${date} WHERE id = ${id}`;
    const rawWrite = await text();
    await prisma.user.update({ where: { id }, data: { createdAt: date } });
    expect(await text()).toEqual(rawWrite);
    expect(new Date(`${rawWrite[0].t}Z`)).toEqual(date);

    expect((await prisma.user.findUniqueOrThrow({ where: { id } })).createdAt).toEqual(date);
    expect(await prisma.$queryRaw(stored)).toEqual([{ createdAt: date }]);
    expect(await sql(stored)).toEqual([{ createdAt: date }]);
    expect(await prisma.$transaction((tx) => sql(stored, { db: tx }))).toEqual([{ createdAt: date }]);
    expect(await prisma.user.count({ where: { id, createdAt: date } })).toBe(1);
  });
});

describe("pool settings", () => {
  afterEach(() => vi.unstubAllEnvs());
  const settings = (query: string) => {
    vi.stubEnv("DB_WRITE_POOL_SIZE", undefined);
    vi.stubEnv("DATABASE_URL", `postgresql://u:p@db:5432/app${query}`);
    return prismaPoolSettings();
  };

  it("has explicit defaults", () => {
    expect(settings("")).toMatchObject({ schema: "public", pool: { max: 10, connectionTimeoutMillis: 10_000 } });
  });

  it("honours the options Prisma used to read from the URL", () => {
    const { schema, pool } = settings("?schema=social&connection_limit=3&pool_timeout=4&sslmode=disable");
    expect(schema).toBe("social");
    expect(pool).toMatchObject({ max: 3, connectionTimeoutMillis: 4_000 });
    const { searchParams } = new URL(connectionString());
    expect([...searchParams.keys()].sort()).toEqual(["options", "sslmode"]);
    expect(searchParams.get("options")).toContain('search_path="social"');
  });

  it("ignores values that are not usable numbers", () => {
    expect(settings("?connection_limit=0&pool_timeout=soon").pool).toMatchObject({
      max: 10,
      connectionTimeoutMillis: 10_000,
    });
  });
});
