import { readFileSync } from "node:fs";
import { Validator } from "@seriousme/openapi-schema-validator";
import request, { type Response } from "supertest";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { z } from "zod";
import { buildApp } from "../../src/app.js";
import prisma from "../../src/db/prisma.js";
import { API_VERSION, buildOpenApiDocument, operations, toOpenApiPath, type Operation } from "../../src/openapi.js";
import { authHeader, createTestUser, type TestUser } from "../helpers.js";
import { disableCloudinary, enableCloudinary } from "../posts/support.js";
import { getTestApp } from "../testApp.js";

const app = () => request(getTestApp());

/** Real routes that the document leaves out on purpose. */
const UNDOCUMENTED = ["get /", "get /api/openapi.json"];

/** `router.listRoutes()` (router 2.3.0), which `@types/express` doesn't know yet. */
type ListedRoute = { path: string; methods?: string[]; router?: { listRoutes(): ListedRoute[] } };

const listRoutes = (router: { listRoutes(): ListedRoute[] }, mount = ""): string[] =>
  router.listRoutes().flatMap(({ path, methods = [], router: child }) => {
    const full = `${mount}${path}`.replace(/\/{2,}/g, "/").replace(/(.)\/$/, "$1");
    if (child) return listRoutes(child, full);
    return methods
      .map((method) => method.toLowerCase())
      .filter((method) => method !== "head")
      .map((method) => `${method} ${toOpenApiPath(full)}`);
  });

describe("OpenAPI document", () => {
  it("lists exactly the routes the app serves", () => {
    const router = buildApp().router as unknown as { listRoutes(): ListedRoute[] };
    const served = listRoutes(router);
    const documented = Object.entries(buildOpenApiDocument().paths).flatMap(([path, item]) =>
      Object.keys(item).map((method) => `${method} ${path}`),
    );
    expect(served).toEqual(expect.arrayContaining(UNDOCUMENTED));
    expect(served.filter((route) => !UNDOCUMENTED.includes(route)).sort()).toEqual(documented.sort());
    expect(documented).toHaveLength(operations.length); // no operation listed twice
  });

  it("is valid OpenAPI 3.1", async () => {
    const document = buildOpenApiDocument();
    const result = await new Validator().validate(structuredClone(document));
    expect(result.errors).toBeUndefined();
    expect(result.valid).toBe(true);

    const refs = [...JSON.stringify(document).matchAll(/"\$ref":"#\/components\/schemas\/([^"]+)"/g)].map((m) => m[1]);
    expect(refs.length).toBeGreaterThan(0);
    expect(Object.keys(document.components.schemas)).toEqual(expect.arrayContaining([...new Set(refs)]));

    const ids = Object.values(document.paths).flatMap((item) => Object.values(item).map((op) => op.operationId));
    expect(new Set(ids).size).toBe(ids.length);

    const { version } = JSON.parse(readFileSync(new URL("../../package.json", import.meta.url), "utf8")) as {
      version: string;
    };
    expect(API_VERSION).toBe(version);
  });

  it("carries the request rules, with the ones JSON Schema can't express in words", () => {
    const { paths } = buildOpenApiDocument();
    const bodyOf = (path: string, method: string) => paths[path][method].requestBody;
    const schemaOf = (path: string, method: string) =>
      bodyOf(path, method)?.content["application/json"].schema as {
        description?: string;
        properties: Record<string, { description?: string; minLength?: number }>;
      };

    const register = schemaOf("/api/auth/register", "post").properties;
    expect(register.password).toMatchObject({ minLength: 8, description: expect.stringContaining("72 bytes") });
    expect(register.handler.description).toContain("^[a-zA-Z0-9_]{2,15}$");
    expect(schemaOf("/api/post", "post").description).toContain("at least one of content");
    expect(bodyOf("/api/post", "post")?.required).toBe(true);
    expect(bodyOf("/api/post/{postId}/report", "post")?.required).toBe(false);

    const parameters = paths["/api/post/tag/{tag}"].get.parameters;
    expect(parameters).toEqual([
      expect.objectContaining({ name: "tag", in: "path", required: true, description: expect.any(String) }),
      expect.objectContaining({ name: "cursor", in: "query", required: false }),
      expect.objectContaining({
        name: "limit",
        in: "query",
        required: false,
        schema: expect.objectContaining({ type: "integer", minimum: 1, maximum: 50, default: 20 }),
      }),
    ]);
  });

  it("is public, cacheable and readable through the tunnel", async () => {
    const res = await app().get("/api/openapi.json");
    expect(res.status).toBe(200);
    expect(res.headers["content-type"]).toMatch(/^application\/json/);
    expect(res.headers["cache-control"]).toBe("public, max-age=3600");
    expect(res.headers["content-security-policy"]).toContain("default-src 'none'");
    expect(res.body).toEqual(JSON.parse(JSON.stringify(buildOpenApiDocument())));

    await app().get("/api/openapi.json").set("If-None-Match", res.headers.etag).expect(304);
    const tunnelled = await app().post("/api/read").send({ path: "/api/openapi.json" });
    expect(tunnelled.body).toEqual(res.body);
  });
});

