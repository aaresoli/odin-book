import { afterEach, describe, expect, it, vi } from "vitest";
import { http, HttpResponse, delay } from "msw";
import { apiFetch } from "../shared/api/authenticatedFetch";
import { ApiError, getFieldErrors, isApiError } from "../shared/api/ApiError";
import { onUnauthorized } from "../shared/api/authEvents";
import { shouldRetryQuery } from "../shared/api/queryClient";
import { queryKeys } from "../shared/api/queryKeys";
import { server } from "./mocks/server";
import { apiPath, TOKEN_KEY } from "./mocks/fixtures";

const capture = async (promise: Promise<unknown>): Promise<ApiError> => {
  try {
    await promise;
  } catch (error) {
    if (isApiError(error)) return error;
    throw error;
  }
  throw new Error("expected the call to fail");
};

describe("apiFetch", () => {
  afterEach(() => vi.restoreAllMocks());

  it("sends the bearer token and JSON body, resolves with parsed JSON", async () => {
    localStorage.setItem(TOKEN_KEY, "test-token");
    let seen: { auth: string | null; type: string | null; body: unknown } | null = null;
    server.use(
      http.post(apiPath("/api/echo"), async ({ request }) => {
        seen = {
          auth: request.headers.get("Authorization"),
          type: request.headers.get("Content-Type"),
          body: await request.json(),
        };
        return HttpResponse.json({ ok: true });
      }),
    );
    await expect(apiFetch("/api/echo", { method: "POST", body: { a: 1 } })).resolves.toEqual({ ok: true });
    expect(seen).toEqual({ auth: "Bearer test-token", type: "application/json", body: { a: 1 } });
  });

  it("builds query strings and drops empty values", async () => {
    localStorage.setItem(TOKEN_KEY, "test-token");
    let url = "";
    server.use(
      http.get(apiPath("/api/list"), ({ request }) => {
        url = request.url;
        return HttpResponse.json({});
      }),
    );
    await apiFetch("/api/list", { query: { cursor: "a b", limit: 20, q: "", x: undefined } });
    expect(new URL(url).search).toBe("?cursor=a+b&limit=20");
  });

  it("resolves 204 responses with null", async () => {
    localStorage.setItem(TOKEN_KEY, "test-token");
    server.use(http.post(apiPath("/api/nothing"), () => new HttpResponse(null, { status: 204 })));
    await expect(apiFetch("/api/nothing", { method: "POST" })).resolves.toBeNull();
  });

  it("turns the error envelope into an ApiError", async () => {
    localStorage.setItem(TOKEN_KEY, "test-token");
    server.use(
      http.post(apiPath("/api/thing"), () =>
        HttpResponse.json(
          {
            message: "Invalid input",
            code: "validation_error",
            details: { formErrors: [], fieldErrors: { content: ["Too long"] } },
            requestId: "req-1",
          },
          { status: 400 },
        ),
      ),
    );
    const error = await capture(apiFetch("/api/thing", { method: "POST", body: {} }));
    expect(error).toMatchObject({
      status: 400,
      code: "validation_error",
      message: "Invalid input",
      requestId: "req-1",
    });
    expect(error.isClientError).toBe(true);
    expect(getFieldErrors(error)).toEqual({ content: "Too long" });
  });

  it("maps non-JSON error bodies by status and reads Retry-After", async () => {
    localStorage.setItem(TOKEN_KEY, "test-token");
    server.use(
      http.get(
        apiPath("/api/limited"),
        () => new HttpResponse("<html>slow down</html>", { status: 429, headers: { "Retry-After": "7" } }),
      ),
    );
    const error = await capture(apiFetch("/api/limited"));
    expect(error).toMatchObject({ status: 429, code: "rate_limited", retryAfter: 7 });
  });

  it("reports network failures as status 0 network_error", async () => {
    localStorage.setItem(TOKEN_KEY, "test-token");
    server.use(http.get(apiPath("/api/down"), () => HttpResponse.error()));
    const error = await capture(apiFetch("/api/down"));
    expect(error).toMatchObject({ status: 0, code: "network_error" });
    expect(error.isNetworkError).toBe(true);
  });

  it("supports AbortSignal", async () => {
    localStorage.setItem(TOKEN_KEY, "test-token");
    server.use(
      http.get(apiPath("/api/slow"), async () => {
        await delay(500);
        return HttpResponse.json({});
      }),
    );
    const controller = new AbortController();
    const pending = capture(apiFetch("/api/slow", { signal: controller.signal }));
    controller.abort();
    expect(await pending).toMatchObject({ status: 0, code: "aborted" });
  });

  it("fails without a token and without calling the API (no unauthorized event)", async () => {
    const listener = vi.fn();
    const off = onUnauthorized(listener);
    const error = await capture(apiFetch("/api/anything"));
    off();
    expect(error).toMatchObject({ status: 401, code: "unauthorized" });
    expect(listener).not.toHaveBeenCalled();
  });

  it("emits an unauthorized event with the token used on 401", async () => {
    localStorage.setItem(TOKEN_KEY, "expired-token");
    server.use(
      http.get(apiPath("/api/private"), () =>
        HttpResponse.json({ code: "unauthorized", message: "Session expired" }, { status: 401 }),
      ),
    );
    const listener = vi.fn();
    const off = onUnauthorized(listener);
    await capture(apiFetch("/api/private"));
    off();
    expect(listener).toHaveBeenCalledWith({ token: "expired-token" });
  });

  it("anonymous calls never send a token or emit on 401", async () => {
    localStorage.setItem(TOKEN_KEY, "test-token");
    let auth: string | null = "unset";
    server.use(
      http.post(apiPath("/api/auth/login"), ({ request }) => {
        auth = request.headers.get("Authorization");
        return HttpResponse.json({ code: "unauthorized", message: "Invalid email or password" }, { status: 401 });
      }),
    );
    const listener = vi.fn();
    const off = onUnauthorized(listener);
    await capture(apiFetch("/api/auth/login", { method: "POST", body: {}, auth: false }));
    off();
    expect(auth).toBeNull();
    expect(listener).not.toHaveBeenCalled();
  });
});

