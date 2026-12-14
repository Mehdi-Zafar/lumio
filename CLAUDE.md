# Lumio

Video conferencing platform. Spec: `SPEC.md`. Design: `DESIGN.md` + `design/`. Progress: `PROGRESS.md`.
Decisions: `docs/decisions.md` (add an entry for every non-obvious choice).

## Layout

- `apps/web` React + Vite SPA, TanStack Router (file routes in `src/routes`, auto code-split), Tailwind v4.
- `apps/api` Fastify API (all secrets and server logic). Dev: `tsx watch`; prod: esbuild bundle.
- `apps/agent` LiveKit Agents worker: live transcription and captions (AI features come later). Joins only rooms the
  API dispatches it to.
- `packages/ui` tokens (`tokens.css`), Tailwind bridge (`tailwind.css`), theme logic, primitives.
- `packages/shared` Zod schemas and types shared by API and client.
- `packages/db` Drizzle schema, client and migrations (`drizzle/`).

## Commands

```sh
pnpm install
pnpm infra:up                 # Postgres :55432, Redis :6379, LiveKit :7880, Egress, S3 :9000, speech-to-text :8010
pnpm db:migrate               # apply migrations
pnpm dev                      # api :3001 + web :5173 (Vite proxies /api and /ws) + agent (health :8081)
pnpm typecheck && pnpm lint && pnpm test
pnpm e2e --project=chromium   # Playwright with fake camera/mic; starts api, web and agent if not running
pnpm db:generate              # after editing packages/db/src/schema.ts
```

## Conventions

- Colors, radii, type and motion come from tokens only. No hex values in components; the Tailwind palette is
  cleared, so use `bg-surface`, `text-muted`, `rounded-tile`, `text-14` etc.
- Every API input is validated with Zod at the boundary; errors use `AppError` from `@lumio/shared`.
- Never log tokens, cookies, chat content or transcripts.
- Browser-only or platform calls go through `apps/web/src/platform` so Electron can swap them.
- Prefer explicit sequential steps over long chains; one responsibility per hook/component.
- TypeScript is pinned to 6.0.x (see decisions D1).
- Files go through `apps/api/src/services/storage.ts` and are served only via the access-checked
  `/api/files/:id` redirect to a short-lived presigned link; never expose bucket URLs (D27).
- Realtime topics: a socket gets its own `user:<id>` automatically; every other prefix (`conv:`, `presence:`,
  `meeting:`) needs a `hub.authorize` entry in `server.ts`, otherwise subscribing is refused.
- No side effects (toasts, sockets, API calls) inside React state updaters: StrictMode runs them twice.
- Room metadata (`RoomState` in `@lumio/shared`) is the only way the call learns it is being recorded or
  transcribed. Publish it before capture starts (D37).
- A participant is not necessarily a person: filter agents and recorders (`isPerson` on the server, `isAgent` in
  the web app) anywhere people are listed or counted.
- A person in a breakout room or huddle is connected to two rooms (D42). `useCallRooms()` gives the meeting room
  (people, chat, room state) and the one the microphone goes to; the `RoomContext` around the stage and dock is the
  breakout room when in one. New call UI must pick deliberately.
- What the meeting hears from someone who is away is decided by their server permissions (D43). Change permissions
  only through `services/moderation.ts`, so that stays true.
- Notes and whiteboard go through the run's shared document on `/ws/collab`; polls, questions and the agenda go
  through REST, and only the server announces their changes (D46, D47).
- Speech-to-text and, later, LLMs sit behind provider-neutral settings; features hide when unconfigured.
