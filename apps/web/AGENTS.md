# AGENTS.md — apps/web

The Next.js product app (`@marquill/web`). Read the root [AGENTS.md](../../AGENTS.md) first; it has the repo map, the cross-app contracts, and the working rules. This file covers only the web app.

## Commands

Run these from `apps/web`, or from the root with `bun run --filter @marquill/web <script>`:

```bash
bun run dev        # dev server at localhost:3000 (needs the api on :3500 for real data)
bun run build      # production build
bun run typecheck  # tsc --noEmit
bun run test       # bun test
bun run lint       # ESLint (existing backlog; lint only the files you touched)
```

Run `bun run typecheck` and `bun run test` before committing, and `bun run build` if you touched config or routing.

## Tests

Tests are `*.test.ts(x)` files beside their source, run by `bun test` using `bun:test`. Component tests call `GlobalRegistrator.register()` from `@happy-dom/global-registrator` at the top of the file and render with `@testing-library/react`; copy the setup from an existing `app/redesign/*.test.tsx`. There is one React version (19.2.4) across the workspace. A second copy breaks hooks in tests with "Invalid hook call".

## Architecture

**Stack:** Next.js 16 App Router, TypeScript, Tailwind CSS v4.

### Auth & Routing
Authentication is managed by Clerk. `app/layout.tsx` installs `ClerkProvider`, and `proxy.ts` protects `/dashboard`, `/artifacts`, `/series`, `/posts`, `/billing`, `/calendar`, `/settings`, and `/onboarding`. Server components use `auth()` from `@clerk/nextjs/server`; unauthenticated users are redirected to `/sign-in`. Workspace routes read the backend onboarding profile and redirect incomplete users to `/onboarding`; completed users who visit onboarding are redirected to `/dashboard`.

### API Pattern
Authenticated browser-to-backend requests must use `apiFetch` from `app/lib/api.ts`. It asks the active Clerk session for a fresh token, sends it as a Bearer token, and keeps `credentials: "include"` for backend compatibility. Use plain `fetch()` only for external resources such as stock images, presigned uploads, and raw image downloads.

```ts
import { apiFetch } from "../lib/api";

const res = await apiFetch(`${process.env.NEXT_PUBLIC_API_BASE_URL}/endpoint`, {
  method: "POST",
  headers: { "Content-Type": "application/json" },
  body: JSON.stringify(payload),
});
if (!res.ok) throw new Error(await res.text());
const data = await res.json();
```

Clients under `app/redesign/` may use `readApi` and `jsonRequest` from `app/redesign/api.ts`. These wrap `apiFetch` with JSON parsing, consistent error handling, and feature-limit error normalization:

```ts
const data = await readApi<ResponseType>(
  `${API_BASE}/endpoint`,
  jsonRequest(payload, { method: "POST" }),
);
```

The endpoints, payloads, and error semantics are documented in [`apps/api/docs/api/`](../api/docs/api/README.md). Read the relevant file there before calling or changing an endpoint.

Server components use the helpers in `app/lib/session.ts` to mint fresh Clerk credentials and forward both the `Authorization` and `Cookie` headers to the backend. The public client base URL comes from `NEXT_PUBLIC_API_BASE_URL`; server-side backend calls use `BACKEND_API_URL`.

### Server vs Client Components
- **`page.tsx` (server):** authenticates with Clerk, fetches initial data, and passes it as props
- **`*Client.tsx` (client):** owns interactivity, state, and backend mutations through `apiFetch` or the redesign API helpers
- No server actions — mutations are client-side requests

### Onboarding Flow (`app/onboarding/`)
6-step post-signup flow. State is owned by `OnboardingClient.tsx`; step UIs live in `steps.tsx`; shared primitives (Progress, RadioTile, GoalTile, Chip) in `components.tsx`; styles in `onboarding.css`. The flow branches on `persona` ("creator" | "writer") — step 2 and goals differ per persona. Server enums for API payloads live in `types.ts`.

## Design system

[docs/design-system.md](docs/design-system.md) is the contract for size, spacing, and emphasis in the product UI. Read it before any UI change. In short:

- Use the tokens at the top of `app/globals.css` (`--fs-*`, `--ctl-*`, `--r-*`, `--gutter`, `--card-pad`, `--gap-section`). Don't add raw font sizes, control heights, or radii, and don't add colors.
- Change the shared `.mq-*` class instead of overriding it per screen. No inline size styles.
- One filled primary button per region; actions that repeat on cards or rows use the secondary style.
- One title per screen on mobile, and no clipping or sideways scroll at 360px.
- Before calling a UI change done, look at real screenshots at 1440x900 and 390x844, in light and dark, with populated data rather than an empty account.

## Environment Variables
- `NEXT_PUBLIC_API_BASE_URL` — backend root (defaults to `http://localhost:3500/api/v1`)
- `BACKEND_API_URL` — absolute backend root for server-side requests (defaults to `http://localhost:3500/api/v1`)
- `NEXT_PUBLIC_UNSPLASH_ACCESS_KEY`, `NEXT_PUBLIC_PEXELS_ACCESS_KEY` — stock images in post creation
- `NEXT_PUBLIC_SERIES_ENABLED` — `true` turns on the Series UI (`isSeriesEnabled` in `app/lib/flags.ts`); anything else, or unset, leaves out every link to it and makes `/series` a 404. Put every new Series entry point behind it. Next inlines it, so changing it needs a rebuild or a dev server restart

<!-- BEGIN:nextjs-agent-rules -->

# This is NOT the Next.js you know

This version has breaking changes — APIs, conventions, and file structure may all differ from your training data. Read the relevant guide in `node_modules/next/dist/docs/` (resolved from this file's directory; in monorepos the `next` package may not be visible from the repo root) before writing any code. Heed deprecation notices.

This block is written and re-added by `next dev` — verify at `node_modules/next/dist/server/lib/generate-agent-files.js`. Removing it from a diff only re-creates the uncommitted change; committing it with your work keeps the tree clean.

<!-- END:nextjs-agent-rules -->
