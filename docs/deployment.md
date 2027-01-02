# Deployment

Odin Book ships as two pieces:

- **API** (`odin-book-backend`): a Docker image deployed to **Fly.io** (`fly.toml`, `odin-book-backend/Dockerfile`, build context = repository root).
- **SPA** (`odin-book-frontend`): static files deployed to **Vercel** (`odin-book-frontend/vercel.json`), or the **nginx image** (`odin-book-frontend/Dockerfile`) anywhere containers run.

`compose.yml` runs the whole stack locally in production mode.

> **Status:** The planned addresses `odin-book-api.fly.dev` and `odin-book.vercel.app` do **not** currently serve this app; treat them as target names to configure when deploying. For the ordered launch checklist, see [go-live.md](go-live.md).

## Environment variables

### API

| Variable                                                               | Required    | Notes                                                                                                            |
| ---------------------------------------------------------------------- | ----------- | ---------------------------------------------------------------------------------------------------------------- |
| `DATABASE_URL`                                                         | yes         | PostgreSQL 16 connection string (`pgvector` required only if `SEMANTIC_SEARCH_ENABLED=true`)                     |
| `JWT_SECRET`                                                           | yes         | ≥ 32 random characters (`openssl rand -hex 32`); the API refuses weak secrets in production                      |
| `CLIENT_URL`                                                           | yes (prod)  | Comma-separated allowed CORS origins (exact origins, no wildcards), e.g. planned `https://odin-book.vercel.app`  |
| `REDIS_URL`                                                            | recommended | Rate-limit store, realtime fan-out across machines, view counters. Without it the API runs single-instance       |
| `TRUST_PROXY`                                                          | no          | Express `trust proxy`; default `loopback`. Fly: `1` (set in `fly.toml`)                                          |
| `NODE_ENV`                                                             | no          | `production` in the Docker image; default `development`                                                          |
| `PORT`                                                                 | no          | default `3000`                                                                                                   |
| `LOG_LEVEL`                                                            | no          | pino level, default `info`                                                                                       |
| `SENTRY_DSN`                                                           | no          | enables Sentry (loaded via `--import ./dist/odin-book-backend/src/instrument.js`)                                |
| `SENTRY_TRACES_SAMPLE_RATE`                                            | no          | share of requests traced, `0` to `1` (default `0.1`)                                                             |
| `SENTRY_ENVIRONMENT`                                                   | no          | environment name shown in Sentry; default `NODE_ENV`                                                             |
| `SENTRY_RELEASE`                                                       | no          | release name shown in Sentry; default `FLY_IMAGE_REF`, which Fly sets                                            |
| `CLOUDINARY_CLOUD_NAME`, `CLOUDINARY_API_KEY`, `CLOUDINARY_API_SECRET` | no          | media uploads; without them uploads are disabled                                                                 |
| `RATE_LIMITS`                                                          | no          | `off` disables rate limiting **only** when `NODE_ENV` is not `production` (e2e)                                  |
| `SKIP_REDIS`                                                           | no          | `true` ignores `REDIS_URL` (tests)                                                                               |
| `DB_WRITE_POOL_SIZE`                                                   | no          | Prisma's pool for writes (default `10`); a `connection_limit` in `DATABASE_URL` wins                             |
| `DB_READ_POOL_SIZE`                                                    | no          | connections of the lean read pool (default `20`), in addition to Prisma's pool                                   |
| `DB_SEARCH_POOL_SIZE`                                                  | no          | connections reserved for search (default `3`, each with a 2 s statement timeout)                                 |
| `DB_PREPARE`                                                           | no          | `0` turns off named prepared statements on the read pools (needed behind a transaction-mode pooler); default `1` |
| `SEMANTIC_SEARCH_ENABLED`                                              | no          | `true` enables hybrid semantic post search (ADR-018); default `false` (lexical only, zero embedding overhead)    |
| `EMBEDDING_MODEL`                                                      | no          | Hugging Face ONNX model ID (default `Xenova/all-MiniLM-L6-v2`, Apache-2.0, 384-dim)                              |
| `EMBEDDING_DIMENSIONS`                                                 | no          | Vector dimension matching migration `vector(384)` (default `384`)                                                |
| `EMBEDDING_CACHE_DIR`                                                  | no          | Local directory to cache/persist downloaded ONNX model files                                                     |
| `EMBEDDING_ALLOW_REMOTE_DOWNLOAD`                                      | no          | `false` disables network model downloads (fails closed to lexical fallback); default `true`                      |
| `EMBEDDING_QUERY_TIMEOUT_MS`                                           | no          | Max wait for query embedding before falling back to lexical search (default `250`, range `10`–`2000`)            |
| `EMBEDDING_JOB_INTERVAL_MS`                                            | no          | Background embedding queue poll interval in ms (default `2000`)                                                  |
| `EMBEDDING_JOB_BATCH_SIZE`                                             | no          | Max posts claimed per background embedding poll (default `16`)                                                   |
| `SEMANTIC_SEARCH_MIN_SIMILARITY`                                       | no          | Minimum cosine similarity for semantic candidates (default `0.25`)                                               |
| `SEMANTIC_SEARCH_RRF_K`                                                | no          | Reciprocal Rank Fusion constant `k` (default `60`)                                                               |
| `SEMANTIC_SEARCH_WEIGHT`                                               | no          | Relative weight of semantic rank vs lexical rank `1.0` (default `1.0`)                                           |
| `SEMANTIC_SEARCH_VECTOR_CANDIDATES`                                    | no          | Max HNSW semantic candidates fetched per query (default `150`)                                                   |