describe("query retry policy", () => {
  const apiError = (status: number) => new ApiError({ status, code: "bad_request", message: "x" });

  it("never retries 4xx (except 408/429)", () => {
    for (const status of [400, 401, 403, 404, 409]) expect(shouldRetryQuery(0, apiError(status))).toBe(false);
    expect(shouldRetryQuery(0, apiError(429))).toBe(true);
    expect(shouldRetryQuery(0, apiError(408))).toBe(true);
  });

  it("retries network errors and 5xx at most twice", () => {
    const network = new ApiError({ status: 0, code: "network_error", message: "x" });
    expect(shouldRetryQuery(0, network)).toBe(true);
    expect(shouldRetryQuery(1, apiError(503))).toBe(true);
    expect(shouldRetryQuery(2, apiError(503))).toBe(false);
  });

  it("never retries aborted requests", () => {
    expect(shouldRetryQuery(0, new ApiError({ status: 0, code: "aborted", message: "x" }))).toBe(false);
  });
});

describe("queryKeys", () => {
  it("puts every post cache under one root", () => {
    const root = queryKeys.posts.all[0];
    for (const key of [
      queryKeys.posts.feed("for-you"),
      queryKeys.posts.bookmarks("x"),
      queryKeys.posts.detail("p1"),
      queryKeys.posts.replies("p1"),
      queryKeys.posts.user("ada", "likes"),
      queryKeys.posts.search("q"),
      queryKeys.posts.tag("#WebDev"),
    ]) {
      expect(key[0]).toBe(root);
    }
    expect(queryKeys.posts.tag("#WebDev")).toEqual(["posts", "tag", "webdev"]);
    expect(queryKeys.posts.user("ada")).toEqual(["posts", "user", "ada", "posts"]);
  });

  it("roots every other domain at its own key", () => {
    expect(queryKeys.trends.all).toEqual(["trends"]);
    expect(queryKeys.users.interactors("p1", "likes")).toEqual(["users", "interactors", "p1", "likes"]);
    expect(queryKeys.users.search("ada", 6)).not.toEqual(queryKeys.users.search("ada", 12));
    expect(queryKeys.notifications.list()).toEqual(["notifications", "list"]);
    expect(queryKeys.users.suggested(3)[0]).toBe("users");
    expect(queryKeys.messages.thread("u2")).toEqual(["messages", "thread", "u2"]);
  });

  it("presence keys ignore id order", () => {
    expect(queryKeys.realtime.presence(["b", "a"])).toEqual(queryKeys.realtime.presence(["a", "b"]));
  });
});
