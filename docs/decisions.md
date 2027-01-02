# Architecture decisions (ADRs)

Short records of the choices that shape security, scale and developer experience, with what is actually implemented. The API contract is in [api.md](api.md); deployment is in [deployment.md](deployment.md).

| #                                                                                       | Decision                                                                             |
| --------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------ |
| [001](#adr-001-server-sent-events-with-single-use-tickets)                              | Server-sent events with single-use tickets                                           |
| [002](#adr-002-postgres-full-text--trigram-search)                                      | Postgres full-text + trigram search                                                  |
| [003](#adr-003-bearer-jwt-in-localstorage-with-server-side-revocation-and-a-strict-csp) | Bearer JWT in localStorage, server-side revocation, strict CSP                       |
| [004](#adr-004-redis-is-optional-and-failures-degrade-instead-of-erroring)              | Redis is optional; failures degrade instead of erroring                              |
| [005](#adr-005-shared-zod-contracts-in-shared)                                          | Shared zod contracts in `/shared`                                                    |
| [006](#adr-006-soft-delete-for-posts)                                                   | Soft delete for posts                                                                |
| [007](#adr-007-counters-and-hashtags-maintained-by-postgres-triggers)                   | Counters and hashtags maintained by Postgres triggers                                |
| [008](#adr-008-case-insensitive-identity-with-citext)                                   | Case-insensitive identity with `citext`                                              |
| [009](#adr-009-opaque-keyset-cursors)                                                   | Opaque keyset cursors                                                                |
| [010](#adr-010-signed-direct-uploads-to-cloudinary)                                     | Signed direct uploads to Cloudinary                                                  |
| [011](#adr-011-idempotent-putdelete-interactions)                                       | Idempotent `PUT`/`DELETE` interactions                                               |
| [012](#adr-012-block-and-mute-semantics)                                                | Block and mute semantics                                                             |
| [013](#adr-013-read-only-demo-account)                                                  | Read-only demo account                                                               |
| [014](#adr-014-own-brand-and-a-token-based-design-system)                               | Own brand and a token-based design system                                            |
| [015](#adr-015-migrations-are-append-only-and-the-message-table-hazard)                 | Migrations are append-only (and the `Message` table hazard)                          |
| [016](#adr-016-deferred-major-upgrades)                                                 | Deferred major upgrades                                                              |
| [017](#adr-017-performance-architecture)                                                | Performance architecture: one-statement reads, speculative auth, waterfall-free boot |
| [018](#adr-018-hybrid-semantic-post-search-with-pgvector-and-rrf)                       | Hybrid semantic post search with pgvector, CPU worker embeddings, and RRF            |

## ADR-001: Server-sent events with single-use tickets

**Context.** Notifications, DMs, typing, read receipts and presence need low-latency delivery to the browser.

**Decision.** One-way SSE from the same Express app (`GET /api/realtime/stream`); every write goes through REST. `EventSource` can't send headers, so the client exchanges its JWT for a random, single-use, 60-second ticket (`POST /api/realtime/ticket`). The long-lived token never appears in a URL or an access log. Streams are capped at 5 per user. A comment heartbeat goes out every 15 s, and on graceful shutdown each stream gets a `shutdown` event before the server closes. The SPA's `RealtimeProvider` keeps one stream per tab and reconnects with jittered backoff and a fresh ticket. Presence is reference-counted across tabs and fanned out only to the user's 50 most recent DM partners.

**Consequences.** There's no separate WebSocket tier, and SSE works through ordinary HTTP proxies. Fly's concurrency limits count connections, so they are sized for long-lived streams (see deployment.md). Redis pub/sub fans events out across instances ([ADR-004](#adr-004-redis-is-optional-and-failures-degrade-instead-of-erroring)).

## ADR-002: Postgres full-text + trigram search

**Context.** Post and user search must stay cheap and self-hosted.

**Decision.** Use Postgres instead of a hosted search service. Posts are matched with `to_tsvector('simple', …)` full-text plus `pg_trgm` similarity. Users are matched with trigram indexes on `username` and `handler::text`. The queries are written to hit those exact index expressions. The post document is a stored generated column (`Post.searchVector`, GIN-indexed), so neither the filter nor the ranking re-parses content. Only the newest 600 matches are ranked (relevance + engagement + recency), which bounds the work per request however common the term is. Searches run as one statement on a small dedicated connection pool whose connections carry `statement_timeout = 2s` (a bulkhead: slow searches can't starve feeds), and are capped (query 2–100 characters, offset ≤ 500). A timeout returns a friendly `400`. Trends come from the trigger-maintained `PostHashtag` table (last 7 days, ranked by distinct authors).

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

| Feature               | With Redis                                                        | Without                                        |
| --------------------- | ----------------------------------------------------------------- | ---------------------------------------------- |
| rate limits           | shared Redis store                                                | per-process memory; store errors fail **open** |
| realtime fan-out      | pub/sub across instances                                          | in-process delivery                            |
| SSE tickets, presence | Redis                                                             | process memory                                 |
| view counts           | per-viewer hourly dedupe, flushed every 5 s by a job under a lock | not counted                                    |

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

**Consequences.** Counts stay exact whatever writes them: the app, the seed, scripts or cascades. Feeds don't need `COUNT(*)` joins. `User.followerCount` / `followingCount` are maintained the same way (statement-level triggers on `Follows`); profiles, user lists and "who to follow" ranking read them instead of counting.

## ADR-008: Case-insensitive identity with `citext`

**Decision.** `User.email` and `User.handler` are `citext`, so uniqueness and lookups ignore case without app code. The migration aborts with a list of collisions if case-duplicates exist. Reserved handles (`home`, `settings`, `api`, …) are rejected at registration.

## ADR-009: Opaque keyset cursors

**Decision.** Paginated lists use base64url-encoded keyset cursors over `(timestamp, id)`. That includes feeds, profile tabs, replies, followers, interactors, notifications, conversations and DM history. Post search is the exception: it is ordered by a computed rank, which has no stable key to continue from, so its cursor holds an offset, capped at 500 ([ADR-002](#adr-002-postgres-full-text--trigram-search)). Clients treat cursors as opaque strings.

**Consequences.** Keyset lists have no skipped or duplicated rows when new items arrive between pages, and deep pages stay fast. Search results can shift between pages, and the cap keeps its deepest page cheap.

## ADR-010: Signed direct uploads to Cloudinary

**Decision.** The API no longer accepts multipart. `POST /api/uploads/sign` returns signed fields for a server-chosen `public_id` (`odin-book/<userId>/<purpose>/<uuid>`, `overwrite=false`, allowed formats), and the browser uploads straight to Cloudinary. When a post or profile references media, it sends `publicId`s. The server validates them by owner prefix and builds the delivery URLs itself. Replaced avatars and banners are destroyed after the database commit. GIFs must be Giphy URLs.

**Consequences.** No file bytes pass through the API, and nobody can attach someone else's assets. Without `CLOUDINARY_*` the endpoint returns `503 uploads_disabled`, and the UI disables media with an explanation.

## ADR-011: Idempotent `PUT`/`DELETE` interactions

**Decision.** Like, repost, bookmark, follow, mute and block are `PUT` (on) and `DELETE` (off), and the response is the resulting state and count. Concurrent duplicates are safe (no `500` on unique violations). The `POST` toggle routes that came before them were kept for one release and are gone.

Like/repost/bookmark run as one call to the `odin_set_interaction` SQL function (visibility check, user-pair lock, block re-check, idempotent write, notification, counter), so each costs one database round trip instead of ~10.

**Consequences.** Retries and double clicks can't flip state, and optimistic UI can reconcile with the returned count. The interaction rules live in SQL (migration `20261203000400_interaction_function`); changing them means a new migration.

## ADR-012: Block and mute semantics

**Decision.**

- **Block** (either direction) means no interaction at all: no like, repost, bookmark, reply, quote, mention notification, DM, typing or follow. Content is hidden both ways in feeds, search, replies, lists, quotes, notifications and profile posts. Creating a block deletes follows and notifications between the pair.
- **Mute** (viewer → target) hides the target's posts and notifications from the viewer and has no effect on the target.

The helpers in `src/lib/relationships.ts` implement this in one place, and every query uses them.

## ADR-013: Read-only demo account

**Decision.** `User.isDemo` is set by `scripts/ensure-demo-user.ts`, which runs in the Fly release command, and by the seed. The demo account can post text, like, repost, bookmark, follow and DM. It can't edit the profile, change the password, log out all sessions or sign uploads: those return `403 demo_read_only`, and the UI disables them with an explanation.

**Consequences.** Reviewers can try the app with one click, and nobody can lock others out of the shared account.

## ADR-014: Own brand and a token-based design system

**Decision.** The app keeps the familiar three-column social layout but has its own identity: an original raven/open-book mark, the "Odin Book" wordmark, and a gold accent `#F5B83D` with near-black text on gold fills. Colours are CSS-variable tokens exposed through Tailwind (`bg-accent`, `text-muted`, `border-border`, …). Shared primitives (`Button`, `IconButton`, `Modal`, `ConfirmDialog`, `EmptyState`, `ErrorState`, `Time`, …) live in `odin-book-frontend/src/components/ui/` (see its README), with Radix for dialogs, menus and tabs.

**Themes.** Settings offers System (the default), Light and Dark. Dark is the original look, defined in `@theme`; the light values override the same variables in `src/index.css`, so components have no per-theme classes.

- _System_ stores nothing and is pure CSS (`prefers-color-scheme`). A choice is kept in localStorage (`odin_book:theme`) and applied as `data-theme` on `<html>`; other tabs follow through the `storage` event. When storage is blocked, the choice lasts until the tab reloads.
- `public/theme.js` applies a saved choice before the first paint. It is a blocking script in `<head>`: `boot.ts` is async and would flash, and the CSP (`script-src 'self'`) rules out an inline script. It is under 500 bytes and served with `max-age=3600, stale-while-revalidate`, so a repeat visit does not wait for it. It must stay in step with `src/shared/lib/theme.ts` (a unit test runs both).
- Gold is 1.8:1 on white, so `accent` is for fills only. Text, icons, focus rings and selection borders use `accent-ink`, which equals the accent in the dark theme and is a dark amber (6.3:1) in the light one. Hover fills use `tint` with an alpha: white in dark, black in light.
- Some things are dark in both themes on purpose: controls on top of photos and videos, and the backdrops behind dialogs.
- `site.webmanifest` can't vary by theme. Its colours stay black, so an installed app's splash screen is dark; the page's own `theme-color` takes over once it loads.

**Consequences.** Consistent focus rings, contrast (WCAG AA in both themes) and naming. A new colour needs a value for each theme. A rebrand also has to pick an `accent-ink` that passes on white.

## ADR-015: Migrations are append-only (and the `Message` table hazard)

**Decision.** Never edit an applied migration. Add a new one (`npx prisma migrate dev --create-only`) and keep `npm run db:check-drift` empty (CI enforces it). Migrations run once per deploy (Fly `release_command`, the compose `migrate` service), never from the app container's start command.

**Known hazard (BE-01).** The 2026-03 history contains `20260320120000_drop_message_model` (`DROP TABLE IF EXISTS "Message"`) followed by a re-create with `IF NOT EXISTS`. A database created **before 2026-03-20** that hasn't applied those migrations would lose every DM on upgrade. Before upgrading such a database:

1. Back up the table: `pg_dump -t '"Message"' …`.
2. Mark the drop as applied without running it: `npx prisma migrate resolve --applied 20260320120000_drop_message_model`.
3. Run `npx prisma migrate deploy`. The forward migration `20261201001100_normalize_message` normalizes the foreign keys and indexes either way.

Hand-written `IF NOT EXISTS` / drop-and-recreate migrations are not a pattern to follow.

## ADR-016: Deferred major upgrades

These major versions are deliberately not adopted yet. Each needs its own migration pass and buys little for this app today:

| Package          | Stays on | Deferred |
| ---------------- | -------- | -------- |
| Prisma           | 5.x      | 6 / 7    |
| ESLint (web app) | 9        | 10       |
| TypeScript       | 6.0      | 7        |

React 19, Tailwind 4, msw 3 and pino 10 were on this list until December 29, 2026, when they were adopted together. `@emoji-mart/react` has no React 19 release, so `package.json` overrides its React version. Tailwind 4 needs Safari 16.4, Chrome 111 or Firefox 128 and later.

TypeScript 6.0 was adopted on December 29, 2026. TypeScript 7 waits because `typescript-eslint` supports versions below 6.1.

The API already uses ESLint 10. The web app waits because `eslint-plugin-react` and `eslint-plugin-jsx-a11y` do not support ESLint 10 yet.

Dependabot (`.github/dependabot.yml`) proposes grouped minor and patch updates.

## ADR-017: Performance architecture

**Context.** The API benchmark uses about 5,000 users and 270,000 post rows, including replies and quotes, with 1 ms of injected database latency each way. The browser benchmark uses a 40 ms RTT, a 12 Mbps download link and 4× CPU throttling. Most of the original delay came from roughly 15 queries per feed page, a blocking database lookup before each handler, a Redis round trip for rate-limit checks, and a chain of JavaScript downloads before the browser could start the first page request.

**Decision.**

- **SQL reads.** Feeds, profiles, user lists, notifications, DMs and search build their JSON in Postgres (`json_build_object`/`json_agg`, `post.serializer.ts`, `lib/serializers/user.ts`) and run on a `pg` pool (`db/sql.ts`). Most hot reads use a single data statement. Prisma handles general writes, transactions and migrations.
- **Concurrent auth on reads.** For `GET`/`HEAD` the JWT is verified, then the handler runs concurrently with the user lookup. The response is held until the lookup succeeds and replaced by the auth error if it fails (`middleware/auth.ts`). Writes wait for the lookup. Post reads wait for auth before recording a view.
- **Deferred coarse rate limits.** The per-IP API limiter and the per-user "any write" cap decide from the last count they saw and update Redis in the background. Sensitive and specific limiters (login, register, posting, DMs…) still wait for the store. Realtime events are published after commit without the response waiting for Redis's acknowledgement.
- **Writes as one round trip.** Like/repost/bookmark run in one plpgsql function (`odin_set_interaction`: visibility and block checks, the row, the counter and the notification under the same advisory lock as the JS paths).
- **Timelines pick their plan by fan-out.** A single owner (a profile) reads by equality. A following feed reads each followed account's newest posts with a `LATERAL` index probe when it follows ≤100 accounts, and walks the global time index with a hashed membership test above that; one-time filters on the source count switch branches at run time (`feed.service.ts`).
- **Planner settings for short queries.** The `pg` pools turn JIT off (it compiled the timeline's never-run branches for ~50 ms because their estimated cost crossed `jit_above_cost`) and use named prepared statements keyed by a hash of the SQL (`DB_PREPARE=0` disables them), which skips re-parsing and cut ~25 ms from the summed API p50s.
- **Search reads only what it ranks.** Post search ranks the newest 600 matches with `ts_rank` (`ts_rank_cd` cost as much as finding the candidates). User search reads candidates in similarity order from GiST trigram indexes (KNN `<->`) instead of scoring every match.
- **Read tunnel for cross-origin reads.** Browsers preflight every new URL that carries an `Authorization` header. The SPA sends its in-app reads through `POST /api/read {path}` (rewritten in place into the `GET`, `middleware/readTunnel.ts`), so one preflight, cached for 2 h and warmed at idle, covers all of them. The client keeps its own `ETag` cache for those reads, so unchanged data is still a bodyless `304`. First-load requests stay plain `GET`s: they preflight in parallel with the bundle download anyway, and repeat visits revalidate them through the HTTP cache. Same-origin deployments don't tunnel.
- **Early data and route code.** `src/boot.ts` starts the session and page requests as soon as the HTML arrives, including when `/` redirects to `/home`. `apiFetch` adopts those responses. The signed-in shell and frequent pages load with the entry bundle. The boot script can also preload the current lazy route using the build's chunk map. Declarative React Router renders routes, with code and data prefetch on navigation or link intent. A static boot screen is painted from `index.html`.
- **Less JavaScript at startup.** Zod loads with forms. Radix menus, dialogs and the account drawer load on idle or interaction. Sonner loads on the first toast. Assets are precompressed with gzip and Brotli. Layout regions render and fetch data only at widths that show them, so a phone skips both sidebars. The production build uses Preact via `preact/compat` and React Router's production bundle. Development and unit tests still use React, and `SPA_RUNTIME=react` is available for production-build comparisons.
- **Less first-render work.** `InfiniteList` starts with six rows on timelines. A thread starts with its focal post, composer and first reply, then renders the rest of the replies. Lists use an intersection sentinel to fetch the next page. Plain tab panels avoid Radix's per-panel `Presence` style recalculations. The en-US date and count paths avoid initialising `Intl` for common formats. Inter is split into a 19 KiB core and a Latin remainder loaded via `unicode-range`.

**Consequences.** For-you feed p50 fell from 58.5 ms to 6.5 ms, and the sum of 24 API median latencies fell from 1,188 ms to 140 ms, with 2.6× the throughput. The browser results are recorded in [the benchmark report](../bench/README.md). Read queries are maintained in SQL. Read handlers need to call `currentUser(req)` before using profile fields or triggering side effects. Keep the boot request list in sync with the routes it mirrors. Tunnelled reads rely on the client's in-memory `ETag` cache. Long scrolls keep loaded rows in the DOM, and transaction-mode connection poolers need `DB_PREPARE=0` when they lack prepared-statement tracking.

## ADR-018: Hybrid semantic post search with pgvector and RRF

**Context.** Post search ([ADR-002](#adr-002-postgres-full-text--trigram-search)) matches exact tokens (`to_tsvector('simple', …)`), substrings (`ILIKE` with `pg_trgm`), and author handles/names. Paraphrases and synonym queries miss relevant posts (for example, searching "slow database queries" misses a post about "optimizing Postgres latency with indexes"). At the same time:

- Local development and CI run plain `postgres:16-alpine` without the `pgvector` extension, and `npm run db:check-drift` enforces an empty diff between `prisma/migrations/` and `prisma/schema.prisma`.
- Hot writes on `"Post"` rely on `fillfactor = 90` HOT updates for every like, repost, bookmark, reply, and view (`20261229000200_database_growth`).
- The API must run without paid APIs, Hugging Face tokens, GPUs, or a required extra server, and the Express event loop must stay responsive for feeds, DMs, and SSE.
- The frontend bundle is tightly budgeted (`npm run check:bundle`), so no embedding code or weights may enter the browser bundle.

**Decision.** Add optional hybrid semantic post search behind `SEMANTIC_SEARCH_ENABLED` (default `false`):

1. **Embedding model and runtime.** Use a small openly licensed English sentence-embedding model running locally on CPU in a dedicated Node `worker_threads` worker, loaded lazily only when `SEMANTIC_SEARCH_ENABLED=true`. Default model: `Xenova/all-MiniLM-L6-v2` (Apache-2.0, 384 dimensions, quantized int8 ONNX, ~23 MB, no API key or token). Running inference in a worker thread instead of on the main thread keeps tokenization and ONNX execution from blocking Express request handling, allows strict per-query timeouts by falling back immediately if the worker is slow, and keeps memory overhead at zero when the flag is off. The package lives only in `odin-book-backend/package.json` — never in `shared/` or `odin-book-frontend/`.
   - **Alternative considered:** a separate embedding service (e.g. Hugging Face TEI). Rejected as the default because it adds a second required runtime service and cost to Fly.io deployments; an in-process worker thread keeps deployment single-service while staying off the event loop.
   - **Runtime backend:** prefer `@huggingface/transformers` on Node with CPU inference; if Alpine/musl lacks prebuilt native `onnxruntime-node` binaries, either switch the backend Docker stage to `node:22.24-slim` (glibc, keeping the Node minor version aligned with `.nvmrc`) or use the WASM backend where native binaries are unavailable.
2. **Database layout in a separate `odin_semantic` schema.** Keep vectors out of `"Post"` and out of `public` by creating:
   - `odin_semantic.post_embedding` (`postId` PK FK → `public."Post"(id) ON DELETE CASCADE`, `embedding vector(384) NOT NULL`, `model text NOT NULL`, `contentHash text NOT NULL`, `embeddedAt timestamptz NOT NULL DEFAULT now()`), indexed with HNSW (`vector_cosine_ops`, `m = 16`, `ef_construction = 64`).
   - `odin_semantic.embedding_job` (`postId` PK FK → `public."Post"(id) ON DELETE CASCADE`, `attempts int NOT NULL DEFAULT 0`, `nextAttemptAt timestamptz NOT NULL DEFAULT now()`, `lastError text`, `createdAt`/`updatedAt timestamptz`), with a partial index on `"nextAttemptAt" WHERE "attempts" < 5`.
   - **Why a separate table instead of a column on `"Post"`?** A 384-dim `float4` vector is ~1.5 KB per row. Storing it on `"Post"` would bloat heap pages and defeat HOT updates for counter increments. A side table keeps `"Post"` compact, lets embeddings be rebuilt or dropped independently, and leaves feed/profile/DM queries untouched.
   - **Why a Postgres-backed job table instead of Redis?** Redis is optional ([ADR-004](#adr-004-redis-is-optional-and-failures-degrade-instead-of-erroring)), and durable retries with `FOR UPDATE SKIP LOCKED` work safely across multiple API instances without extra infrastructure.
3. **Migrations that work with and without pgvector.** Add a guarded migration that checks `pg_extension` / `pg_available_extensions` for `vector`:
   - On plain `postgres:16-alpine` (local dev, CI), the migration records cleanly as applied and creates nothing.
   - On Postgres with `pgvector` available, it enables `vector` (handling insufficient privilege cleanly if an admin must enable it) and creates the `odin_semantic` schema, tables, and indexes.
   - Because Prisma's `migrate diff` inspects `public` by default and `odin_semantic` is separate, `npm run db:check-drift` remains empty on **both** plain Postgres and pgvector Postgres.
   - The exact same idempotent DDL lives in a shared helper invoked by `npm run embeddings:setup` (and documented for databases that gain `pgvector` after migrations were already applied).
4. **Background embedding, edits, deletes, and backfill.**
   - Only live top-level posts (`"parentId" IS NULL AND "deletedAt" IS NULL`) with non-empty content are embedded, matching the scope of `GET /api/post/search`.
   - `createPost` and `editPost` enqueue the post in `odin_semantic.embedding_job` best-effort after commit (never failing the write if enqueue fails or the schema is absent). Edits reset `attempts = 0` and `nextAttemptAt = now()`; the worker hashes normalized content (`sha256`) and skips re-embedding when `(model, contentHash)` already matches.
   - If a post is edited while an embedding is in flight, the job deletion checks `"updatedAt"` so the newer edit is still processed.
   - Soft deletes (`deletePost`) remove rows from `post_embedding` and `embedding_job` best-effort; search always enforces `p."deletedAt" IS NULL` regardless.
   - Failures retry with exponential backoff up to 5 attempts, storing `lastError`.
   - A bounded, resumable CLI (`npm run embeddings:backfill`) processes posts in `id ASC` keyset order with `--batch-size`, `--limit`, `--cursor`, `--model`, and `--force`.
5. **Hybrid search with Reciprocal Rank Fusion (RRF) and safe fallback.**
   - `GET /api/post/search` keeps its existing request validation, pagination contract (offset cursor capped at `MAX_SEARCH_OFFSET = 500`), visibility rules (`deletedAt IS NULL`, `parentId IS NULL`, bidirectional blocks, mutes), and `search` pool (`statement_timeout = 2s`, `prepare: false`).
   - When `SEMANTIC_SEARCH_ENABLED=false`, `searchPosts` runs the exact existing SQL query without loading the worker or touching `odin_semantic`.
   - When enabled, query embeddings are cached briefly in a small bounded LRU (helping pagination and repeats) and computed in the worker with a strict timeout (`EMBEDDING_QUERY_TIMEOUT_MS`, default 250 ms).
   - If embedding fails, times out, or `odin_semantic.post_embedding` is unavailable, search falls back transparently to today's lexical query.
   - When a query embedding succeeds, one SQL statement runs both bounded branches:
     - **Lexical branch:** existing FTS + `pg_trgm` `ILIKE` + author match query, newest `SEARCH_CANDIDATES` (600) visible live top-level posts, ranked as today.
     - **Semantic branch:** HNSW cosine lookup on `odin_semantic.post_embedding` filtered to the current `model`, live top-level posts, visible authors, and similarity ≥ `SEMANTIC_SEARCH_MIN_SIMILARITY`, capped at a bounded candidate limit (150). Runs inside a short transaction on the `search` pool with `SET LOCAL hnsw.ef_search` set to at least the candidate limit (capped at 1,000), plus `SET LOCAL hnsw.iterative_scan = 'relaxed_order'` and `SET LOCAL hnsw.max_scan_tuples` (capped at 5,000) when `pg_extension.extversion >= 0.8` (checked via `pg_extension` rather than `pg_settings`, because `hnsw.*` GUCs are unregistered until `vector.so` loads on a connection). `SET LOCAL` prevents leakage onto pooled connections; `sem_ranked` re-sorts by exact cosine distance after `relaxed_order`.
     - **Fusion:** Reciprocal Rank Fusion `score = 1 / (k + rank_lex) + w_sem / (k + rank_sem)` (with `k` and `w_sem` configurable and tuned on a held-out dev split only), tie-broken by `createdAt DESC, id DESC`.
   - **Trade-off vs reranking/blending raw scores:** RRF uses only ranks, so incompatible score scales (`ts_rank + engagement - recency` vs cosine similarity) do not need fragile min-max normalization, and pure semantic matches still surface when lexical recall is zero.
6. **Evaluation discipline.** Quality is measured on a committed corpus and ≥60 pre-registered queries (paraphrases, exact words, typos, hashtags) split into `dev` and `test`, tuning only on `dev` and reporting recall@10 and nDCG@10 with confidence intervals and per-type breakdowns (including regressions). AI-written labels are explicitly disclosed as not human-reviewed.

**Consequences.**

- Default deployments behave identically to before, with zero extra RAM, startup time, or DB objects on plain `postgres:16-alpine`.
- Enabling semantic search requires `pgvector` on Postgres, running `npm run embeddings:backfill` for existing posts, sufficient container memory for the ONNX runtime (measured before recommending a Fly VM size), and `SEMANTIC_SEARCH_ENABLED=true`.
- When the embedding worker is cold, slow, or failing, or when Postgres lacks `pgvector`, users still get existing full-text and trigram search instead of errors.
- Rolling back is a single env change (`SEMANTIC_SEARCH_ENABLED=false`).
