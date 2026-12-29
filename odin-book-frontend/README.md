# Odin Book web app

The React SPA for [Odin Book](../README.md). React 19 + TypeScript + Vite 8, TanStack Query 5, React Router 7, Tailwind CSS 4 with design tokens, Radix UI and Sonner, plus optional Sentry.

## Run it

```bash
npm ci
cp .env.example .env      # VITE_API_URL=http://localhost:3000, VITE_TOKEN=odin_book_token
npm run dev               # http://localhost:5173 (the API must be running, see ../odin-book-backend)
```

| Variable (build time) | Required | Purpose                                                                                                             |
| --------------------- | -------- | ------------------------------------------------------------------------------------------------------------------- |
| `VITE_API_URL`        | yes      | API origin as the **browser** reaches it (also used for the SSE stream)                                             |
| `VITE_TOKEN`          | no       | localStorage key for the JWT (`odin_book_token`)                                                                    |
| `VITE_GIPHY_API_KEY`  | no       | enables the GIF picker; without it the GIF button is disabled and says why. Use your own key, never a committed one |
| `VITE_SENTRY_DSN`     | no       | browser error reporting (lazy-loaded)                                                                               |

## Scripts

| Script               | Description                                              |
| -------------------- | -------------------------------------------------------- |
| `dev` · `preview`    | Vite dev server · serve the production build (`dist/`)   |
| `build`              | `tsc -b` + `vite build`                                  |
| `lint` · `typecheck` | ESLint · `tsc --noEmit`                                  |
| `test`               | Vitest in watch mode; `npm test -- --run` runs once (CI) |

## Structure

```text
src/
  app/                 router (lazy routes), providers, layouts (MainLayout: three columns → icon rail → mobile tabs; Messages: list + thread from 1000 px)
  features/
    auth/              session context (useAuth), login/sign-up logic, route guards
    posts/             post card, composer (uploads, GIFs, emoji, alt text, drafts), feeds, interactions
    social/            profiles, follow/mute/block, lists, profile media
    notifications/     list, unread counts and badges
    messages/          conversations, threads (optimistic send, read receipts, typing, presence)
    realtime/          RealtimeProvider: one EventSource per tab, tickets, backoff; useRealtimeEvent
  shared/api/          apiFetch + ApiError, query client, queryKeys, uploads (see shared/api/README.md)
  shared/lib/          post cache updates across every feed, cn(), Giphy client
  components/          app chrome (sidebars, mobile nav) and shared widgets
  components/ui/       design-system primitives: Button, IconButton, Modal, ConfirmDialog, EmptyState, … (see components/ui/README.md)
  pages/               route components
  tests/               Vitest + Testing Library + MSW (handlers mirror the real API shapes)
```

Request and response types come from `../shared` (`@shared/types`, `@shared/schemas/*`), the same zod contracts the API validates with.

## Conventions

- Server state lives in TanStack Query only. Every request goes through `apiFetch` and forwards the query `signal`. Branch on `error.code`, never on message text. Never handle `401` yourself: the session logs out and redirects.
- Optimistic updates patch every cached copy of a post (feeds, threads, quotes) and roll back on error.
- Colours come from tokens (`bg-accent text-accent-fg`, `text-accent-ink`, `text-muted`, `border-border`), never hex literals or `black`/`white`, so they work in the light and the dark theme. Use the `ui/` primitives for buttons, dialogs and states.
- Page titles: `useTitle("Page")`, which appends " / Odin Book".

## Deploying

Vercel (`vercel.json`: SPA rewrites, caching and security headers incl. CSP) or the nginx image (`Dockerfile`, `nginx/`). The CSP's `connect-src` must include your API origin. See [docs/deployment.md](../docs/deployment.md).