Each API instance opens up to `DB_WRITE_POOL_SIZE` + `DB_READ_POOL_SIZE` + `DB_SEARCH_POOL_SIZE` Postgres connections: 10 + 20 + 3 = **33** by default. Keep the total across instances, plus the release command's migration, under the server's `max_connections` (PostgreSQL's default of 100 leaves headroom for two default-size instances), or put PgBouncer in front.

### SPA (build time — baked into the bundle)

| Variable             | Required | Notes                                                             |
| -------------------- | -------- | ----------------------------------------------------------------- |
| `VITE_API_URL`       | yes      | API base URL, e.g. planned `https://odin-book-api.fly.dev`        |
| `VITE_TOKEN`         | no       | localStorage key for the JWT; use `odin_book_token`               |
| `VITE_SENTRY_DSN`    | no       | browser Sentry                                                    |
| `VITE_GIPHY_API_KEY` | no       | GIF picker; without a key the GIF button is disabled and says why |

### nginx image (run time)

| Variable                        | Default                                               | Notes                                                                                                                                  |
| ------------------------------- | ----------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------- |
| `API_ORIGIN`                    | origin of the `VITE_API_URL` the image was built with | CSP `connect-src` entry for the API (space-separated list allowed; `scheme://host[:port]`, no path). Invalid values stop the container |
| `CSP_UPGRADE_INSECURE_REQUESTS` | `auto`                                                | `auto` adds `upgrade-insecure-requests` when every API origin is https; `on`/`off` force it                                            |

## API on Fly.io

First time:

```bash
fly apps create odin-book-api            # name must match `app` in fly.toml
fly postgres create                       # or any managed Postgres; then:
fly secrets set DATABASE_URL=… JWT_SECRET=$(openssl rand -hex 32) \
  CLIENT_URL=https://<your-vercel-domain> REDIS_URL=…   # + optional SENTRY_DSN, CLOUDINARY_*
```

Every deploy (from the repository root):

```bash
fly deploy
```

What happens:

1. The image is built from `odin-book-backend/Dockerfile` (multi-stage on `node:22.24-slim` / Debian glibc so optional native `onnxruntime-node` works on both `amd64` and `arm64`; production dependencies only; runs as the `node` user under `tini`).
2. **Release command** (`[deploy] release_command`) runs once in a temporary machine:
   `node_modules/.bin/prisma migrate deploy && node dist/odin-book-backend/scripts/ensure-demo-user.js`.
   If it fails, the deploy stops and the running machines keep serving the old version. The app container itself never migrates.
3. Machines are replaced one at a time (`strategy = "rolling"`). A machine gets traffic only once `GET /health/ready` passes. It fails only when the database is unreachable: a Redis outage reports `degraded` but still returns `200`.
4. Old machines get `SIGTERM` and up to `kill_timeout = 20s` to drain (SSE clients receive a `shutdown` event and reconnect to the new machine).

Notes:

- `[http_service.concurrency]` uses `type = "connections"` with soft/hard limits 500/800, because every open realtime stream (SSE) holds a connection. Fly's defaults (20/25) would saturate with about 25 logged-in tabs.
- `auto_stop_machines = "off"` and `min_machines_running = 1`: scheduled jobs and presence live in the process.
- `GET /health` is liveness only (also the Docker `HEALTHCHECK`); `GET /health/ready` checks dependencies.
- **Memory sizing for semantic search:** Docker smoke tests measured `123.5 MiB` with `SEMANTIC_SEARCH_ENABLED=false` and `232.5 MiB` with `SEMANTIC_SEARCH_ENABLED=true` (`299.5 MB` RSS under load in the 10k-post benchmark). The API image (`node:22.24-slim`) is `956 MB` due to `onnxruntime-node`/`onnxruntime-web`. Keep `512mb` only when semantic search is off; raise the Fly VM to `1gb` before enabling it.
- Check effective settings after a deploy with `fly config show` and `fly checks list`.

## SPA on Vercel

Project settings: **Root Directory** `odin-book-frontend`, framework Vite (taken from `vercel.json`). Keep "Include files outside the root directory in the Build Step" enabled (the default), because the build command runs `../.github/scripts/check-csp.mjs`.

Environment variables (Production and Preview): `VITE_API_URL=https://odin-book-api.fly.dev`, `VITE_TOKEN=odin_book_token`, and optionally `VITE_SENTRY_DSN`, `VITE_GIPHY_API_KEY`. Add the Vercel domain to the API's `CLIENT_URL`.

**Preview deployments and CORS:** `CLIENT_URL` is a comma-separated list of _exact_ origins (no wildcards), so the API rejects requests from Vercel's per-deployment preview URLs. Either add a stable preview origin (e.g. a branch alias such as `https://odin-book-git-main-<team>.vercel.app`) to `CLIENT_URL`, or test previews against a separate API.

`vercel.json` provides:

- SPA rewrites for everything **except** `/assets/*`. A chunk deleted by a newer deploy returns 404, not `index.html` served as JavaScript.
- `Cache-Control: public, max-age=31536000, immutable` for `/assets/*` (hashed file names) and `no-cache` for everything else (so `index.html` always revalidates), except `/theme.js`. That small script blocks the first paint, so it may be reused for an hour and refreshed in the background after that; the nginx image does the same.
  Vercel sets these headers by path, whatever the status, so a 404 under `/assets/*` probably carries the one-year header too (not checked on a live deployment). `vercel.json` has no condition on the status. The nginx image doesn't have this problem.
- Security headers on every response: the CSP below, `X-Content-Type-Options`, `X-Frame-Options: DENY`, `Referrer-Policy`, `Permissions-Policy`, `Cross-Origin-Opener-Policy`, HSTS.

## SPA with the nginx image

```bash
docker build -f odin-book-frontend/Dockerfile \
  --build-arg VITE_API_URL=https://api.example.com \
  --build-arg VITE_TOKEN=odin_book_token \
  -t odin-book-web .
docker run -d -p 8080:8080 odin-book-web          # optional: -e API_ORIGIN=https://api.example.com
```

The image is `nginxinc/nginx-unprivileged` (runs as uid 101, listens on **8080**), hides the nginx version, serves the precompressed (gzip -9) text assets the build writes (`gzip_static`; Vite also writes `.br` level-11 siblings, which stock nginx ignores unless a brotli module is added), uses the same caching rules as Vercel (except that a 404 under `/assets/` is sent with `no-cache`), and has a `HEALTHCHECK` on `/healthz`. Put it behind a TLS-terminating proxy, and let that proxy add HSTS.

## Content-Security-Policy

Both hosts send the same policy:

```
default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline';
img-src 'self' data: blob: https://res.cloudinary.com https://images.unsplash.com https://*.giphy.com;
media-src 'self' blob: https://res.cloudinary.com https://*.giphy.com;
connect-src 'self' <API_ORIGIN> https://api.cloudinary.com https://api.giphy.com
            https://*.ingest.sentry.io https://*.ingest.us.sentry.io https://*.ingest.de.sentry.io;
font-src 'self' data:; worker-src 'self' blob:; manifest-src 'self'; object-src 'none';
base-uri 'self'; form-action 'self'; frame-ancestors 'none'[; upgrade-insecure-requests]
```

- Scripts are `'self'` only: no inline `<script>` is allowed in `index.html`.
- `'unsafe-inline'` is needed for **styles** only (Sonner and emoji-mart inject `<style>` elements).
- `https://images.unsplash.com` serves the seed data's images. Cloudinary serves user media. Giphy serves GIF search and media.
- Verified in Chromium against the nginx image (login, home, explore, notifications, messages, bookmarks, profile, hashtag page, composer, emoji picker, GIF picker): 0 violations. The e2e suite fails on any violation. Cloudinary uploads and Sentry ingest were not exercised (no credentials locally).

**Where the API origin comes from**

| Host        | Source of `<API_ORIGIN>`                                                                                                                                                                                                                                  |
| ----------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| nginx image | `API_ORIGIN` env at container start. Default: the origin of the `VITE_API_URL` build arg. It is rendered into `/etc/nginx/conf.d/snippets/security-headers.conf` by the image's envsubst step (`odin-book-frontend/nginx/10-odin-csp.envsh` validates it) |
| Vercel      | a literal in `odin-book-frontend/vercel.json` (Vercel can't template header values), currently `https://odin-book-api.fly.dev`                                                                                                                            |

`.github/scripts/check-csp.mjs` (`npm run check:csp`) keeps the two in sync. It fails when the nginx template and `vercel.json` differ (apart from the API origin), or when `vercel.json`'s `connect-src` lacks the expected API origin. The expected origin is `$VERCEL_API_ORIGIN`, else the origin of `$VITE_API_URL` if it is https, else `https://<app>.fly.dev` from `fly.toml`. It runs in CI and as the Vercel `buildCommand`, so a Vercel deploy whose `VITE_API_URL` isn't allowed by the CSP fails at build time instead of breaking in browsers.

To change the policy or the API host:

1. Edit `odin-book-frontend/nginx/security-headers.conf.template`.
2. Apply the same change to `odin-book-frontend/vercel.json`. The API origin goes in `connect-src`; if the Fly app is renamed, also rename it in `fly.toml`.
3. Run `npm run check:csp` (with `VITE_API_URL=…` to check a specific API URL).

Optionally roll a risky change out first as `Content-Security-Policy-Report-Only`.

## Upgrading an existing database (first deploy of this release)

This release adds migrations that rewrite existing data (soft-delete columns, counters, hashtags,
de-duplicated notifications/reports, case-insensitive emails and handles). Before the first
`fly deploy` of it:

1. **Back up** the database (`fly postgres` snapshot, or `pg_dump`).
2. **Check for case-duplicate emails and handles.** The old app treated `Bob@x.com` / `bob@x.com`
   and `Alice` / `alice` as different accounts. Migration `20261201000700_case_insensitive_identity`
   makes them case-insensitive and deliberately **aborts** if duplicates exist (merging accounts
   automatically would be wrong). Run against production (e.g. `fly postgres connect -a <db-app>`):

   ```sql
   SELECT lower(email) AS email, array_agg(id) AS user_ids FROM "User" GROUP BY 1 HAVING count(*) > 1;
   SELECT lower(handler) AS handle, array_agg(id) AS user_ids FROM "User" GROUP BY 1 HAVING count(*) > 1;
   ```

   Both must return no rows. Otherwise resolve each pair by hand (e.g. rename the newer handle,
   change or retire the duplicate email) before deploying.

3. **If the release command already failed on that migration**, Prisma records it as failed and
   refuses later deploys (`P3009`). After fixing the data, mark it rolled back and redeploy:

   ```bash
   fly proxy 15432:5432 -a <db-app>          # in a second terminal
   cd odin-book-backend
   DATABASE_URL="postgres://<user>:<password>@localhost:15432/<db>" \
     npx prisma migrate resolve --rolled-back 20261201000700_case_insensitive_identity
   cd .. && fly deploy
   ```

   (Each migration runs in its own transaction, so the failed one left no partial changes; the
   migrations before it stay applied and are compatible with the old app version.)

4. Databases created before March 2026 should also read ADR-015 in `docs/decisions.md` (the
   historical `Message` drop/re-create migration).

## Before going live

- **Social previews need absolute URLs.** `odin-book-frontend/index.html` points `og:image` and `twitter:image` at `/og-image.png`. Facebook, LinkedIn, Slack and X ignore relative image URLs. Once the domain is known, change both to the absolute URL (e.g. `https://odin-book.vercel.app/og-image.png`) and add `<meta property="og:url" content="https://odin-book.vercel.app/">`. Check the result with the platforms' card validators.
- **Giphy key.** Earlier revisions committed a Giphy API key in the frontend. Rotate it in the Giphy dashboard and set the new key only as `VITE_GIPHY_API_KEY` in Vercel (or as the nginx image's build environment). Without a key the GIF button is disabled and explains why.
- **Secrets.** Set `JWT_SECRET` with `openssl rand -hex 32`. Rotating it signs everyone out, which is the intended "panic button".
- **Demo account.** The release command keeps `demo@example.com` present and read-only (`isDemo`). Don't run `npm run db:seed` against production: it wipes the database, and it refuses to run when `NODE_ENV=production` unless forced.
- **CORS and CSP.** `CLIENT_URL` on the API must contain the exact SPA origin(s), and the SPA's CSP `connect-src` must contain the API origin (see above).

## Full stack with Docker Compose

```bash
export POSTGRES_PASSWORD=$(openssl rand -hex 24) REDIS_PASSWORD=$(openssl rand -hex 24) JWT_SECRET=$(openssl rand -hex 32)
docker compose up --build        # UI http://localhost:8080 · API http://localhost:3000
```

- The project name is `odin-book-stack`, with its own volumes, so it never clashes with the dev services in `compose.local.yml` (project `odin-book`). `docker compose down -v` on one never deletes the other's data.
- Postgres and Redis are not published on the host. Redis requires `REDIS_PASSWORD`. The API and UI ports bind to `127.0.0.1`.
- Start order: Postgres healthy → one-shot `migrate` service (migrations + demo user) → API (after `migrate` completes successfully and Redis is healthy) → nginx (after the API is healthy).
- Passwords are embedded in connection URLs, so use URL-safe values (hex).
- Optional: `CLIENT_URL`, `PUBLIC_API_URL` (build arg for the SPA), `API_ORIGIN`, `SENTRY_DSN`, `CLOUDINARY_*`.
