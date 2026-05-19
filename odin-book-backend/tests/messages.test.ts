import { describe, expect, it } from "vitest";
import request from "supertest";
import { authHeader, createTestUser } from "./helpers.js";
import { getTestApp } from "./testApp.js";

describe("POST /api/messages/:userId", () => {
  it("sends a message", async () => {
    const sender = await createTestUser();
    const recipient = await createTestUser();

    const res = await request(getTestApp())
      .post(`/api/messages/${recipient.id}`)
      .set(authHeader(sender.token))
      .send({ content: "hello there" });

    expect(res.status).toBe(201);
    expect(res.body.content).toBe("hello there");
  });

  it("lists conversations", async () => {
    const sender = await createTestUser();
    const recipient = await createTestUser({ handler: "recip1" });

    await request(getTestApp())
      .post(`/api/messages/${recipient.id}`)
      .set(authHeader(sender.token))
      .send({ content: "hi" });

    const res = await request(getTestApp())
      .get("/api/messages/conversations")
      .set(authHeader(sender.token));

    expect(res.status).toBe(200);
    expect(res.body.conversations.length).toBeGreaterThan(0);
  });

  it("returns a thread between two users", async () => {
    const sender = await createTestUser();
    const recipient = await createTestUser();

    await request(getTestApp())
      .post(`/api/messages/${recipient.id}`)
      .set(authHeader(sender.token))
      .send({ content: "first" });

    await request(getTestApp())
      .post(`/api/messages/${recipient.id}`)
      .set(authHeader(sender.token))
      .send({ content: "second" });

    const res = await request(getTestApp())
      .get(`/api/messages/${recipient.id}`)
      .set(authHeader(sender.token));

    expect(res.status).toBe(200);
    expect(res.body.messages.length).toBe(2);
    expect(res.body.messages[0].content).toBe("first");
    expect(res.body.messages[1].content).toBe("second");
  });
});
