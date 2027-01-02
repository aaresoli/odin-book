# Odin Book

[![CI](https://github.com/aaresoli/odin-book/actions/workflows/ci.yml/badge.svg)](https://github.com/aaresoli/odin-book/actions/workflows/ci.yml)

**A full-stack social network: posts, threads, quotes, real-time DMs and notifications.** It's built as a portfolio project with production habits: a typed REST + SSE API on Express/Prisma/Postgres/Redis, a React SPA with its own design system, shared zod contracts, and Playwright tests against production builds.

![Odin Book home feed: the sidebar with unread badges, a "For you" feed with an image post, trending hashtags and suggestions](docs/screenshots/home.png)

Measured on a seeded database with about 5,000 users and 270,000 posts, before and after the performance work ([method and full results](bench/README.md)):

- **264 ms** until the home feed shows content on a cold load, down from 900 ms ([browser benchmark](bench/README.md#browser): phone viewport, 40 ms RTT, 12 Mbps, 4× CPU throttling).
- **140 ms** for the sum of 24 median API latencies, down from 1,188 ms ([API benchmark](bench/README.md#api)).
- **2,466 requests per second** at 32 concurrent clients, up from 950 ([API benchmark](bench/README.md#api)).

## What was hard

- **Fast feeds.** A feed page took about 15 queries. It now builds its JSON in one Postgres statement and picks its plan by how many accounts you follow ([ADR-017](docs/decisions.md#adr-017-performance-architecture)).
- **Live updates without a token in the URL.** `EventSource` can't send headers, so the client trades its JWT for a single-use, 60-second ticket ([ADR-001](docs/decisions.md#adr-001-server-sent-events-with-single-use-tickets)).
- **Running without Redis.** Rate limits, presence and live events fall back to one process instead of failing ([ADR-004](docs/decisions.md#adr-004-redis-is-optional-and-failures-degrade-instead-of-erroring)).
- **Exact counters.** Likes, replies and followers are counted by Postgres triggers, so they stay right whatever writes the rows ([ADR-007](docs/decisions.md#adr-007-counters-and-hashtags-maintained-by-postgres-triggers)).
- **Double clicks and retries.** Likes, reposts and follows are idempotent, and safe when the same request arrives twice at once ([ADR-011](docs/decisions.md#adr-011-idempotent-putdelete-interactions)).

> **Try it:** sign in with the demo account `demo@example.com` / `123456789` (the login page has a one-click "Try the demo account" button). The demo account is read-only for identity settings and uploads. Run it locally in a few minutes with the [quick start](#quick-start).

## Screenshots

| Thread with owner analytics                                                                                                 | Profile                                                                                                                                                                                                             |
| --------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| ![A post with view, like, repost and bookmark analytics cards, and replies below](docs/screenshots/thread.png)              | ![Maya Chen's profile: banner, bio, follow state, "Follows you" and the Posts / Replies / Media tabs](docs/screenshots/profile.png)                                                                                 |
| **Direct messages: typing indicator and read receipt**                                                                      | **Notifications**                                                                                                                                                                                                   |
| ![A DM thread with day separators, "Seen" under the last message and "Maya Chen is typing…"](docs/screenshots/messages.png) | ![Mixed notifications: likes, a new follower, a quote and a mention](docs/screenshots/notifications.png)                                                                                                            |
| **Quote composer**                                                                                                          | **Mobile (390 × 844)**                                                                                                                                                                                              |
| ![The composer dialog quoting a post with an image](docs/screenshots/composer.png)                                          | <img src="docs/screenshots/mobile-home.png" alt="Mobile home feed with the bottom tab bar" width="48%"> <img src="docs/screenshots/mobile-thread.png" alt="Mobile thread view with the reply composer" width="48%"> |

Every image is a real capture of the seeded app, regenerated with one command (`npm run screenshots` in `e2e/`, see [CONTRIBUTING](CONTRIBUTING.md#readme-screenshots)).

## Features

- **Posts and threads**: text, up to 4 images or a video, GIFs (Giphy), alt text, replies, quotes, reposts, likes, bookmarks, edit (with an "Edited" label), soft delete, reports, over-limit text highlighting, linkified URLs, @mentions and #hashtags.
- **Timelines**: _For you_ and _Following_ (including reposts with "X reposted"), profile tabs (posts, replies, media and an owner-only likes tab), hashtag feeds, trends (last 7 days, ranked by distinct authors) and search. Feeds and lists scroll infinitely with keyset pagination; ranked search uses a capped offset.
- **Real time over SSE**: live notifications and DMs, unread badges (sidebar, mobile tabs and the document title), typing indicators, read receipts and online presence. On wide screens, Messages shows the conversation list and the thread side by side.
- **Social graph and safety**: follow, mute (with undo) and block (with confirmation; hides everything both ways) from profiles and post menus, muted and blocked lists in Settings, and owner-only likes.
- **Account**: change password (signs out other sessions), log out everywhere, a keyboard-shortcuts toggle, a light and a dark theme (or whichever the device uses), and a read-only demo account.
- **Accessibility and UX**: keyboard shortcuts (`?` lists them), visible focus rings, Radix dialogs, menus and tabs with focus management, live regions, reduced motion, skeletons with empty and error states, and confirmations for destructive actions. Layout is responsive from 320 px phones (bottom tabs, full-screen composer) to wide desktops.

## Architecture

```mermaid
flowchart LR
  subgraph Browser
    SPA["React SPA<br/>(Vercel or nginx)"]
  end
  SPA -- "REST + Bearer JWT" --> API["Express API<br/>(Fly.io)"]
  SPA -- "SSE (single-use ticket)" --> API
  SPA -- "signed direct upload" --> CDN[(Cloudinary)]
  SPA -- "GIF search" --> Giphy[(Giphy)]
  API --> PG[("PostgreSQL 16<br/>triggers · FTS · pg_trgm")]
  API <--> Redis[("Redis 7<br/>pub/sub · rate limits · presence · views")]
  API -- "sign / destroy" --> CDN
```

- **API** (`odin-book-backend`): Express 5 + TypeScript in modules (auth, posts, users, profile, notifications, messages, uploads, realtime). Prisma 5 on Postgres, Redis for pub/sub and shared state, pino logs with request ids, optional Sentry.
- **SPA** (`odin-book-frontend`): React 19 + Vite, shipped on Preact (`preact/compat`) in production builds. TanStack Query (one cache, optimistic updates with rollback), React Router 7, Tailwind with design tokens, Radix primitives, Sonner, optional Sentry.
- **Contracts** (`shared/`): zod 4 request schemas and response types that both apps import.
- **Data model**: post, follower and following counters and hashtags maintained by Postgres triggers, soft-deleted posts, `citext` emails and handles, and keyset cursors for every paginated list except ranked search.
- **Performance**: hot reads build their JSON in Postgres while authentication runs in parallel. The SPA starts its first API requests while the bundle downloads. In the benchmark, the cold home page is ready in under 300 ms (down from 900 ms), with 57% fewer bytes. The sum of 24 API medians fell from 1,188 ms to 140 ms. [Architecture](docs/decisions.md#adr-017-performance-architecture) · [Benchmarks](bench/README.md)

Details: [API reference](docs/api.md) (OpenAPI 3.1 at `GET /api/openapi.json`) · [architecture decisions](docs/decisions.md) · [deployment](docs/deployment.md).

## Tech stack

| Layer    | Tools                                                                                                                                                           |
| -------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Frontend | React 19 (Preact compat in production), TypeScript, Vite 8, TanStack Query 5, React Router 7, Tailwind CSS 4, Radix UI, emoji-mart, Sonner, Inter (self-hosted) |
| Backend  | Node 22, Express 5, TypeScript, Prisma 5, PostgreSQL 16, Redis 7, zod 4, pino, bcrypt, Cloudinary, Sentry                                                       |
| Testing  | Vitest + Supertest (API, against a real Postgres), Vitest + Testing Library + MSW (SPA), Playwright (e2e on production builds)                                  |
| Delivery | GitHub Actions, Docker (multi-stage, non-root), Fly.io (API), Vercel or nginx (SPA), Dependabot                                                                 |

## Security model

- **Auth**: short-claim JWTs (`sub`, `tv`), pinned HS256 with issuer and audience checks, and a 7-day expiry. The user is reloaded on every request, and a token-version check means a password change or "log out everywhere" revokes all sessions instantly.
- **Passwords**: bcrypt cost 12, 8–72 bytes, equalized timing for unknown accounts, and a per-account login limiter.
- **Realtime**: SSE uses 60-second single-use tickets, so the JWT never appears in a URL. Streams are capped at 5 per user.
- **Authorization**: block and mute rules are enforced in one helper module for every query. Likes are owner-only, and bookmarks never leak.
- **Uploads**: the server picks and signs every Cloudinary `public_id`. Clients can only attach media under their own prefix, and the API never accepts file bytes.
- **Browser**: a strict CSP (`script-src 'self'`, explicit `connect-src`, `frame-ancestors 'none'`), `nosniff`, a referrer policy, HSTS on Vercel (behind your own TLS proxy for the nginx image), and no raw HTML rendering.
- **Platform**: per-user and per-IP rate limits that fail open on Redis errors, env validation (production refuses weak secrets), a uniform error envelope without stack traces, redacted logs, and non-root containers.

> **Giphy key:** an older revision of the frontend contained a hard-coded Giphy API key. Treat that key as public: **rotate it** in the Giphy dashboard and supply the new one only through `VITE_GIPHY_API_KEY`. Without a key the GIF button is disabled and explains why.

## Quick start

Prerequisites: Node 22 (`.nvmrc`), and Docker for Postgres + Redis (or your own PostgreSQL 16 and, optionally, Redis 7).

```bash
npm run setup                     # npm ci in the root and all three packages + prisma generate
npm run db:up                     # Postgres + Redis from compose.local.yml (localhost only)

cp odin-book-backend/.env.example odin-book-backend/.env
cp odin-book-frontend/.env.example odin-book-frontend/.env
(cd odin-book-backend && npx prisma migrate deploy && npm run db:seed)

npm run dev                       # API http://localhost:3000 · app http://localhost:5173
```

Sign in as `demo@example.com` / `123456789` (read-only demo), or as any seeded persona with full access, e.g. `maya_codes@example.com` / `password123`. Media uploads need `CLOUDINARY_*` in the backend `.env`, and GIFs need `VITE_GIPHY_API_KEY` in the frontend `.env`. Without them the UI explains why those buttons are disabled.

The whole stack in production mode (nginx SPA, API, migrations, Postgres, Redis) runs with Docker Compose; it requires three secrets ([details](docs/deployment.md#full-stack-with-docker-compose)):

```bash
export POSTGRES_PASSWORD=$(openssl rand -hex 16) REDIS_PASSWORD=$(openssl rand -hex 16) JWT_SECRET=$(openssl rand -hex 32)
docker compose up --build         # app http://localhost:8080 · API http://localhost:3000
```

## Scripts

From the repository root:

| Command                                         | What it does                                                              |
| ----------------------------------------------- | ------------------------------------------------------------------------- |
| `npm run setup`                                 | install all packages (`npm ci`) and generate the Prisma client            |
| `npm run db:up`                                 | start Postgres + Redis for development (`compose.local.yml`)              |
| `npm run dev`                                   | API (`tsx watch`, :3000) and SPA (Vite, :5173) together                   |
| `npm run lint` · `typecheck` · `test` · `build` | checks for both apps (`test` = backend + frontend unit/integration tests) |
| `npm run test:all`                              | lint + typecheck + tests + builds                                         |
| `npm run e2e`                                   | Playwright suite (needs built apps, see CONTRIBUTING)                     |
| `npm run check:csp`                             | verify the nginx and Vercel CSPs agree                                    |

Backend (`odin-book-backend/`): `npm run db:seed` (wipes and re-seeds), `npm run db:ensure-demo`, `npm run db:check-drift`, `npm run delete:user -- @handle`. See the [backend README](odin-book-backend/README.md) and the [frontend README](odin-book-frontend/README.md).

## Testing

- **API**: Vitest + Supertest against a real Postgres. It covers every route, including the block matrix, idempotency under concurrency, soft-delete effects, cursors, triggers, rate-limit keying, SSE tickets and presence, and graceful shutdown.
- **SPA**: Vitest + Testing Library + MSW with real API shapes. It covers optimistic updates and rollback across caches, the composer and upload flow, session handling, the realtime client, messages and settings.
- **End-to-end**: Playwright against **production builds**, with users registered through the API and a fixture that fails any test with a CSP violation. It covers sign-in, posting, liking and replying, bookmarks and edits, DMs, blocking, live DMs across two browsers (typing and "Seen"), the two-pane Messages layout, password-change revocation, likes privacy, live notification badges, hashtags and a mobile viewport. CI runs it against the real nginx image.

How to run each suite: [CONTRIBUTING.md](CONTRIBUTING.md#testing).

## Deployment

The API ships as a Docker image to **Fly.io**; its release command runs migrations and creates the demo account. The SPA deploys to **Vercel**, or anywhere as the nginx image. Step-by-step instructions, environment variables and the CSP setup are in **[docs/deployment.md](docs/deployment.md)**; the ordered launch checklist is in **[docs/go-live.md](docs/go-live.md)**. The planned addresses `odin-book-api.fly.dev` and `odin-book.vercel.app` do not currently serve this app.

## Optional semantic post search (ADR-018)

Post search supports opt-in hybrid semantic search behind `SEMANTIC_SEARCH_ENABLED=true` (default `false`; with it off, search runs the existing Postgres full-text and trigram query unchanged and never loads the embedding model). When enabled, a CPU worker thread runs `Xenova/all-MiniLM-L6-v2` (Apache-2.0, 384-dim quantized ONNX, no API key or token), stores vectors in a separate `odin_semantic.post_embedding` table (pgvector HNSW), sets transaction-scoped `hnsw.ef_search` / `hnsw.iterative_scan` / `hnsw.max_scan_tuples` so filtered scans stay complete and bounded without leaking across pooled connections, and fuses lexical and semantic ranks with Reciprocal Rank Fusion (falling back to lexical search on timeout, error, or Postgres without `pgvector`). Migrations stay safe on plain `postgres:16-alpine`.

> **Evaluation caveat:** The 160-post corpus and 80 queries are small, were **written by the same AI (Gemini Helium) that built the feature** (not human-reviewed), and were deliberately constructed with paraphrase and typo queries that keyword search cannot match — so the 160-post jump from `0.45` to `0.99` **overstates the gain on real posts**.

- **Quality — 160-post curated corpus** (40 dev / 40 test; tuned on `dev` only to `minSimilarity=0.15, semWeight=1.0, rrfK=60`, [results](bench/semantic-eval/results-final.json)):
  - **Test (n=40):** `recall@10` **0.4500 [0.30, 0.60] → 0.9875 [0.9625, 1.00]**, `nDCG@10` **0.4394 [0.2894, 0.5894] → 0.9722 [0.9456, 0.9913]** (+0.5328 [+0.3851, +0.6806]). By type: paraphrase (14) R@10 `0 → 0.9643`, nDCG@10 `0 → 0.9360`; exact (10) `1 → 1` on both; typo (8) `0 → 1` on both; hashtag (8) R@10 `1 → 1`, nDCG@10 `0.9468 → 0.9727`. Zero regressions on `test`.
  - **Dev (n=40):** `recall@10` `0.4423 → 0.9821`, `nDCG@10` `0.4476 → 0.9418`, with **1 regression**: `#postgres` (`q65`, nDCG `0.9052 → 0.8643`, R@10 `0.6923 → 0.6154`).
- **Quality at scale — 10,160 posts** (the same 160 curated posts hidden among 10,000 filler posts with the HNSW index active, same frozen settings, no tuning; unlabeled filler posts can also be relevant to some queries, [results](bench/semantic-eval/results-scale.json)):
  - **Test (n=40):** `recall@10` **0.3250 [0.20, 0.475] → 0.5875 [0.4375, 0.7375]** (`+0.2625 [+0.1375, +0.40]`), `nDCG@10` **0.3250 [0.20, 0.475] → 0.5623 [0.4230, 0.7022]** (`+0.2373 [+0.0978, +0.3884]`). By type: paraphrase (14) R@10 `0 → 0.4286`, nDCG@10 `0 → 0.4712`; **exact (10) R@10 `1 → 1`, nDCG@10 `1 → 0.8524` (`-0.1476 [-0.2584, -0.0369]`)**; typo (8) R@10 `0 → 0.50`, nDCG@10 `0 → 0.50`; hashtag (8) R@10 `0.375 → 0.4375`, nDCG@10 `0.375 → 0.4214`. **7 test regressions** (4 exact: `q39`, `q40`, `q41`, `q43`; 3 hashtag: `q76`, `q78`, `q79`).
  - **Dev (n=40):** `recall@10` `0.30 → 0.5354`, `nDCG@10` `0.30 → 0.4980`, **5 regressions**.
- **Speed, backfill, storage, and memory** (10,000 top-level posts, 500 users, PostgreSQL 16.16 + pgvector 1.0.0, post-fix with `hnsw.ef_search=150`, `iterative_scan=relaxed_order`, `max_scan_tuples=2000`; measured on an **NVIDIA DGX Spark CPU** — aarch64, 20 CPUs: Cortex-X925/Cortex-A725, much faster than a 1-CPU shared Fly machine, so Fly latency will be slower; [results](bench/semantic-eval/speed-results.json)):
  - Search latency: lexical before `p50 13.98 / p95 15.29 ms` → hybrid uncached `p50 23.57 / p95 50.31 ms`, hybrid cached (LRU hit) `p50 17.78 / p95 20.13 ms` (cold first query `261.69 ms`).
  - Backfill: `23.8 s` (`420.7 posts/s`, peak RSS `373 MB`).
  - Storage: `19.56 MB` embedding table + `19.54 MB` HNSW index (`39.42 MB` total for 10k posts).
  - Memory (Docker smoke test): `123.5 MiB` (flag off) vs `232.5 MiB` (flag on after cold query); under 10k-post load `302.1 MB` RSS (flag on). Backend Docker image (`node:22.24-slim`): `956 MB`.

## Roadmap

- A server-side "Mentions" notification filter.
- Hover cards, link-preview unfurls, account deletion.
- Major upgrades held back on purpose (Prisma 6+, TypeScript 7, …): see [ADR-016](docs/decisions.md#adr-016-deferred-major-upgrades).

## License

[ISC](LICENSE)
