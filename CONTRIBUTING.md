# Contributing

Thanks for your interest in Odin Book. This guide covers local development, testing and how CI checks your change.

## Prerequisites

- Node.js **22.23** (`.nvmrc`; `nvm use` picks it up). Every `package.json` declares `engines: >=22.18 <23`.
- Docker (for Postgres 16 + Redis 7), or your own PostgreSQL 16+ and optionally Redis 7+.

## Setup

```bash
npm run setup      # npm ci in odin-book-backend, odin-book-frontend and e2e + prisma generate
npm run db:up      # Postgres + Redis from compose.local.yml (bound to 127.0.0.1)

cd odin-book-backend
cp .env.example .env            # DATABASE_URL → the *dev* database odin_book
npx prisma migrate deploy
npm run db:seed                 # wipes and re-seeds the dev database

cd ../odin-book-frontend
cp .env.example .env
```

Demo account after seeding: `demo@example.com` / `123456789`.

### Dev and test databases are separate

The backend test suite **TRUNCATEs every table** before each test. Never point it at your dev database.

| Purpose | Database | Used by |
|---|---|---|
| Development | `odin_book` | `npm run dev`, `npm run db:seed` (via `odin-book-backend/.env`) |
| Backend tests | `odin_book_test` | `npm test` in `odin-book-backend` |
| E2E | `odin_book_e2e` (any disposable DB) | the API started by Playwright |

The test databases are created on first use: the test setup runs `prisma migrate deploy`, which creates a missing database.

## Run the app

```bash
npm run dev        # API on :3000 (tsx watch) + UI on :5173 (vite); Ctrl-C stops both
```

or each in its own terminal: `npm run dev:backend`, `npm run dev:frontend`.

## Testing

From the repository root:

```bash
npm run lint         # frontend ESLint
npm run typecheck    # backend, frontend and e2e
npm test             # backend + frontend unit/integration tests
npm run build        # backend tsc emit + frontend production bundle
npm run test:all     # all of the above
```

Backend tests need the test database in the environment (vitest doesn't read `.env`):

```bash
cd odin-book-backend
DATABASE_URL=postgresql://odin_book:odin_book@localhost:5432/odin_book_test \
JWT_SECRET=local-test-secret-at-least-32-characters \
SKIP_REDIS=true npm test
```

### End-to-end tests

The Playwright suite runs against **production builds**. It registers its own users through the API (one per worker) and starts each browser context logged in via `storageState`, so it needs no seed data and never touches the demo account. Selectors live in `e2e/support/pages.ts`; an automatic fixture fails any test that triggers a Content-Security-Policy violation.

```bash
export DATABASE_URL=postgresql://odin_book:odin_book@localhost:5432/odin_book_e2e
export JWT_SECRET=local-e2e-secret-at-least-32-characters
(cd odin-book-backend && npx prisma migrate deploy && npm run build)
VITE_API_URL=http://localhost:3000 npm run build:frontend
npm run e2e          # Playwright starts `npm start` (API, RATE_LIMITS=off) and `vite preview` (:4173)
```

Variables (all optional):

| Variable | Default | Meaning |
|---|---|---|
| `E2E_BASE_URL` | `http://localhost:4173` | where the SPA is served |
| `E2E_API_URL` | `http://localhost:3000` | API origin the SPA was built with (`VITE_API_URL`) |
| `E2E_TOKEN_KEY` | `odin_book_token` | localStorage key (`VITE_TOKEN`) |
| `E2E_WEB_SERVER` | `all` | `all`: start API + `vite preview`; `api`: API only (SPA served elsewhere, e.g. the nginx image); `off`: start nothing (e.g. against `npm run dev` with `E2E_BASE_URL=http://localhost:5173`) |

To test the real nginx image with its CSP, as CI does:

```bash
docker build -f odin-book-frontend/Dockerfile --build-arg VITE_API_URL=http://localhost:3000 -t odin-book-web .
docker run --rm -d --name odin-web -p 8080:8080 odin-book-web
CLIENT_URL=http://localhost:8080 E2E_WEB_SERVER=api E2E_BASE_URL=http://localhost:8080 npm run e2e
```

Locally an already-running server on the same port is reused. Reports: `npm --prefix e2e run report`.

## Continuous integration

`.github/workflows/ci.yml` runs on pushes to `main` and on pull requests (superseded PR runs are cancelled):

| Job | What it checks |
|---|---|
| `backend` | `npm ci`, prisma generate, typecheck, tests (Postgres service), `tsc` build, **migration drift** (`prisma migrate diff --from-migrations … --to-schema-datamodel … --exit-code` with a shadow DB), `npm audit --omit=dev` (report only) |
| `frontend` | lint, typecheck, tests, production build, CSP sync check (`npm run check:csp`), `npm audit --omit=dev` (report only) |
| `docker` | builds both images; runs the API release command, boots the API (health, non-root, demo login) and nginx (CSP header, caching, SPA fallback, 404 for missing assets, non-root) |
| `e2e` | after backend + frontend: built API (via Playwright `webServer`, `RATE_LIMITS=off`) + the nginx image, Chromium; uploads the HTML report and traces on failure |
| `dependency-review` | PRs only: fails on newly added high-severity vulnerable dependencies |

Actions are pinned to commit SHAs; Dependabot (`.github/dependabot.yml`) proposes grouped updates for the npm packages, GitHub Actions and Docker base images.

If you change the schema, add a migration (`npx prisma migrate dev --create-only`) so the drift check stays empty. If you change the SPA's security headers, update both `odin-book-frontend/nginx/security-headers.conf.template` and `odin-book-frontend/vercel.json` (see [docs/deployment.md](docs/deployment.md)).

## Pull requests

- Keep changes focused; match existing TypeScript and React patterns (`.editorconfig`: UTF-8, LF, 2 spaces).
- Run `npm run test:all` (and `npm run e2e` for UI flows) before opening a PR.
- Do not commit `.env` files or secrets.
