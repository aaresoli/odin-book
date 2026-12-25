# Odin Book

A full-stack, real-time social platform for sharing ideas and finding your people. Odin Book includes posts, replies, quotes, likes, reposts, bookmarks, @mentions, notifications, follows, DMs with typing and read receipts, hashtag feeds, Redis-backed trends, keyboard shortcuts, and accessible interaction patterns.

## Deployment targets

| | URL |
|---|---|
| **Web app** | Vercel-ready (`odin-book-frontend/vercel.json`) |
| **API** | Fly.io-ready (`fly.toml`) |

Sign in with the seeded demo account: `demo@example.com` / `123456789`.

## Screenshots

| Home feed | Post thread |
|-----------|-------------|
| ![Home feed](docs/screenshots/home-feed.png) | ![Post thread](docs/screenshots/post-thread.png) |

The screenshots are rendered from the real React UI with deterministic showcase data. Regenerate them with `npm run screenshots`.

## Architecture

```mermaid
flowchart LR
  Browser[React + Vite] -->|REST + SSE| API[Express + TypeScript]
  API --> PG[(PostgreSQL)]
  API --> Redis[(Redis)]
  API --> CDN[Cloudinary signatures]
  Browser --> CDN
```

- **Frontend:** `odin-book-frontend` — React 19, TanStack Query, Tailwind, Radix Dialog, Framer Motion, Sonner, Virtuoso virtualized feeds.
- **Backend:** `odin-book-backend` — Express, Prisma, Zod (shared schemas), Pino, optional Sentry, SSE realtime, Redis for pub/sub, presence, trending cache, and rate limits.
- **Contracts:** `shared/` — Zod schemas and re-exported types for both apps.

## Highlights

- Server-side profile tabs (`posts` | `replies` | `media` | `likes`), hashtag pages, followers/following lists, likers/reposters/bookmarkers sheets.
- @mention notifications, optimistic follow/social mutations, composer context (no `window` events), drafts (localStorage), per-post analytics and batched view counts (Redis → hourly flush).
- Auth shell (login / signup + demo account), modal + media lightbox, global shortcuts (`?` for help).
- CI: GitHub Actions — backend + frontend + Playwright e2e (Postgres + Redis services).
- Docker: `compose.yml` runs Postgres, Redis, API, and nginx-hosted SPA in one command.

## Quick start (local)

**1. Data services only** (if you run Node on the host):

```bash
docker compose -f compose.local.yml up -d
```

**2. Backend**

```bash
cd odin-book-backend
cp .env.example .env   # create and edit if needed
npm install
npx prisma migrate deploy
npm run db:seed         # optional: demo@example.com / 123456789
npm run dev
```

**3. Frontend**

```bash
cd odin-book-frontend
# .env or shell:
export VITE_API_URL=http://localhost:3000
export VITE_TOKEN=odin_book_token
npm install
npm run dev
```

## Full stack with Docker

From the repo root:

```bash
docker compose up --build
```

- API: http://localhost:3000  
- UI: http://localhost:8080 (static build; `VITE_API_URL` is baked as `http://localhost:3000` for the browser)

Override secrets in production via environment (see below).

## Environment variables

| Variable | App | Purpose |
|----------|-----|---------|
| `DATABASE_URL` | Backend | PostgreSQL connection string |
| `REDIS_URL` | Backend | Optional but recommended for multi-instance rate limits, trends, realtime, view batching |
| `JWT_SECRET` | Backend | Signing key for access tokens |
| `CLIENT_URL` | Backend | CORS origin(s), comma-separated |
| `CLOUDINARY_*` | Backend | Signed upload URLs |
| `SENTRY_DSN` | Either | Optional error reporting |
| `VITE_API_URL` | Frontend | Base URL of the API (must match what the **browser** can reach) |
| `VITE_TOKEN` | Frontend | `localStorage` key name for the JWT (not the secret) |

Realtime uses the same base as posts: `EventSource(\`${VITE_API_URL}/api/realtime/stream?...\`)`.

## Scripts

| Command | Where | Description |
|---------|-------|-------------|
| `npm run check` | repo root | All checks that do not require external services |
| `npm run test:all` | repo root | `check` plus destructive backend integration tests against the test database |
| `npm run test:backend:integration` | repo root | Backend integration suite; only accepts a clearly named test database |
| `npm run dev` | backend / frontend | Development servers |
| `npm run build` | both | Production build |
| `npm run typecheck` | both | `tsc --noEmit` |
| `npm test` | both | Vitest |
| `npm run db:seed` | backend | Faker-powered demo dataset |
| `npm test` | `e2e/` | Playwright (expects app URLs via `E2E_BASE_URL`) |
| `npm run screenshots` | repo root | Regenerate README and social-preview screenshots from the real UI |

## Deploy

- **Frontend:** Vercel (see `odin-book-frontend/vercel.json`). Set `VITE_API_URL` to your public API URL.
- **Backend:** Fly.io example — `fly.toml` at repo root; build context is the repository root (see Dockerfile paths). Attach Postgres and Redis (e.g. Upstash) and set `DATABASE_URL`, `REDIS_URL`, `JWT_SECRET`, `CLIENT_URL` to your Vercel origin(s).

## Docs

- [Architecture decisions](docs/decisions.md) — SSE vs WebSockets, search, JWT storage, Redis usage.
- [Contributing](CONTRIBUTING.md) — local setup and CI commands.

## License

[ISC](LICENSE)
