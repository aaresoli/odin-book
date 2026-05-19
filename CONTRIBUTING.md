# Contributing

Thanks for your interest in Odin Book. This guide covers local development and how to run the same checks as CI.

## Prerequisites

- Node.js 22+
- PostgreSQL 16+ (or `docker compose -f compose.local.yml up -d` for Postgres + Redis)
- Redis 7+ (optional locally; CI and production should use it)

## Setup

```bash
# Data services (Docker)
docker compose -f compose.local.yml up -d

cd odin-book-backend
cp .env.example .env
npm ci
npx prisma migrate deploy
npm run db:seed

cd ../odin-book-frontend
cp .env.example .env
npm ci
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

From the repository root:

```bash
npm run test:all
```

Or run each package individually:

```bash
cd odin-book-backend
export DATABASE_URL=postgresql://odin_book:odin_book@localhost:5432/odin_book
export JWT_SECRET=local-test-secret
export SKIP_REDIS=true
npm run typecheck && npm test

cd ../odin-book-frontend
npm run lint && npm run typecheck && npm run test -- --run
VITE_API_URL=http://localhost:3000 VITE_TOKEN=odin_book_token npm run build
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
