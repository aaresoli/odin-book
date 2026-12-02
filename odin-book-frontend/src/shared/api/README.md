# API client, query keys, session and realtime

Platform building blocks for feature code. The contract they implement is PLAN.md §3; request and
response types come from `@shared/types` and request schemas from `@shared/schemas/*` (the same files
the backend uses). Don't redefine them in `src/`.

## `apiFetch` (`shared/api/authenticatedFetch.ts`)

```ts
import { apiFetch } from "@/shared/api/authenticatedFetch";
import type { FeedResponse, Post } from "@shared/types";

// GET with a query string; forward TanStack's signal so cancelQueries cancels the request.
queryFn: (({ pageParam, signal }) =>
  apiFetch<FeedResponse>("/api/post", { query: { feedType, cursor: pageParam, limit: 20 }, signal }),
  // JSON body (plain objects are serialised); 204 resolves to null.
  apiFetch<Post>(`/api/post/${id}`, { method: "PATCH", body: { content } }));
apiFetch<null>(`/api/post/${id}`, { method: "DELETE" });
```

- Every call sends the bearer token (`auth: false` for anonymous endpoints).
- Every failure rejects with an `ApiError` (`shared/api/ApiError.ts`):
  `{ status, code, message, details, requestId, retryAfter }`. Network failures are
  `status: 0, code: "network_error"`; cancelled requests are `code: "aborted"`.
- A **401** on an authenticated call ends the session automatically (cache cleared, realtime
  closed, redirect to `/login?…` with the current path as the return target). Don't handle 401s
  in features.
- Helpers: `isApiError`, `isUnauthorizedError`, `isAbortError`, `getErrorMessage(err, fallback)`
  (toast text), `getFieldErrors(err)` (`validation_error` → `{ field: message }`).
- Branch on `error.code`, not on messages: `demo_read_only`, `likes_private`, `rate_limited`,
  `uploads_disabled`, `not_found`, …

## Query client (`shared/api/queryClient.ts`)

- Queries: no retry for 4xx (except 408/429), at most 2 retries for network/5xx;
  `staleTime` 30 s; `refetchOnWindowFocus: false`.
- Mutations never retry. Handle their errors in the mutation (`onError` + toast).
- A failed **background** refetch (data already on screen) shows a single toast. First-load
  errors are the page's job: render `<ErrorState onRetry={refetch} />`.

## Query keys (`shared/api/queryKeys.ts`)

One root per domain. Patch or invalidate a whole domain through its root:

```ts
queryClient.setQueriesData({ queryKey: queryKeys.posts.all }, updater); // every post cache
queryClient.invalidateQueries({ queryKey: queryKeys.posts.userAll(handle) }); // all profile tabs
queryClient.invalidateQueries({ queryKey: queryKeys.users.all });
```

| key                                                                                                                                                                                                             | data                                                                           |
| --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------ |
| `auth.me`                                                                                                                                                                                                       | `AuthUser` (owned by the session; use `useAuth().setUser(user)` to replace it) |
| `posts.feed(type)` · `posts.bookmarks(q)` · `posts.detail(id)` · `posts.replies(id)` · `posts.user(handle, tab)` · `posts.search(q)` · `posts.tag(tag)`                                                         | everything containing posts                                                    |
| `trends.all`                                                                                                                                                                                                    | `TrendsResponse`                                                               |
| `users.profile(handle)` · `users.search(q, limit)` · `users.suggested(limit)` · `users.followers(h)` · `users.following(h)` · `users.interactors(postId, "likes"\|"reposts")` · `users.muted` · `users.blocked` | profiles and user lists                                                        |
| `notifications.list()` · `notifications.unreadCount`                                                                                                                                                            | notifications                                                                  |
| `messages.conversations` · `messages.thread(userId)` · `messages.unreadCount`                                                                                                                                   | DMs                                                                            |
| `realtime.presence(ids)`                                                                                                                                                                                        | `string[]` of online ids (managed by `usePresence`)                            |

Keys hold no user id: the whole cache is cleared on logout and account switch.

## Session (`features/auth`)

```ts
const { user, status, logout, setUser, updateUser, replaceToken } = useAuth();
```

- `user: AuthUser | null` (`isDemo` included — disable demo-blocked actions and explain why).
- `status`: `initializing | authenticated | anonymous | unreachable`. The route guards
  (`RequireAuth`, `RedirectIfAuthenticated`) handle all of them; pages under `MainLayout` can
  assume `user` is set.
- After `PATCH /api/user/me`, call `setUser(updatedUser)` (no refetch, no spinner).
  `updateUser()` silently refetches `/api/auth/me` if you have nothing to set.
- API calls for auth live in `features/auth/api/authApi.ts`.

## Realtime (`features/realtime`)

One SSE connection per tab, opened by `RequireAuth` while signed in (ticket via
`POST /api/realtime/ticket`, reconnects with backoff and a fresh ticket, closes on logout).

Default cache effects (no code needed):

- `notification` → invalidates `notifications.all`;
- `message` → invalidates `messages.conversations`, `messages.unreadCount`, `messages.thread(fromUserId)`;
- `message:read` → invalidates `messages.thread(fromUserId)` (fromUserId = the reader);
- after a reconnect → invalidates `notifications.all` and `messages.all` (events may have been missed).

Feature behaviour:

```ts
import { useRealtimeEvent, usePresence, useRealtimeStatus } from "@/features/realtime";

useRealtimeEvent("message:typing", ({ fromUserId }) => showTyping(fromUserId)); // latest handler, no re-subscribe
useRealtimeEvent("message", ({ message }) => appendToThread(message));
const online = usePresence(conversationUserIds); // Set<string>; snapshot + live `presence` events
const status = useRealtimeStatus(); // "idle" | "connecting" | "open" | "reconnecting"
```

## Tests

- MSW handlers (`src/tests/mocks/handlers.ts`) are typed with `@shared/types`; unhandled requests
  fail the test. Override per test with `server.use(http.get(apiPath("/api/…"), …))`.
- `FakeEventSource` (`src/tests/mocks/eventSource.ts`) is installed globally: drive streams with
  `FakeEventSource.latest()!.connect()`, `.emit(event, payload)`, `.fail()`.
- Fixtures: `demoUser`, `regularUser`, tokens `demo-token` / `test-token` (`src/tests/mocks/fixtures.ts`).
