# Go-live Checklist

Ordered checklist for launching Odin Book for the first time. Full reference: [deployment.md](deployment.md).

> **Note:** The planned addresses `odin-book-api.fly.dev` and `odin-book.vercel.app` do **not** currently serve this app. Replace them with your actual deployed origins if you choose different names.

## Secrets needed (names only)

- **API (Fly.io):** `DATABASE_URL`, `JWT_SECRET`, `CLIENT_URL`, `REDIS_URL` (recommended)
  - Optional: `SENTRY_DSN`, `CLOUDINARY_CLOUD_NAME`, `CLOUDINARY_API_KEY`, `CLOUDINARY_API_SECRET`
- **SPA (Vercel / nginx build-time):** `VITE_API_URL`, `VITE_TOKEN` (`odin_book_token`)
  - Optional: `VITE_SENTRY_DSN`, `VITE_GIPHY_API_KEY` (rotate the old leaked key first)

## Cost note

Steps marked **[may cost money]** provision managed cloud compute, storage, or third-party quotas depending on plan/free tier.

## Ordered steps

1. **Rotate credentials and confirm domain names**
   - Rotate the previously committed Giphy API key in the Giphy dashboard (or omit `VITE_GIPHY_API_KEY`).
   - Decide final API and SPA origins (`<api-origin>`, `<spa-origin>`). If they differ from the planned Fly/Vercel names, update `fly.toml`, `odin-book-frontend/vercel.json`, and run `npm run check:csp`.

2. **Provision Postgres 16** **[may cost money]**
   - Create a Postgres 16 database (with `pgvector` available if you plan to enable semantic search later; plain Postgres 16 works with the default `SEMANTIC_SEARCH_ENABLED=false`).
   - If upgrading an existing database, take a backup first and check for case-duplicate emails/handles (see [deployment.md](deployment.md#upgrading-an-existing-database-first-deploy-of-this-release)).

3. **Provision Redis 7** **[may cost money]**
   - Create a Redis 7 instance (recommended for shared rate limits, SSE fan-out, and view counters).

4. **Create the Fly.io app and set API secrets** **[may cost money]**

   ```bash
   fly apps create odin-book-api
   fly secrets set \
     DATABASE_URL="postgresql://..." \
     JWT_SECRET="$(openssl rand -hex 32)" \
     CLIENT_URL="https://<spa-origin>" \
     REDIS_URL="redis://..."
   ```
   - Optional: set `CLOUDINARY_*` and `SENTRY_DSN`.

5. **Deploy the API** **[may cost money]**

   ```bash
   fly deploy
   ```
   - Fly runs `[deploy].release_command` (`prisma migrate deploy && node dist/odin-book-backend/scripts/ensure-demo-user.js`) once before replacing machines.
   - Do **not** run `npm run db:seed` in production (it wipes all data).

6. **Verify API health**

   ```bash
   curl -sf https://<api-origin>/health
   curl -sf https://<api-origin>/health/ready
   ```
   - Expect `{"status":"ok"}` on `/health` and `{"status":"ok","db":"ok","redis":"ok"}` on `/health/ready` (`"degraded"` with HTTP 200 if Redis is unset or down).
   - Confirm demo login works via `POST https://<api-origin>/api/auth/login`.

7. **Deploy the SPA to Vercel** **[may cost money]** (depends on plan)
   - Root Directory: `odin-book-frontend`; keep "Include files outside the root directory in the Build Step" enabled (runs `../.github/scripts/check-csp.mjs`).
   - Set `VITE_API_URL=https://<api-origin>` and `VITE_TOKEN=odin_book_token` (plus optional `VITE_SENTRY_DSN`, `VITE_GIPHY_API_KEY`).
   - Update `og:image` / `twitter:image` (and add `og:url`) in `odin-book-frontend/index.html` to absolute URLs on `<spa-origin>`.
   - Verify the deployed SPA origin matches `CLIENT_URL` on Fly exactly (no trailing slash).

8. **Verify end-to-end health in a browser**
   - Load `https://<spa-origin>`, confirm zero CSP or CORS console errors, sign in with the demo account, load Home, Explore search, and confirm `/api/realtime/stream` connects.
   - Check `fly status`, `fly checks list`, and `fly logs`.

9. **(Optional) Enable hybrid semantic search later** **[may cost money — larger VM / pgvector]**
   - Ensure the Postgres database has `pgvector` installed.
   - Scale Fly VM memory to at least `1gb` (measured: `123.5 MiB` flag off vs `232.5 MiB` flag on in Docker smoke test, `299.5 MB` RSS under 10k-post load; backfill peaked at `383 MB` RSS).
   - Run schema setup (if Postgres gained `pgvector` after initial migrations) and bounded backfill:
     ```bash
     npm --prefix odin-book-backend run embeddings:setup
     npm --prefix odin-book-backend run embeddings:backfill -- --batch-size 32 --limit 5000
     ```
   - Enable with `fly secrets set SEMANTIC_SEARCH_ENABLED=true`.

## Rollback

- **Semantic search only:** `fly secrets set SEMANTIC_SEARCH_ENABLED=false` (returns immediately to lexical-only search; no migration rollback needed). Optionally drop `odin_semantic` schema with `DROP SCHEMA odin_semantic CASCADE;`.
- **API release:** `fly releases` then `fly deploy --image <previous-image-ref>`. Migrations in this repo are append-only and backwards-compatible with the prior release; avoid destructive rollbacks on live data.
- **SPA release:** promote the previous deployment in Vercel's Deployments tab (or redeploy the prior nginx image tag).
- **Emergency session revocation:** rotate `JWT_SECRET` on Fly (signs out all users immediately).
