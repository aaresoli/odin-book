import request from "supertest";
import bcrypt from "bcrypt";
import { describe, expect, it } from "vitest";
import prisma from "../../src/db/prisma.js";
import { getTestApp } from "../testApp.js";
import { makeUser } from "./fixtures.js";

describe("case-insensitive identity (citext)", () => {
  it("rejects case-variant duplicate emails and handles", async () => {
    await makeUser("Alice_1", "Alice@Example.com");
    await expect(makeUser("someone_else", "alice@example.COM")).rejects.toMatchObject({ code: "P2002" });
    await expect(makeUser("ALICE_1", "other@example.com")).rejects.toMatchObject({ code: "P2002" });
  });

  it("finds users by email/handle in any case and keeps the display case", async () => {
    const user = await makeUser("MixedCase", "Mixed@Example.com");
    const byHandle = await prisma.user.findUnique({ where: { handler: "mixedcase" } });
    const byEmail = await prisma.user.findUnique({ where: { email: "MIXED@example.com" } });
    expect(byHandle?.id).toBe(user.id);
    expect(byEmail?.id).toBe(user.id);
    expect(byHandle?.handler).toBe("MixedCase");
  });

  it("login works with a differently-cased email", async () => {
    await prisma.user.create({
      data: {
        email: "Case@Example.com",
        username: "Case",
        handler: "case_user",
        password: await bcrypt.hash("supersecret", 4),
      },
    });
    const res = await request(getTestApp())
      .post("/api/auth/login")
      .send({ email: "case@example.com", password: "supersecret" });
    expect(res.status).toBe(200);
    expect(res.body.token).toEqual(expect.any(String));
  });

  it("trigram indexes are usable for handle search on citext", async () => {
    const plan = await prisma.$transaction(async (tx) => {
      await tx.$executeRawUnsafe("SET LOCAL enable_seqscan = off");
      return tx.$queryRawUnsafe<{ "QUERY PLAN": string }[]>(
        `EXPLAIN SELECT id FROM "User" WHERE "handler"::text ILIKE '%ali%'`,
      );
    });
    // GIN or GiST trigram index, whichever the planner prefers.
    expect(plan.map((r) => r["QUERY PLAN"]).join("\n")).toMatch(/User_handler_trgm(_gist)?_idx/);
  });

  it("user search reads candidates in similarity order from the GiST index (KNN)", async () => {
    // The test table is tiny; rule out the scan + sort plan the planner would pick for it.
    const plan = await prisma.$transaction(async (tx) => {
      await tx.$executeRawUnsafe("SET LOCAL enable_seqscan = off");
      await tx.$executeRawUnsafe("SET LOCAL enable_sort = off");
      return tx.$queryRawUnsafe<{ "QUERY PLAN": string }[]>(
        `EXPLAIN SELECT id FROM "User" WHERE "handler"::text % 'ali' ORDER BY "handler"::text <-> 'ali' LIMIT 200`,
      );
    });
    const text = plan.map((r) => r["QUERY PLAN"]).join("\n");
    expect(text).toContain("User_handler_trgm_gist_idx");
    expect(text).toContain("Order By");
  });
});
