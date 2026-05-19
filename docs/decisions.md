# Architecture decisions (ADRs)

Short rationale for choices that affect security, scale, or developer experience.

## ADR-001: Server-Sent Events instead of WebSockets

**Context:** Feed updates, notifications, DMs, typing, and presence need low-latency delivery to the browser.

**Decision:** Use authenticated SSE (`GET /api/realtime/stream?token=…`) from the same Express app.

**Consequences:**

- Simpler ops than a separate WebSocket tier; works through standard HTTP proxies and Fly/Vercel-style routing with careful buffering headers.
- One-directional server → client is enough for this product; clients mutate state via REST.
- Reconnect and backoff are handled in the browser; Redis pub/sub keeps instances coherent when scaled horizontally.

## ADR-002: PostgreSQL full-text search (GIN / `pg_trgm`) instead of Algolia

**Context:** Post search and hashtag exploration must stay cheap for a personal portfolio project.

**Decision:** Use Prisma raw SQL against Postgres FTS and trigram indexes.

**Consequences:**

- No extra paid search service; predictable cost on a single DB.
- Ranking and typo-tolerance are weaker than hosted search; acceptable for demo scale.

## ADR-003: Access token in `localStorage`

**Context:** SPA on Vercel talking to API on a different origin.

**Decision:** JWT returned from login/register, stored under `VITE_TOKEN`, sent as `Authorization: Bearer`.

**Consequences:**

- XSS can exfiltrate the token; mitigated by strict CSP, dependency hygiene, and avoiding `dangerouslySetInnerHTML`.
- CSRF against cookie-less JWT bearer API is reduced vs cookie sessions; cross-site token theft still requires XSS or physical access.
- SSE passes the token in the query string for browser `EventSource` limits; keep tokens short-lived if this is ever hardened further.

## ADR-004: Redis for rate limits, trending cache, view-count batching, and realtime fan-out

**Context:** Multiple API instances need shared counters and pub/sub.

**Decision:** Optional `REDIS_URL`; when absent, the app degrades to in-memory rate limits and an in-process event bus.

**Consequences:**

- Production should always set Redis for correct limits and realtime across machines.
- Local dev can run without Redis for quicker iteration.

## ADR-005: Zod contracts in `/shared` consumed by backend and frontend

**Context:** Duplicate validation rules drift between Joi (legacy) and client forms.

**Decision:** Zod schemas live under `shared/schemas`; Express uses `validate()` middleware; the Vite app imports the same shapes where useful.

**Consequences:**

- Single source of truth for auth/register/post payloads.
- Both apps resolve `@shared` / relative paths to the folder at repo root (not an npm workspace package).
