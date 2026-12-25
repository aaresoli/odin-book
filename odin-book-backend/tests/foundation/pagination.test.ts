import { Prisma } from "@prisma/client";
import { describe, expect, it } from "vitest";
import prisma from "../../src/db/prisma.js";
import { AppError } from "../../src/lib/AppError.js";
import {
  CREATED_AT_ID_DESC,
  createdAtIdKeysetWhere,
  decodeCursor,
  decodeDateIdCursor,
  encodeCursor,
  encodeDateIdCursor,
  keysetSqlCondition,
  keysetWhere,
  paginationQuerySchema,
  sliceWithCursor,
} from "../../src/lib/pagination.js";
import { z } from "zod";
import { makePost, makeUser } from "./fixtures.js";

const expectBadRequest = (fn: () => unknown) => {
  try {
    fn();
  } catch (error) {
    expect(error).toBeInstanceOf(AppError);
    expect((error as AppError).status).toBe(400);
    expect((error as AppError).code).toBe("bad_request");
    return;
  }
  throw new Error("expected a 400");
};

describe("pagination query schema", () => {
  it("coerces and bounds limit, caps cursor length", () => {
    expect(paginationQuerySchema.parse({})).toEqual({ limit: 20 });
    expect(paginationQuerySchema.parse({ limit: "5", cursor: "abc" })).toEqual({ limit: 5, cursor: "abc" });
    for (const limit of ["0", "-5", "51", "2.5", "abc"]) {
      expect(paginationQuerySchema.safeParse({ limit }).success).toBe(false);
    }
    expect(paginationQuerySchema.safeParse({ cursor: "x".repeat(201) }).success).toBe(false);
  });
});

describe("cursor encoding", () => {
  it("round-trips arbitrary JSON as url-safe base64", () => {
    const value = { t: "2026-01-01T00:00:00.000Z", id: "a/b+c?" };
    const cursor = encodeCursor(value);
    expect(cursor).toMatch(/^[A-Za-z0-9_-]+$/);
    expect(decodeCursor(cursor, z.object({ t: z.string(), id: z.string() }))).toEqual(value);
    expect(decodeCursor(undefined, z.any())).toBeUndefined();
    expect(decodeCursor("", z.any())).toBeUndefined();
  });

  it("rejects malformed, oversized and wrongly-shaped cursors with 400", () => {
    expectBadRequest(() => decodeDateIdCursor("not base64!"));
    expectBadRequest(() => decodeDateIdCursor(Buffer.from("{oops").toString("base64url")));
    expectBadRequest(() => decodeDateIdCursor(encodeCursor({ t: "yesterday", id: "x" })));
    expectBadRequest(() => decodeDateIdCursor(encodeCursor({ id: "x" })));
    expectBadRequest(() => decodeDateIdCursor("a".repeat(201)));
    // A legacy raw-id cursor is not valid JSON → 400, never a silent first page.
    expectBadRequest(() => decodeDateIdCursor("4b0a3c5e-6f7a-4b1c-9d2e-3f4a5b6c7d8e"));
  });

  it("round-trips a (date, id) key with millisecond precision", () => {
    const key = { date: new Date("2026-03-04T05:06:07.089Z"), id: "abc" };
    expect(decodeDateIdCursor(encodeDateIdCursor(key))).toEqual(key);
  });
});

describe("sliceWithCursor", () => {
  it("returns null when there is no extra row, else a cursor for the last row", () => {
    expect(sliceWithCursor([1, 2], 2, String)).toEqual({ items: [1, 2], nextCursor: null });
    expect(sliceWithCursor([1, 2, 3], 2, String)).toEqual({ items: [1, 2], nextCursor: "2" });
    expect(sliceWithCursor([], 2, String)).toEqual({ items: [], nextCursor: null });
  });
});

describe("keyset where builders", () => {
  it("builds an empty filter for the first page and a strict (date,id) bound otherwise", () => {
    expect(createdAtIdKeysetWhere(undefined)).toEqual({});
    const date = new Date();
    expect(keysetWhere({ date, id: "b" }, "createdAt", "postId")).toEqual({
      OR: [{ createdAt: { lt: date } }, { createdAt: date, postId: { lt: "b" } }],
    });
  });

  it("pages through rows with identical timestamps without gaps or duplicates", async () => {
    const author = await makeUser();
    const same = new Date("2026-05-05T10:00:00.000Z");
    const older = new Date("2026-05-05T09:00:00.000Z");
    const ids: string[] = [];
    for (let i = 0; i < 7; i += 1) {
      const post = await makePost(author.id, { createdAt: i < 5 ? same : older });
      ids.push(post.id);
    }

    const expected = (await prisma.post.findMany({ orderBy: CREATED_AT_ID_DESC, select: { id: true } })).map(
      (p) => p.id,
    );

    const seenPrisma: string[] = [];
    const seenSql: string[] = [];
    let cursor: string | null = null;
    let sqlCursor: string | null = null;
    do {
      const rows: { id: string; createdAt: Date }[] = await prisma.post.findMany({
        where: createdAtIdKeysetWhere(decodeDateIdCursor(cursor)),
        orderBy: CREATED_AT_ID_DESC,
        take: 3,
      });
      const page: { items: { id: string }[]; nextCursor: string | null } = sliceWithCursor(rows, 2, (p) =>
        encodeDateIdCursor({ date: p.createdAt, id: p.id }),
      );
      seenPrisma.push(...page.items.map((p) => p.id));
      cursor = page.nextCursor;
    } while (cursor);

    do {
      const key = decodeDateIdCursor(sqlCursor);
      const rows = await prisma.$queryRaw<{ id: string; createdAt: Date }[]>`
        SELECT p.id, p."createdAt" FROM "Post" p
        WHERE ${keysetSqlCondition(Prisma.sql`p."createdAt"`, Prisma.sql`p.id`, key)}
        ORDER BY p."createdAt" DESC, p.id DESC LIMIT 3`;
      const page = sliceWithCursor(rows, 2, (p) => encodeDateIdCursor({ date: p.createdAt, id: p.id }));
      seenSql.push(...page.items.map((p) => p.id));
      sqlCursor = page.nextCursor;
    } while (sqlCursor);

    expect(seenPrisma).toEqual(expected);
    expect(seenSql).toEqual(expected);
    expect(new Set(seenPrisma).size).toBe(ids.length);
  });
});
