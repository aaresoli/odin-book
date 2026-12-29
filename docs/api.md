# API reference

The REST + SSE API served by `odin-book-backend`. Request and response schemas live in `shared/schemas/*` (response types in `shared/types.ts` are inferred from them); both apps import them, so this page and those files should always agree. The Express routers are in `odin-book-backend/src/modules/*/*.routes.ts`. A machine-readable [OpenAPI 3.1](https://spec.openapis.org/oas/v3.1.0) document, generated from the same schemas, is served at `GET /api/openapi.json` (public, cached for an hour).

- [Conventions](#conventions): auth, errors, pagination, rate limits
- [Shapes](#shapes)
- Endpoints: [auth & platform](#auth--platform) · [posts](#posts) · [uploads](#uploads) · [users & profile](#users--profile) · [notifications](#notifications) · [messages](#messages)
- [Realtime (SSE)](#realtime-sse)

## Conventions

**Base URL.** Everything below is under `/api` except the health checks. JSON in, JSON out (`POST /api/post` and `PATCH /api/post/:id` reject multipart with `415`).

**Auth.** `Authorization: Bearer <jwt>`. Tokens are HS256 JWTs (`iss: "odin-book"`, `aud: "odin-book-web"`, 7-day expiry) with only `{ sub, tv }` claims. Every request reloads the user from the database and compares `tv` with `User.tokenVersion`, so changing the password or "log out everywhere" revokes every existing token at once. Any token problem (missing, malformed, expired, revoked, unknown user) is a `401`.

**Demo account.** The seeded demo user (`isDemo: true`) can post text, like, repost, bookmark, follow and DM. Editing the profile, changing the password, logging out everywhere and signing uploads return `403 { code: "demo_read_only" }`.

**Errors.** Every error has the same envelope, and every response carries an `X-Request-Id` header:

```json
{ "message": "Handle already taken", "code": "conflict", "details": {}, "requestId": "…" }
```

| Status | `code`                   | When                                                                                             |
| ------ | ------------------------ | ------------------------------------------------------------------------------------------------ |
| 400    | `bad_request`            | malformed input that isn't a schema error (bad cursor, search timeout, self-targeted DM actions) |
| 400    | `validation_error`       | schema failure; `details` holds zod's flattened field errors                                     |
| 400    | `invalid_password`       | wrong current password on `POST /api/auth/password`                                              |
| 401    | `unauthorized`           | missing/invalid/expired/revoked token                                                            |
| 403    | `forbidden`              | not allowed (not the author, blocked either way, …)                                              |
| 403    | `demo_read_only`         | action not allowed for the demo account                                                          |
| 403    | `likes_private`          | someone else's Likes tab                                                                         |
| 404    | `not_found`              | unknown route, missing or soft-deleted resource, malformed UUID                                  |
| 409    | `conflict`               | email or handle already taken; the account was updated elsewhere during a password change        |
| 413    | `payload_too_large`      | body over the JSON limit                                                                         |
| 415    | `unsupported_media_type` | multipart sent to a JSON endpoint                                                                |
| 429    | `rate_limited`           | rate limit hit; `Retry-After` header is set                                                      |
| 503    | `uploads_disabled`       | Cloudinary isn't configured                                                                      |
| 500    | `internal_error`         | anything else (stack traces only when `NODE_ENV=development`)                                    |

**Pagination.** List endpoints take `cursor` (opaque string, ≤ 200 chars) and `limit` (1–50, endpoint default ~20), and return `nextCursor: string | null`. Cursors are base64url-encoded keyset positions: pages never overlap or skip rows when new items arrive. The exception is `GET /api/post/search`, which is ranked by relevance: its cursor is an offset (at most 500), so results can shift between pages. Treat all cursors as opaque.

**Rate limits** (off when `RATE_LIMITS=off` outside production; Redis-backed when `REDIS_URL` is set, in-memory otherwise; a Redis failure lets requests through rather than failing them):

| Limiter                                   | Key                              | Limit                                                                            |
| ----------------------------------------- | -------------------------------- | -------------------------------------------------------------------------------- |
| all `/api`                                | IP                               | 1000 / 15 min                                                                    |
| login + register + password change        | IP                               | 30 / 15 min                                                                      |
| register                                  | IP                               | 10 / hour                                                                        |
| login, failed attempts only               | account (email) and network (IP) | 10 / 15 min                                                                      |
| login, failed attempts only               | account (email)                  | 100 / hour                                                                       |
| any write (`POST`/`PUT`/`PATCH`/`DELETE`) | user                             | 600 / 15 min (deferred, see below); not `/auth/logout-all` or `/realtime/ticket` |
| create post                               | user                             | 30 / 10 min                                                                      |
| send DM                                   | user                             | 60 / 10 min                                                                      |
| typing                                    | user                             | 60 / min (plus a silent 1 per 2 s per pair)                                      |
| follow / mute / block                     | user                             | 100 / hour                                                                       |
| reports                                   | user                             | 20 / hour                                                                        |
| search (posts, users)                     | user                             | 60 / min (deferred)                                                              |
| all `/api/uploads`                        | IP                               | 120 / 15 min                                                                     |
| upload signatures                         | user                             | 100 / hour                                                                       |
| realtime tickets                          | user                             | 30 / min                                                                         |

Three limiters (all `/api`, any write, search) are _deferred_: they decide from the last count they saw and update Redis in the background, so they never add a round trip; a burst can overshoot them by a few requests. The others wait for the store.

**Read tunnel.** `POST /api/read` with `{ "path": "/api/…" }` answers exactly like `GET <path>`, with the same auth, validation, status, body, `ETag` and `304` for a matching `If-None-Match`. The path must start with `/api/` (query string allowed, ≤ 2048 characters, no whitespace, `#` or `\`) and can't be `/api/read` itself; otherwise the answer is `400`. It exists for cross-origin clients: browsers cache CORS preflights per URL, so every new `GET` URL with an `Authorization` header costs a preflight round trip, while one tunnel URL is preflighted once. The SPA uses it for in-app reads when the API is on another origin, and plain `GET`s for its first-load requests (those keep HTTP-cache revalidation on repeat visits). CORS allows `If-None-Match` and exposes `ETag`.

## Shapes

```ts
PublicUserSummary = { id, username, handler, avatar: string | null }
AuthUser          = { id, email, username, handler, avatar, banner, about, createdAt, isDemo }
Relationship      = { isSelf, following, followedBy, muting, blocking, blockedBy }
UserListItem      = PublicUserSummary & { about, _count: { followers, following },
                                          relationship: { following, followedBy } }
ProfileUser       = PublicUserSummary & { banner, about, createdAt, relationship: Relationship,
                                          _count: { followers, following, posts } }
Media             = { id, url, type: "IMAGE" | "VIDEO" | "GIF", alt, width, height }
Post              = { id, content, createdAt, editedAt, authorId, author: PublicUserSummary,
                      parentId, quotedPostId, quotedPost: Post | null, quoteUnavailable: boolean,
                      media: Media[], viewCount,
                      _count: { likes, replies, reposts, bookmarks, quotes },
                      viewer: { liked, reposted, bookmarked } }
FeedItem          = Post & { feedItemId, eventAt, repostedBy: PublicUserSummary | null }
Message           = { id, content, senderId, recipientId, createdAt, isRead,
                      sender: PublicUserSummary, recipient: PublicUserSummary }
Notification      = { id, type: "LIKE" | "REPOST" | "FOLLOW" | "REPLY" | "MENTION" | "QUOTE",
                      isRead, createdAt, actor: PublicUserSummary | null,
                      post: { id, content, authorHandler } | null, content }
```

- `_count` comes from counter columns kept exact by Postgres triggers.
- `quoteUnavailable: true` (with `quotedPost: null`) means the quoted post was deleted or is hidden from the viewer.
- Notification `content` is legacy text; clients render from `type` + `actor`.

## Auth & platform

| Method & path               | Auth         | Body / query                             | Response                                                 |
| --------------------------- | ------------ | ---------------------------------------- | -------------------------------------------------------- |
| `GET /health`               | –            |                                          | `{ status: "ok" }` (liveness)                            |
| `GET /health/ready`         | –            |                                          | `{ status, db, redis }` (readiness), see below           |
| `GET /api/openapi.json`     | –            |                                          | the OpenAPI 3.1 document                                 |
| `POST /api/auth/register`   | –            | `{ email, password, username, handler }` | `201 { success, token, user: AuthUser }`                 |
| `POST /api/auth/login`      | –            | `{ email, password }`                    | `{ token, user }`; `401` "Invalid email or password"     |
| `GET /api/auth/me`          | ✓            |                                          | `AuthUser`                                               |
| `POST /api/auth/password`   | ✓ (not demo) | `{ currentPassword, newPassword }`       | `{ token }`: a new token; every other session is revoked |
| `POST /api/auth/logout-all` | ✓ (not demo) |                                          | `204`: revokes every token, including this one           |

`/health/ready` answers `200` with `status: "ok"`, or `200` with `status: "degraded"` when Redis is configured but failing (the API keeps working without it). It answers `503` with `status: "error"` only when the database is unreachable.

Registration rules: password 8–72 **bytes**; username 1–30 characters, trimmed, no control characters; handle 2–15 of `[A-Za-z0-9_]` (a leading `@` is stripped), not a reserved word, unique case-insensitively. Email and handle are `citext`, so lookups ignore case.

## Posts

| Method & path                           | Query / body                                          | Response                                                                 |
| --------------------------------------- | ----------------------------------------------------- | ------------------------------------------------------------------------ |
| `GET /api/post`                         | `feedType=for-you\|following`, `cursor`, `limit`      | `{ posts: FeedItem[], nextCursor, feedType }`                            |
| `GET /api/post/:id`                     |                                                       | `Post` (counts a view, deduplicated per viewer per hour)                 |
| `GET /api/post/:id/replies`             | `cursor`, `limit`                                     | `{ parentPost: Post, posts: Post[], nextCursor }`                        |
| `POST /api/post`                        | see below                                             | `201 Post`                                                               |
| `PATCH /api/post/:id`                   | `{ content }`                                         | `Post` (sets `editedAt`; author only)                                    |
| `DELETE /api/post/:id`                  |                                                       | `204` (soft delete; author only)                                         |
| `PUT` / `DELETE /api/post/:id/like`     |                                                       | `{ liked, likeCount }`                                                   |
| `PUT` / `DELETE /api/post/:id/repost`   |                                                       | `{ reposted, repostCount }`                                              |
| `PUT` / `DELETE /api/post/:id/bookmark` |                                                       | `{ bookmarked, bookmarkCount }`                                          |
| `POST /api/post/:id/report`             | `{ reason? }` (2–280)                                 | `201 { success: true }` (idempotent)                                     |
| `GET /api/post/:id/likes/users`         | `cursor`, `limit`                                     | `{ users: UserListItem[], nextCursor }`                                  |
| `GET /api/post/:id/reposts/users`       | `cursor`, `limit`                                     | `{ users: UserListItem[], nextCursor }`                                  |
| `GET /api/post/bookmarks`               | `query?`, `cursor`, `limit`                           | `{ posts: Post[], nextCursor }` (own bookmarks, newest first)            |
| `GET /api/post/search`                  | `query` (2–100), `cursor`, `limit`                    | `{ posts, nextCursor }`                                                  |
| `GET /api/post/tag/:tag`                | `cursor`, `limit`                                     | `{ tag, posts, nextCursor }` (`tag` lowercase, no `#`)                   |
| `GET /api/post/trends`                  |                                                       | `{ topics: [{ tag, count }] }` (last 7 days, ranked by distinct authors) |
| `GET /api/post/user/:handler`           | `tab=posts\|replies\|media\|likes`, `cursor`, `limit` | `{ user: ProfileUser, posts, nextCursor, tab }`                          |

**Creating a post**: `{ content?, parentId?, quotedPostId?, media?: [{ publicId, type: "IMAGE"|"VIDEO", alt?, width?, height? }], gif?: { url, alt?, width?, height? } }`. It needs at least one of content, media, a GIF or a quote. Content is ≤ 300 characters after trimming; there are at most 4 attachments (including the GIF); alt text is ≤ 1000 characters. `publicId`s must come from your own signed uploads (`odin-book/<yourId>/post/…`), and GIF URLs must be on Giphy. The parent or quoted post must exist and be visible to you.

**Semantics**

- Interactions are idempotent `PUT`/`DELETE`: the response is the resulting state. Retries and double clicks can't corrupt it.
- _Following_ and the profile _posts_ tab are timelines of posts **and reposts**, ordered by event time (`eventAt`, `repostedBy`). _For you_ is chronological keyset pages, ranked within each page.
- Soft-deleted posts disappear from every list and return `404`. Replies written by others survive.
- Blocks hide content both ways. Mutes hide the muted user's posts from the viewer only. Profile lists for a block relationship return `posts: []`; `user.relationship` says why.
- Search uses Postgres full-text and trigram indexes; a query that hits the server-side statement timeout returns `400 bad_request`.

## Uploads

`POST /api/uploads/sign { purpose: "post" | "avatar" | "banner", resourceType?: "image" | "video" }` → `{ uploadUrl, resourceType, fields }`.

The browser uploads straight to Cloudinary: it POSTs multipart to `uploadUrl` with `file` plus **every** entry of `fields` unchanged. The server picks the `public_id` (`odin-book/<userId>/<purpose>/<uuid>`, `overwrite=false`, allowed formats) and signs it. The client then sends the returned `public_id` back as `publicId`. Video is allowed only for `post`. Without the `CLOUDINARY_*` env vars this returns `503 uploads_disabled`, and the demo account gets `403`.

## Users & profile

| Method & path                                     | Query / body                                                                                 | Response                                                                              |
| ------------------------------------------------- | -------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------- |
| `GET /api/user/me`                                |                                                                                              | own `ProfileUser`                                                                     |
| `PATCH /api/user/me`                              | `{ username?, about? (≤160), avatarPublicId?: string\|null, bannerPublicId?: string\|null }` | `AuthUser` (`null` removes the image; old assets are deleted after commit)            |
| `GET /api/user/:handler`                          |                                                                                              | `ProfileUser`                                                                         |
| `GET /api/user/:handler/followers` · `/following` | `cursor`, `limit`                                                                            | `{ users: UserListItem[], nextCursor }` (newest follow first)                         |
| `PUT` / `DELETE /api/user/:id/follow`             |                                                                                              | `{ following, followerCount }`                                                        |
| `PUT` / `DELETE /api/user/:id/mute`               |                                                                                              | `{ muting }`                                                                          |
| `PUT` / `DELETE /api/user/:id/block`              |                                                                                              | `{ blocking }`: blocking also removes follows and notifications between the two users |
| `GET /api/user/me/muted` · `/me/blocked`          | `cursor`, `limit`                                                                            | `{ users: UserListItem[], nextCursor }`                                               |
| `POST /api/user/:id/report`                       | `{ reason? }`                                                                                | `201 { success: true }`                                                               |
| `GET /api/user/search`                            | `query`, `limit`                                                                             | `{ users }`                                                                           |
| `GET /api/user/suggested`                         | `limit`                                                                                      | `{ users }` (excludes you, people you follow, muted and blocked)                      |

## Notifications

| Method & path                                                                                    | Response                                                              |
| ------------------------------------------------------------------------------------------------ | --------------------------------------------------------------------- |
| `GET /api/user/notifications?cursor&limit&filter` (`filter=mentions`: mentions, replies, quotes) | `{ notifications: Notification[], nextCursor, unreadCount, allRead }` |
| `GET /api/user/notifications/unread-count`                                                       | `{ count }`                                                           |
| `POST /api/user/notifications/read-all`                                                          | `{ success: true }`                                                   |

`unreadCount` and the notifications `count` stop at 100; show anything above 99 as 99+.

Notifications from actors you blocked or muted, or who blocked you, are excluded. Likes and reposts are de-duplicated per actor and post, and follows are throttled to one per pair per 24 h.

## Messages

| Method & path                       | Body / query                    | Response                                                                                                        |
| ----------------------------------- | ------------------------------- | --------------------------------------------------------------------------------------------------------------- |
| `GET /api/messages/conversations`   | `cursor`, `limit`               | `{ conversations: [{ user, lastMessage, unreadCount }], nextCursor }`                                           |
| `GET /api/messages/unread-count`    |                                 | `{ count }`                                                                                                     |
| `GET /api/messages/:userId`         | `cursor`, `limit`               | `{ messages: Message[] (oldest → newest), nextCursor }`: `nextCursor` loads **older** messages; no side effects |
| `POST /api/messages/:userId`        | `{ content }` (1–1000, trimmed) | `201 Message`                                                                                                   |
| `POST /api/messages/:userId/read`   |                                 | `{ success: true, readAt }`: marks their messages to you as read and notifies them                              |
| `POST /api/messages/:userId/typing` |                                 | `204`                                                                                                           |

A block in either direction makes loading the thread, sending and typing return `403`. Marking a thread read still works, but no receipt is sent. Targeting yourself returns `400`.

## Realtime (SSE)

`EventSource` can't send an `Authorization` header, so the client first exchanges its JWT for a ticket:

1. `POST /api/realtime/ticket` (bearer auth) → `{ ticket, expiresIn: 60 }`. Tickets are random, single-use and valid for 60 s.
2. `GET /api/realtime/stream?ticket=…` → `text/event-stream`. A bad or expired ticket is a `401` JSON error. More than 5 concurrent streams per user is a `429`.
3. On error or `shutdown`, reconnect with backoff and a **new** ticket (the SPA's `RealtimeProvider` does this).

| Event            | Payload                                              | Sent to                                                                                    |
| ---------------- | ---------------------------------------------------- | ------------------------------------------------------------------------------------------ |
| `connected`      | `{ userId }`                                         | the new stream                                                                             |
| `notification`   | `{ notificationId, type }`                           | the recipient                                                                              |
| `message`        | `{ fromUserId, messageId, message: Message }`        | the recipient                                                                              |
| `message:read`   | `{ fromUserId, readAt }` (`fromUserId` = the reader) | the original sender                                                                        |
| `message:typing` | `{ fromUserId }`                                     | the other participant                                                                      |
| `presence`       | `{ userId, online }`                                 | the user's ≤ 50 most recent DM partners and their own tabs (reference-counted across tabs) |
| `shutdown`       | `{}`                                                 | every stream when the server drains (deploys)                                              |

A comment line (`: ping`) is sent every 15 s as a heartbeat. `GET /api/realtime/presence?ids=a,b` (≤ 100 UUIDs, bearer auth) → `{ online: string[] }` gives the initial presence state. It only answers for you and people you share a DM conversation with, minus anyone in a block relationship with you. Other ids are left out of `online`, the same as someone who is offline.

Events published on one API instance reach streams on every instance through Redis pub/sub. Without Redis, delivery is in-process, which is fine for a single machine.
