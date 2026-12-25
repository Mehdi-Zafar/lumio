# Lumio

Video conferencing platform. Spec: `SPEC.md`. Design: `DESIGN.md` + `design/`. Progress: `PROGRESS.md`.
Decisions: `docs/decisions.md` (add an entry for every non-obvious choice).

## Layout

- `apps/web` React + Vite SPA, TanStack Router (file routes in `src/routes`, auto code-split), Tailwind v4.
- `apps/api` Fastify API (all secrets and server logic). Dev: `tsx watch`; prod: esbuild bundle.
- `apps/agent` LiveKit Agents worker: live transcription and captions. Joins only rooms the API dispatches it to.
  The assistant (suggestions, catch-up, summary) runs in the API, against an OpenAI-compatible language model.
- `apps/desktop` Electron shell around the web app served by a Lumio server (D66): tray, mini window, shortcuts,
  `lumio://` links, updates. `src/main` main process, `src/preload` bridge, `src/panels` its own small pages.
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
cd deploy && docker compose up -d --build  # production stack; needs deploy/.env from init.sh (docs/deployment.md)
pnpm --filter @lumio/desktop dev          # desktop app; LUMIO_SERVER_URL=http://localhost:5173 for the local stack
pnpm --filter @lumio/desktop e2e          # Playwright against the real Electron app
pnpm --filter @lumio/desktop package:win  # installer in apps/desktop/release (settings: electron-builder.config.mjs)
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
- Speech-to-text and LLMs sit behind provider-neutral settings (`STT_*`, `LLM_*`); features hide when unconfigured.
  `AI_ENABLED` (default off) is the master switch: a new AI feature must disappear from the UI and refuse on the
  server while it is off (D61).
- Meeting content reaches a language model only through `services/llm.ts`, and only while the host has the
  assistant on. The model proposes; only what a person confirms or writes is saved (D49).
- An encrypted meeting’s key lives after `#` in the link and is never sent to the server (D54). Anything new on the
  server that needs the meeting’s media or words must refuse when `settingsOf(meeting).encrypted`.
- A new in-call action also goes into `features/call/use-call-commands.ts`, so the command palette (Ctrl/Cmd+K)
  has it.
- Appearance choices are applied in `features/preferences/apply.ts` and synced to the account; add a choice to the
  `Preferences` schema in `@lumio/shared`, not to `localStorage` on its own.
- The desktop bridge type is `DesktopBridge` in `@lumio/shared`; web code reaches it only through `platform()`. Every
  new message to the main process checks its sender in `apps/desktop/src/main/ipc.ts` and validates its input (D67).
