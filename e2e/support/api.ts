import { randomBytes } from "node:crypto";
import { expect, request, type APIRequestContext } from "@playwright/test";
import { apiURL, baseURL, E2E_PASSWORD, tokenKey } from "./env";

export type TestAccount = {
  id: string;
  email: string;
  password: string;
  username: string;
  handler: string;
  token: string;
};

type AuthResponse = {
  token?: string;
  user?: { id: string; handler: string; username: string; email: string };
};

/** Handles must match /^[A-Za-z0-9_]{2,15}$/ — keep this ≤ 15 chars and unique per run. */
function uniqueHandle(prefix: string): string {
  const time = Date.now().toString(36).slice(-5);
  const rand = randomBytes(3).toString("hex");
  return `${prefix.slice(0, 3)}${time}${rand}`.slice(0, 15);
}

export async function newApiContext(token?: string): Promise<APIRequestContext> {
  return request.newContext({
    baseURL: apiURL,
    extraHTTPHeaders: token ? { Authorization: `Bearer ${token}` } : {},
  });
}

async function login(api: APIRequestContext, email: string, password: string) {
  const res = await api.post("/api/auth/login", { data: { email, password } });
  expect(res.status(), `login failed: ${await res.text()}`).toBe(200);
  return (await res.json()) as AuthResponse;
}

/**
 * Registers a brand-new user through the API and returns its credentials and JWT.
 * Works with both register response shapes: `{ success }` (v1, then logs in) and
 * `{ token, user }` (v2 contract), so it needs at most one login per account.
 */
export async function registerAccount(prefix = "e2e"): Promise<TestAccount> {
  const handler = uniqueHandle(prefix);
  const email = `${handler.toLowerCase()}@e2e.test`;
  const username = `E2E ${handler}`;
  const api = await newApiContext();
  try {
    const res = await api.post("/api/auth/register", {
      data: { email, password: E2E_PASSWORD, username, handler },
    });
    expect(res.status(), `register failed: ${await res.text()}`).toBe(201);
    let body = (await res.json()) as AuthResponse;
    if (!body.token || !body.user) body = await login(api, email, E2E_PASSWORD);
    if (!body.token || !body.user) throw new Error("auth response without token/user");
    return {
      id: body.user.id,
      email,
      password: E2E_PASSWORD,
      username,
      handler,
      token: body.token,
    };
  } finally {
    await api.dispose();
  }
}

/** A Playwright storageState that makes the SPA start logged in as `account`. */
export function storageStateFor(account: TestAccount) {
  return {
    cookies: [],
    origins: [
      {
        origin: new URL(baseURL).origin,
        localStorage: [{ name: tokenKey, value: account.token }],
      },
    ],
  };
}

export async function createPostViaApi(account: TestAccount, content: string, parentId?: string) {
  const api = await newApiContext(account.token);
  try {
    const res = await api.post("/api/post", { data: { content, parentId } });
    expect(res.status(), `create post failed: ${await res.text()}`).toBe(201);
    return (await res.json()) as { id: string };
  } finally {
    await api.dispose();
  }
}

export async function sendMessageViaApi(from: TestAccount, to: TestAccount, content: string) {
  const api = await newApiContext(from.token);
  try {
    const res = await api.post(`/api/messages/${to.id}`, { data: { content } });
    expect(res.status(), `send message failed: ${await res.text()}`).toBe(201);
  } finally {
    await api.dispose();
  }
}

/** Runs `fn` with an API request context authenticated as `account` (or anonymous). */
export async function withApi<T>(account: TestAccount | null, fn: (api: APIRequestContext) => Promise<T>): Promise<T> {
  const api = await newApiContext(account?.token);
  try {
    return await fn(api);
  } finally {
    await api.dispose();
  }
}

export async function likeViaApi(account: TestAccount, postId: string) {
  await withApi(account, async (api) => {
    const res = await api.put(`/api/post/${postId}/like`);
    expect(res.status(), `like failed: ${await res.text()}`).toBe(200);
  });
}

export async function followViaApi(follower: TestAccount, target: TestAccount) {
  await withApi(follower, async (api) => {
    const res = await api.put(`/api/user/${target.id}/follow`);
    expect(res.status(), `follow failed: ${await res.text()}`).toBe(200);
  });
}