describe("responses match the documented schemas", () => {
  beforeEach(() => void enableCloudinary());
  afterEach(disableCloudinary);

  const seen = new Set<Operation>();

  /** Sends the request and parses the answer with the (strict) schema documented for its status. */
  const call = async (
    user: TestUser | null,
    method: Operation["method"],
    route: string,
    options: { params?: Record<string, string>; query?: object; body?: object; status?: number } = {},
  ): Promise<Response> => {
    const { params = {}, query = {}, body, status = 200 } = options;
    const operation = operations.find((op) => op.method === method && op.path === route);
    if (!operation) throw new Error(`Not documented: ${method} ${route}`);

    const url = route.replace(/:(\w+)/g, (_, name: string) => params[name]);
    const agent = app();
    const req = agent[method](url).query(query);
    if (user) void req.set(authHeader(user.token));
    const res = await (body ? req.send(body) : req);
    const label = `${method} ${route} ${JSON.stringify(res.body)}`;
    expect(res.status, label).toBe(status);

    const spec = operation.responses[status];
    if (spec instanceof z.ZodType) {
      const parsed = spec.safeParse(res.body);
      expect(parsed.error?.issues, label).toBeUndefined();
    } else {
      expect(spec, label).toBeDefined();
      expect(res.text, label).toBe("");
    }
    seen.add(operation);
    return res;
  };

  it("for every JSON endpoint", async () => {
    const [me, other] = await Promise.all([createTestUser(), createTestUser({ handler: "contract_other" })]);
    const user = { params: { userId: other.id } };
    const profile = { params: { handler: other.handler } };

    await call(null, "get", "/health");
    await call(null, "get", "/health/ready");
    const account = {
      email: "contract@example.com",
      password: "supersecret",
      username: "New",
      handler: "contract_new",
    };
    await call(null, "post", "/api/auth/register", { body: account, status: 201 });
    await call(null, "post", "/api/auth/register", { body: account, status: 409 });
    await call(null, "post", "/api/auth/login", { body: account });
    await call(null, "post", "/api/auth/login", { body: { ...account, password: "wrong" }, status: 401 });
    await call(me, "get", "/api/auth/me");

    // Posts, with every nested shape present: media, a quoted post, a hidden quote and a repost.
    const media = {
      media: [
        { publicId: `odin-book/${other.id}/post/${crypto.randomUUID()}`, type: "IMAGE", alt: "x", width: 4, height: 3 },
      ],
      gif: { url: "https://media.giphy.com/media/x/giphy.gif" },
    };
    const target = await call(other, "post", "/api/post", {
      body: { content: "#contract search", ...media },
      status: 201,
    });
    const post = { params: { postId: target.body.id as string } };
    const quote = await call(me, "post", "/api/post", {
      body: { content: "quote @contract_other", quotedPostId: target.body.id },
      status: 201,
    });
    expect(quote.body.quotedPost.media).toHaveLength(2);
    await call(me, "post", "/api/post", { body: { content: "reply", parentId: target.body.id }, status: 201 });
    await call(other, "patch", "/api/post/:postId", { ...post, body: { content: "#contract search, edited" } });
    for (const kind of ["like", "repost", "bookmark"] as const)
      await call(me, "put", `/api/post/:postId/${kind}`, post);
    await call(me, "put", "/api/user/:userId/follow", user);

    expect(
      (await call(me, "get", "/api/post", { query: { feedType: "for-you", limit: 1 } })).body.nextCursor,
    ).toBeTruthy();
    const following = await call(me, "get", "/api/post", { query: { feedType: "following" } });
    expect(following.body.posts.some((item: { repostedBy: unknown }) => item.repostedBy)).toBe(true);
    await call(me, "get", "/api/post/:postId", post);
    expect((await call(me, "get", "/api/post/:postId/replies", post)).body.posts).toHaveLength(1);
    expect((await call(me, "get", "/api/post/:postId/likes/users", post)).body.users).toHaveLength(1);
    expect((await call(me, "get", "/api/post/:postId/reposts/users", post)).body.users).toHaveLength(1);
    expect((await call(me, "get", "/api/post/bookmarks")).body.posts).toHaveLength(1);
    expect((await call(me, "get", "/api/post/search", { query: { query: "search" } })).body.posts).toHaveLength(1);
    expect((await call(me, "get", "/api/post/tag/:tag", { params: { tag: "contract" } })).body.posts).toHaveLength(1);
    expect((await call(me, "get", "/api/post/trends")).body.topics).toHaveLength(1);
    for (const tab of ["posts", "replies", "media", "likes"]) {
      const page = await call(me, "get", "/api/post/user/:handler", {
        params: { handler: me.handler },
        query: { tab },
      });
      if (tab !== "media") expect(page.body.posts, tab).not.toHaveLength(0);
    }
    await call(me, "get", "/api/post/user/:handler", { ...profile, query: { tab: "likes" }, status: 403 });
    await call(me, "post", "/api/post/:postId/report", { ...post, status: 201 });

    // Users.
    await call(me, "get", "/api/user/me");
    await call(me, "patch", "/api/user/me", { body: { about: "hi" } });
    await call(me, "get", "/api/user/:handler", profile);
    await call(me, "get", "/api/user/:handler", { params: { handler: "nobody_here" }, status: 404 });
    expect((await call(me, "get", "/api/user/:handler/followers", profile)).body.users).toHaveLength(1);
    await call(me, "get", "/api/user/:handler/following", { params: { handler: me.handler } });
    expect((await call(me, "get", "/api/user/search", { query: { query: "contract" } })).body.users).not.toHaveLength(
      0,
    );
    expect((await call(me, "get", "/api/user/suggested")).body.users).toHaveLength(1);
    await call(me, "post", "/api/user/:userId/report", { ...user, status: 201 });

    // Notifications.
    const { notifications } = (await call(other, "get", "/api/user/notifications")).body;
    expect(notifications.map((n: { type: string }) => n.type).sort()).toEqual([
      "FOLLOW",
      "LIKE",
      "QUOTE",
      "REPLY",
      "REPOST",
    ]);
    await call(other, "get", "/api/user/notifications/unread-count");
    await call(other, "post", "/api/user/notifications/read-all");

    // Messages.
    await call(me, "post", "/api/messages/:userId", { ...user, body: { content: "hello" }, status: 201 });
    expect((await call(me, "get", "/api/messages/conversations")).body.conversations).toHaveLength(1);
    expect((await call(me, "get", "/api/messages/:userId", user)).body.messages).toHaveLength(1);
    await call(other, "get", "/api/messages/unread-count");
    await call(other, "post", "/api/messages/:userId/read", { params: { userId: me.id } });
    await call(me, "post", "/api/messages/:userId/typing", { ...user, status: 204 });

    // Uploads and realtime.
    await call(me, "post", "/api/uploads/sign", { body: { purpose: "avatar" } });
    await call(me, "post", "/api/realtime/ticket");
    await call(null, "get", "/api/realtime/stream", { query: { ticket: "nope" }, status: 401 });
    await call(me, "get", "/api/realtime/presence", { query: { ids: other.id } });

    // Undo everything, then what blocks and sessions change.
    for (const kind of ["like", "repost", "bookmark"] as const) {
      await call(me, "delete", `/api/post/:postId/${kind}`, post);
    }
    await call(me, "delete", "/api/user/:userId/follow", user);
    await call(me, "put", "/api/user/:userId/mute", user);
    expect((await call(me, "get", "/api/user/me/muted")).body.users).toHaveLength(1);
    await call(me, "delete", "/api/user/:userId/mute", user);
    await call(me, "put", "/api/user/:userId/block", user);
    expect((await call(me, "get", "/api/user/me/blocked")).body.users).toHaveLength(1);
    await call(me, "post", "/api/messages/:userId", { ...user, body: { content: "hello" }, status: 403 });
    const hidden = await call(me, "get", "/api/post/:postId", { params: { postId: quote.body.id as string } });
    expect(hidden.body).toMatchObject({ quotedPost: null, quoteUnavailable: true });
    await call(me, "delete", "/api/user/:userId/block", user);
    await call(other, "delete", "/api/post/:postId", { ...post, status: 204 });
    await call(me, "get", "/api/post/:postId", { ...post, status: 404 });
    const changed = await call(me, "post", "/api/auth/password", {
      body: { currentPassword: me.password, newPassword: "another-secret" },
    });
    await call({ ...me, token: changed.body.token as string }, "post", "/api/auth/logout-all", { status: 204 });

    // The tunnel answers like any GET (readTunnel.platform.test.ts).
    const missed = operations.filter((op) => !seen.has(op)).map((op) => `${op.method} ${op.path}`);
    expect(missed).toEqual(["post /api/read"]);
    expect(await prisma.user.count()).toBe(3);
  });

  it("for validation errors, and fails on a field the schema doesn't know", async () => {
    const user = await createTestUser();
    const { apiErrorSchema, authUserSchema } = await import("../../../shared/schemas/responses.js");
    const invalid = await app().get("/api/post?limit=0").set(authHeader(user.token));
    expect(invalid.status).toBe(400);
    expect(apiErrorSchema.parse(invalid.body)).toMatchObject({ code: "validation_error", details: expect.anything() });

    const me = await app().get("/api/auth/me").set(authHeader(user.token));
    expect(authUserSchema.safeParse(me.body).success).toBe(true);
    expect(authUserSchema.safeParse({ ...me.body, password: "x" }).success).toBe(false);
  });
});
