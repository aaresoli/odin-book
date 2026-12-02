# Architecture decisions (ADRs)

Short records of the choices that shape security, scale and developer experience, with what is actually implemented. The API contract is in [api.md](api.md); deployment is in [deployment.md](deployment.md).

| #                                                                                       | Decision                                                       |
| --------------------------------------------------------------------------------------- | -------------------------------------------------------------- |
| [001](#adr-001-server-sent-events-with-single-use-tickets)                              | Server-sent events with single-use tickets                     |
| [002](#adr-002-postgres-full-text--trigram-search)                                      | Postgres full-text + trigram search                            |
| [003](#adr-003-bearer-jwt-in-localstorage-with-server-side-revocation-and-a-strict-csp) | Bearer JWT in localStorage, server-side revocation, strict CSP |
| [004](#adr-004-redis-is-optional-and-failures-degrade-instead-of-erroring)              | Redis is optional; failures degrade instead of erroring        |
| [005](#adr-005-shared-zod-contracts-in-shared)                                          | Shared zod contracts in `/shared`                              |
| [006](#adr-006-soft-delete-for-posts)                                                   | Soft delete for posts                                          |
| [007](#adr-007-counters-and-hashtags-maintained-by-postgres-triggers)                   | Counters and hashtags maintained by Postgres triggers          |
| [008](#adr-008-case-insensitive-identity-with-citext)                                   | Case-insensitive identity with `citext`                        |
| [009](#adr-009-opaque-keyset-cursors)                                                   | Opaque keyset cursors                                          |
| [010](#adr-010-signed-direct-uploads-to-cloudinary)                                     | Signed direct uploads to Cloudinary                            |
| [011](#adr-011-idempotent-putdelete-interactions)                                       | Idempotent `PUT`/`DELETE` interactions                         |
| [012](#adr-012-block-and-mute-semantics)                                                | Block and mute semantics                                       |
| [013](#adr-013-read-only-demo-account)                                                  | Read-only demo account                                         |
| [014](#adr-014-own-brand-and-a-token-based-design-system)                               | Own brand and a token-based design system                      |
| [015](#adr-015-migrations-are-append-only-and-the-message-table-hazard)                 | Migrations are append-only (and the `Message` table hazard)    |
| [016](#adr-016-deferred-major-upgrades)                                                 | Deferred major upgrades                                        |

## ADR-001: Server-sent events with single-use tickets

**Context.** Notifications, DMs, typing, read receipts and presence need low-latency delivery to the browser.

**Decision.** One-way SSE from the same Express app (`GET /api/realtime/stream`); every write goes through REST. `EventSource` can't send headers, so the client exchanges its JWT for a random, single-use, 60-second ticket (`POST /api/realtime/ticket`). The long-lived token never appears in a URL or an access log. Streams are capped at 5 per user. A comment heartbeat goes out every 15 s, and on graceful shutdown each stream gets a `shutdown` event before the server closes. The SPA's `RealtimeProvider` keeps one stream per tab and reconnects with jittered backoff and a fresh ticket. Presence is reference-counted across tabs and fanned out only to the user's 50 most recent DM partners.

**Consequences.** There's no separate WebSocket tier, and SSE works through ordinary HTTP proxies. Fly's concurrency limits count connections, so they are sized for long-lived streams (see deployment.md). Redis pub/sub fans events out across instances ([ADR-004](#adr-004-redis-is-optional-and-failures-degrade-instead-of-erroring)).

## ADR-002: Postgres full-text + trigram search

**Context.** Post and user search must stay cheap and self-hosted.

**Decision.** Use Postgres instead of a hosted search service. Posts are matched with `to_tsvector('simple', …)` full-text plus `pg_trgm` similarity. Users are matched with trigram indexes on `username` and `handler::text`. The queries are written to hit those exact index expressions. Each search runs with `SET LOCAL statement_timeout = 2s` and is capped (query 2–100 characters, offset ≤ 500). A timeout returns a friendly `400`. Trends come from the trigger-maintained `PostHashtag` table (last 7 days, ranked by distinct authors).

**Consequences.** No extra service or cost. Ranking and typo tolerance are weaker than Algolia/Meilisearch, which is acceptable at this scale. Indexes Prisma can't express live in SQL migrations, and the rest are declared in `schema.prisma` so the drift check (`npm run db:check-drift`) stays empty.

## ADR-003: Bearer JWT in localStorage, with server-side revocation and a strict CSP

**Context.** The SPA (Vercel) and the API (Fly) are on different origins.

**Decision.** Login returns a JWT that the SPA stores in `localStorage` and sends as `Authorization: Bearer`. A cookie/refresh-token rework was considered and deferred. The hardening:

- Claims are only `{ sub, tv }`. HS256 is pinned, `iss`/`aud` are checked, and tokens expire after 7 days.
- Every request reloads the user. A `tv` that doesn't match `User.tokenVersion` is rejected, so a password change or "log out everywhere" revokes every token immediately. All token failures are `401`.
- In production the API refuses to boot without a strong `JWT_SECRET` (≥ 32 characters).
- bcrypt cost 12, 72-byte password cap, and equalized timing for unknown emails.
- The SPA is served with a strict CSP: `script-src 'self'`, with no inline scripts and an explicit `connect-src` allowlist. It also sends `X-Frame-Options: DENY`, `nosniff`, HSTS and a referrer policy. The app never renders user HTML: links and hashtags are parsed into React elements.

**Consequences.** An XSS could still read the token, which is why the CSP and "no raw HTML" matter. Bearer tokens avoid CSRF. Logs redact `Authorization` and tickets.

## ADR-004: Redis is optional, and failures degrade instead of erroring

**Context.** Several instances need shared rate limits, pub/sub, presence and tickets, but a cache outage shouldn't take the API down.

**Decision.** `REDIS_URL` is optional. When Redis is missing or down:

| Feature               | With Redis                                                       | Without                                        |
| --------------------- | ---------------------------------------------------------------- | ---------------------------------------------- |
| rate limits           | shared Redis store                                               | per-process memory; store errors fail **open** |
| realtime fan-out      | pub/sub across instances                                         | in-process delivery                            |
| SSE tickets, presence | Redis                                                            | process memory                                 |
| view counts           | per-viewer hourly dedupe, flushed by a 1-minute job under a lock | not counted                                    |

The client reconnects with backoff and resubscribes. `/health/ready` reports `redis` so the platform can see it, while `/health` (liveness) stays green.

**Consequences.** Production should always set Redis. Local development works without it.

## ADR-005: Shared zod contracts in `/shared`

**Context.** Validation rules and response types drifted between the apps.

**Decision.** `shared/schemas/*` (zod 4) defines every request body and query: auth, posts, users, messages, pagination, and the reserved-handle list. `shared/types.ts` defines every response shape. The backend validates with `validate(schema, "body" | "query" | "params")` and reads parsed values from `res.locals`. The frontend imports the same schemas for its forms (`@shared/*` path alias) and the same types for its API layer. `extractHashtags` mirrors the SQL trigger.

**Consequences.** One source of truth. `shared/` isn't an npm package (no workspaces yet): both apps resolve it by path, and their `tsconfig` maps `zod` to their own `node_modules`.

## ADR-006: Soft delete for posts

**Decision.** `DELETE /api/post/:id` sets `deletedAt`. Deleted posts vanish from every list and return `404`. Replies written by others survive. A quote of a deleted or hidden post returns `quotedPost: null, quoteUnavailable: true`, and the UI shows "This post is unavailable".

**Consequences.** Threads don't fall apart when someone deletes, and counters stay correct ([ADR-007](#adr-007-counters-and-hashtags-maintained-by-postgres-triggers)). Every post query must use the shared visibility filter (`postVisibilityWhere`).

## ADR-007: Counters and hashtags maintained by Postgres triggers

**Decision.** `Post.likeCount`, `repostCount`, `replyCount`, `bookmarkCount` and `quoteCount` are maintained by triggers on Like/Repost/Bookmark inserts and deletes, and on reply/quote insert, soft-delete and restore. `PostHashtag` rows are maintained by a trigger on post content. Application code never writes these columns. The API maps them to the familiar `_count` object.

**Consequences.** Counts stay exact whatever writes them: the app, the seed, scripts or cascades. Feeds don't need `COUNT(*)` joins. Follower and following counts use indexed queries and are not denormalized.

## ADR-008: Case-insensitive identity with `citext`

**Decision.** `User.email` and `User.handler` are `citext`, so uniqueness and lookups ignore case without app code. The migration aborts with a list of collisions if case-duplicates exist. Reserved handles (`home`, `settings`, `api`, …) are rejected at registration.

## ADR-009: Opaque keyset cursors

**Decision.** Every list paginates with base64url-encoded keyset cursors over `(timestamp, id)`. That includes feeds, profile tabs, replies, followers, interactors, notifications, conversations and DM history. Clients treat cursors as opaque strings.

**Consequences.** There are no skipped or duplicated rows when new items arrive between pages, and deep pages stay fast.

## ADR-010: Signed direct uploads to Cloudinary

**Decision.** The API no longer accepts multipart. `POST /api/uploads/sign` returns signed fields for a server-chosen `public_id` (`odin-book/<userId>/<purpose>/<uuid>`, `overwrite=false`, allowed formats), and the browser uploads straight to Cloudinary. When a post or profile references media, it sends `publicId`s. The server validates them by owner prefix and builds the delivery URLs itself. Replaced avatars and banners are destroyed after the database commit. GIFs must be Giphy URLs.

**Consequences.** No file bytes pass through the API, and nobody can attach someone else's assets. Without `CLOUDINARY_*` the endpoint returns `503 uploads_disabled`, and the UI disables media with an explanation.

## ADR-011: Idempotent `PUT`/`DELETE` interactions

**Decision.** Like, repost, bookmark, follow, mute and block are `PUT` (on) and `DELETE` (off), and the response is the resulting state and count. Concurrent duplicates are safe (no `500` on unique violations). Legacy toggle `POST` routes remain for one release.

**Consequences.** Retries and double clicks can't flip state, and optimistic UI can reconcile with the returned count.

## ADR-012: Block and mute semantics

**Decision.**

- **Block** (either direction) means no interaction at all: no like, repost, bookmark, reply, quote, mention notification, DM, typing or follow. Content is hidden both ways in feeds, search, replies, lists, quotes, notifications and profile posts. Creating a block deletes follows and notifications between the pair.
- **Mute** (viewer → target) hides the target's posts and notifications from the viewer and has no effect on the target.

The helpers in `src/lib/relationships.ts` implement this in one place, and every query uses them.

## ADR-013: Read-only demo account

**Decision.** `User.isDemo` is set by `scripts/ensure-demo-user.ts`, which runs in the Fly release command, and by the seed. The demo account can post text, like, repost, bookmark, follow and DM. It can't edit the profile, change the password, log out all sessions or sign uploads: those return `403 demo_read_only`, and the UI disables them with an explanation.

**Consequences.** Reviewers can try the app with one click, and nobody can lock others out of the shared account.

## ADR-014: Own brand and a token-based design system

**Decision.** The app keeps the familiar three-column social layout but has its own identity: an original raven/open-book mark, the "Odin Book" wordmark, and a gold accent `#F5B83D` with near-black text on gold fills. Colours are CSS-variable tokens exposed through Tailwind (`bg-accent`, `text-muted`, `border-border`, …). Changing the accent means editing one variable. Shared primitives (`Button`, `IconButton`, `Modal`, `ConfirmDialog`, `EmptyState`, `ErrorState`, `Time`, …) live in `odin-book-frontend/src/components/ui/` (see its README), with Radix for dialogs, menus and tabs.

**Consequences.** Consistent focus rings, contrast (WCAG AA) and naming. Light theme is future work.

## ADR-015: Migrations are append-only (and the `Message` table hazard)

**Decision.** Never edit an applied migration. Add a new one (`npx prisma migrate dev --create-only`) and keep `npm run db:check-drift` empty (CI enforces it). Migrations run once per deploy (Fly `release_command`, the compose `migrate` service), never from the app container's start command.

**Known hazard (BE-01).** The 2026-03 history contains `20260320120000_drop_message_model` (`DROP TABLE IF EXISTS "Message"`) followed by a re-create with `IF NOT EXISTS`. A database created **before 2026-03-20** that hasn't applied those migrations would lose every DM on upgrade. Before upgrading such a database:

1. Back up the table: `pg_dump -t '"Message"' …`.
2. Mark the drop as applied without running it: `npx prisma migrate resolve --applied 20260320120000_drop_message_model`.
3. Run `npx prisma migrate deploy`. The forward migration `20261201001100_normalize_message` normalizes the foreign keys and indexes either way.

Hand-written `IF NOT EXISTS` / drop-and-recreate migrations are not a pattern to follow.

## ADR-016: Deferred major upgrades

These major versions are deliberately not adopted yet. Each needs its own migration pass and buys little for this app today:

| Package             | Stays on                  | Deferred |
| ------------------- | ------------------------- | -------- |
| Express             | 4.x                       | 5        |
| Prisma              | 5.x                       | 6 / 7    |
| React               | 18                        | 19       |
| react-router        | 6.30 (v7 future flags on) | 7        |
| Tailwind CSS        | 3.4                       | 4        |
| ESLint              | 9                         | 10       |
| TypeScript          | 5.x                       | 7        |
| Vite                | 6.x                       | 7 / 8    |
| Vitest              | 4.x                       | 5        |
| msw                 | 2.x                       | 3        |
| pino                | 9.x                       | 10       |
| redis (node client) | 5.x                       | 6        |

Dependabot (`.github/dependabot.yml`) proposes grouped minor and patch updates.
