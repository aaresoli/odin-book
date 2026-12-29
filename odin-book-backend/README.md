# Odin Book API

The Express + Prisma API behind [Odin Book](../README.md): REST + server-sent events, PostgreSQL 16, optional Redis 7. The full route list, error codes and realtime events are in **[docs/api.md](../docs/api.md)**; design rationale is in [docs/decisions.md](../docs/decisions.md).

## Run it

```bash
npm ci && npx prisma generate
cp .env.example .env              # points at the dev database `odin_book`
npx prisma migrate deploy
npm run db:seed                   # wipes and re-seeds: demo@example.com / 123456789
npm run dev                       # http://localhost:3000 (tsx watch)
```

Production build: `npm run build && npm start`. `start` loads Sentry first with `node --import ./dist/odin-book-backend/src/instrument.js …`; without `SENTRY_DSN` that is a no-op.

## Scripts

| Script                                               | Description                                                                                                                                                                                                         |
| ---------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `dev`                                                | watch mode with `tsx`                                                                                                                                                                                               |
| `build` · `start`                                    | compile to `dist/` · run the compiled server                                                                                                                                                                        |
| `typecheck`                                          | `tsc --noEmit` (includes `scripts/` and `../shared`)                                                                                                                                                                |
| `test` · `test:watch`                                | Vitest + Supertest against a **test** database (see below)                                                                                                                                                          |
| `migrate`                                            | `prisma migrate deploy`                                                                                                                                                                                             |
| `db:check-drift`                                     | fails if the migrations and `schema.prisma` differ (`SHADOW_DATABASE_URL` must point to a fresh scratch database)                                                                                                   |
| `db:seed`                                            | **destructive** showcase seed: the demo account + 19 personas, threads, quotes, reposts, trending tags, DMs, notifications. Deterministic and takes about a second. Refuses `NODE_ENV=production` without `--force` |
| `db:ensure-demo`                                     | create or repair the read-only demo account (idempotent; the Fly release command runs it)                                                                                                                           |
| `db:reset`                                           | `prisma migrate reset --force` + seed                                                                                                                                                                               |
| `delete:user -- @handle` · `delete:posts -- @handle` | maintenance helpers                                                                                                                                                                                                 |

## Environment

`src/config/env.ts` validates the environment at boot. In production it requires `DATABASE_URL`, a strong `JWT_SECRET` (≥ 32 characters) and `CLIENT_URL`, and it exits with a clear message otherwise. Every variable is listed in [`.env.example`](.env.example) and in the [deployment guide](../docs/deployment.md#environment-variables). Optional integrations turn themselves off when unconfigured:

| Missing        | Effect                                                                                                       |
| -------------- | ------------------------------------------------------------------------------------------------------------ |
| `REDIS_URL`    | single-instance mode: in-memory rate limits, tickets and presence; in-process realtime; view counts disabled |
| `CLOUDINARY_*` | `POST /api/uploads/sign` returns `503 uploads_disabled` (the UI disables media)                              |
| `SENTRY_DSN`   | no error reporting                                                                                           |

## Layout

```text
src/
  app.ts, server.ts          Express app (helmet, CORS, compression, request ids, limiters) · boot + graceful shutdown
  instrument.ts              Sentry (loaded with --import)
  config/                    env validation, Cloudinary
  db/prisma.ts               Prisma client (pool settings in db/connection.ts)
  lib/                       AppError, pagination (keyset cursors), relationships (block/mute rules),
                             realtime (Redis pub/sub + in-process fallback), redis, views, jobs, locks,
                             media (Cloudinary signing/validation), serializers/
  middleware/                auth (verifyToken), demoGuard, rateLimits, validate (zod), errorHandler, …
  modules/
    auth/                    register, login, me, password change, logout-all, JWTs
    posts/                   routes → controller → services (feed, posts, interactions, search, trends, interactors)
    profile/                 PATCH /api/user/me
    users/                   profiles, follow/mute/block, lists, search, suggestions
    notifications/           list, unread count, read-all, notify() helpers
    messages/                conversations, threads, send, read receipts, typing
    uploads/                 signed Cloudinary uploads
    realtime/                SSE streams, tickets, presence
  routes/index.ts            mounts routers: verifyToken → demoGuard → per-user limiters
prisma/                      schema.prisma + append-only SQL migrations (triggers, citext, indexes)
scripts/                     seed, ensure-demo-user, delete helpers
tests/                       foundation/ (triggers, cursors, schemas, drift), platform/ (auth, SSE, Redis,
                             errors, limits), posts/, users/, messages/, notifications/, uploads/, profile/
```

## Tests

The suite TRUNCATEs every table before each test, so point it at a dedicated database, never your dev database:

```bash
DATABASE_URL=postgresql://odin_book:odin_book@localhost:5432/odin_book_test \
JWT_SECRET=local-test-secret-at-least-32-characters \
SKIP_REDIS=true npm test
```

The test setup creates and migrates the database on first run, then gives each of up to four parallel workers its own copy (`odin_book_test_w1`, …), so the database user needs `CREATEDB`. `TEST_WORKERS=2` lowers the memory use; `TEST_WORKERS=1` runs one file at a time in `odin_book_test` itself. Redis-backed tests use `TEST_REDIS_URL` (default `redis://localhost:6379/7`; set it to `skip` to skip them).
