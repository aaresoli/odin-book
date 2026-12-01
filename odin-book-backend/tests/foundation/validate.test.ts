import express from "express";
import request from "supertest";
import { describe, expect, it } from "vitest";
import { z } from "zod";
import { feedQuerySchema } from "../../../shared/schemas/posts.js";
import { postIdParamsSchema } from "../../../shared/schemas/common.js";
import { errorHandler } from "../../src/middleware/errorHandler.js";
import { getValidated, validate } from "../../src/middleware/validate.js";

const buildApp = () => {
  const app = express();
  app.use(express.json());
  app.get(
    "/feed",
    validate(feedQuerySchema, "query"),
    (req, res) => {
      res.json({ validated: getValidated(res, "query", feedQuerySchema), rawQuery: req.query });
    },
  );
  app.post(
    "/posts/:postId",
    validate({ params: postIdParamsSchema, body: z.object({ content: z.string().trim().min(1) }) }),
    (req, res) => {
      res.json({ body: req.body, params: getValidated(res, "params", postIdParamsSchema) });
    },
  );
  app.get("/unvalidated", (_req, res) => {
    getValidated(res, "query");
    res.json({});
  });
  app.use(errorHandler);
  return app;
};

const POST_ID = "4b0a3c5e-6f7a-4b1c-9d2e-3f4a5b6c7d8e";

describe("validate middleware", () => {
  it("stores parsed query in res.locals without touching req.query", async () => {
    const res = await request(buildApp()).get("/feed?limit=5");
    expect(res.status).toBe(200);
    expect(res.body.validated).toEqual({ limit: 5, feedType: "for-you" });
    expect(res.body.rawQuery).toEqual({ limit: "5" });
  });

  it("validates params and body together and replaces req.body with parsed data", async () => {
    const res = await request(buildApp()).post(`/posts/${POST_ID}`).send({ content: "  hi  ", extra: 1 });
    expect(res.status).toBe(200);
    expect(res.body).toEqual({ body: { content: "hi" }, params: { postId: POST_ID } });
  });

  it("returns 400 validation_error with flattened details", async () => {
    const res = await request(buildApp()).get("/feed?limit=-5&feedType=nope");
    expect(res.status).toBe(400);
    expect(res.body.code).toBe("validation_error");
    expect(res.body.details.fieldErrors).toHaveProperty("limit");
    expect(res.body.details.fieldErrors).toHaveProperty("feedType");

    const bad = await request(buildApp()).post("/posts/not-a-uuid").send({ content: "x" });
    expect(bad.status).toBe(400);
    expect(bad.body.details.fieldErrors).toHaveProperty("postId");

    const emptyBody = await request(buildApp()).post(`/posts/${POST_ID}`).send({ content: "   " });
    expect(emptyBody.status).toBe(400);
  });

  it("getValidated throws for a target the route did not validate", async () => {
    const res = await request(buildApp()).get("/unvalidated");
    expect(res.status).toBe(500);
  });
});
