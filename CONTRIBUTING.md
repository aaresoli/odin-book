# Contributing

Thanks for your interest in Odin Book. This guide covers local development and how to run the same checks as CI.

## Prerequisites

- Node.js 22+
- PostgreSQL 16+ (or `docker compose -f compose.local.yml up -d` for Postgres + Redis)
- Redis 7+ (optional locally; CI and production should use it)

## Setup

```bash
npm ci

# App data services (Docker)
docker compose -f compose.local.yml up -d

cp odin-book-backend/.env.example odin-book-backend/.env
cp odin-book-frontend/.env.example odin-book-frontend/.env
npm -w odin-book-backend exec prisma migrate deploy
npm -w odin-book-backend run db:seed
```

## Run the app

```bash
# Terminal 1 — API on :3000
cd odin-book-backend && npm run dev

# Terminal 2 — UI on :5173
cd odin-book-frontend && npm run dev
```

Demo account after seed: `demo@example.com` / `123456789`.

## Run CI checks locally

Run every check that does not need an external service:

```bash
npm run check
```

Backend integration tests truncate their target database between cases. A
separate, disposable Postgres service is provided so the development database
is never selected accidentally:

```bash
docker compose -f compose.local.yml --profile test up -d postgres-test
npm run test:backend:integration
```

`test:backend:integration` uses `odin_book_test` on port `5433` by default. It
also reads `odin-book-backend/.env.test` when present; copy
`.env.test.example` to customize it. The runner refuses database names that do
not contain `test` unless `ALLOW_NON_TEST_DATABASE=true` is explicitly set.

Run the complete local equivalent of CI once the test database is available:

```bash
npm run test:all
```

Or run frontend checks individually:

```bash
npm -w @odin-book/frontend run lint
npm -w @odin-book/frontend run typecheck
npm -w @odin-book/frontend run test -- --run
VITE_API_URL=http://localhost:3000 VITE_TOKEN=odin_book_token npm -w @odin-book/frontend run build
```

E2E (requires both servers running):

```bash
cd e2e && npm ci && npx playwright install chromium
E2E_BASE_URL=http://localhost:5173 npm test
```

## Pull requests

- Keep changes focused; match existing TypeScript and React patterns.
- Ensure backend tests pass against a disposable Postgres database.
- Do not commit `.env` files or secrets.
