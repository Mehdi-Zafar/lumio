# Build prompt: a modern video conferencing platform

> How to use: save this as `SPEC.md` next to `DESIGN.md` and a `design/` folder of screenshots, then give Claude Code the one build prompt.

---

## 1. Role and goal

You are a senior full-stack engineer and product designer with deep WebRTC experience. Build **Lumio**, a production-quality video conferencing platform in the class of Zoom and Google Meet. It ships as a web app first and later as a desktop app from the same codebase.

What sets it apart: a distinctive, customizable interface, and meetings that leave behind usable outcomes (decisions, tasks, searchable moments).

## 2. How to work

- Build in the phases in section 9, as vertical slices (backend, frontend and tests together).
- Work through all phases in order without waiting for approval. Plan each phase briefly, then build it.
- At the end of each phase: run typecheck, lint and tests, try the flow in a real browser with at least two participants, fix what fails, commit, and update `PROGRESS.md` with what works, what does not and what was skipped. Then start the next phase.
- Within a phase, do not add features or dependencies that belong to a later one.
- Never mark something done that you have not run. Do not fake features with placeholders.
- If something needs credentials, paid services or hardware you lack, build it behind configuration, document the setup in `PROGRESS.md` and carry on.
- Use the latest stable version of every library. Check the registry and official docs before installing; do not rely on remembered APIs.
- Record architecture decisions in `docs/decisions.md`. Keep `CLAUDE.md` current with commands and conventions.
- If a requirement here conflicts with how a library actually behaves, tell me. Do not silently work around it.

## 3. Stack

| Area | Choice |
|---|---|
| Monorepo | pnpm workspaces + Turborepo, TypeScript strict |
| Web | React + Vite single-page app (no Next.js or SSR), TanStack Router with lazy-loaded routes |
| Styling and UI | Tailwind CSS, Radix primitives (shadcn/ui as a base, heavily restyled), Motion |
| Client state | Zustand for UI state, TanStack Query for server state |
| Media | LiveKit (self-hosted SFU), `livekit-client`, `@livekit/components-react` hooks, `livekit-server-sdk` |
| Recording | LiveKit Egress to S3-compatible storage (MinIO locally) |
| AI | LiveKit Agents for live transcription; STT and LLM behind provider-agnostic interfaces |
| API | Fastify, Zod schemas shared with the client |
| Realtime app events | WebSocket service for lobby, presence and persistent chat; LiveKit data channels for ephemeral in-call events |
| Data | PostgreSQL + Drizzle, Redis |
| Auth | Better Auth, mounted in the Fastify API: email, Google, guest join by link, secure HTTP-only cookies |
| Collaboration | Excalidraw (whiteboard), Tiptap + Yjs (shared notes) |
| Desktop (later) | Electron, for consistent Chromium WebRTC and screen capture on all platforms |
| Testing | Vitest, Playwright with fake media devices |
| Local dev | Docker Compose for Postgres, Redis, LiveKit, Egress, MinIO |

Layout: `apps/web`, `apps/api`, `apps/agent`, `apps/desktop` (Phase 7), `packages/ui`, `packages/shared`, `packages/db`.

The web app is static files; all server logic and secrets live in `apps/api`. Only non-secret values go in `VITE_` variables. In development, proxy API and WebSocket traffic through the Vite dev server. The desktop app reuses the same Vite build.

Keep all browser-only and platform-specific calls (screen capture, notifications, shortcuts, window control) behind a `platform` interface, so the desktop app swaps the implementation without touching feature code.

## 4. Core features

**Joining**
- Instant, scheduled and recurring meetings; personal room; invite links; `.ics` export
- Pre-join screen: camera preview, device pickers, mic level, background preview, network test
- Waiting room, passcode, lock meeting, guest access without an account

**In call**
- Audio and video with simulcast, dynacast and adaptive stream; automatic reconnection
- Grid, speaker, sidebar and spotlight layouts; pinning; pagination for large calls
- Screen share (screen, window, tab, with tab audio), multiple presenters, annotation
- Noise suppression, echo cancellation, background blur and virtual backgrounds
- Reactions, raise hand with an ordered speaker queue, push-to-talk
- Live captions
- Breakout rooms, polls, Q&A with upvotes
- Recording with a visible indicator and consent notice for everyone

**Chat**
- Meeting chat that persists after the call, direct messages, channels
- Threads, mentions, emoji reactions, file sharing, markdown, code blocks, search
- Typing indicators and unread state

**Calling and workspace**
- 1:1 and group calls from chat, with ringing, accept, decline and missed-call states
- Contacts, presence and status, meeting history, notifications

**Host controls**
- Host, co-host, participant and guest roles
- Mute, stop video, remove, admit; permissions for share, chat and unmute

## 5. Differentiating features

1. **Catch me up**: a late joiner gets a private summary of what they missed, with timestamps.
2. **Live outcomes rail**: AI proposes decisions and action items during the call; a participant confirms or edits each before it is saved. Nothing is saved unconfirmed.
3. **Moments**: anyone can press a key to bookmark the last 30 seconds; moments link into the recording and transcript.
4. **Agenda mode**: timed agenda items, a gentle overrun signal, and notes grouped by item.
5. **Private talk-time nudge**: shows only to you how much you have spoken. Never shown to others.
6. **Side huddle**: a temporary private audio conversation inside the meeting while the main room plays quietly.
7. **Connection doctor**: plain-language diagnosis ("your upload is dropping") with one-click fixes.
8. **Meeting page**: after the call, one searchable page with summary, tasks, chat, notes, whiteboard and recording.
9. **Command palette** (Cmd/Ctrl+K) for every in-call and app action.

## 6. Design direction

Follow `DESIGN.md` for colors, type, shape and the in-call, pre-join and mobile layouts. Do not drift toward a generic SaaS look or a copy of Zoom, Meet or Teams.

Principles:
- **Stage and dock**: video is the stage and fills the screen. Controls live in a floating dock that fades when idle and returns on movement or keyboard focus.
- **Modular panels**: chat, people, notes, outcomes and captions can be docked, resized, floated or hidden. Layouts can be saved as presets ("Presenting", "Workshop", "Focus").
- **Customizable**: accent color, density, corner radius, tile shape, dock position, background ambience, reorderable dock buttons. Preferences sync to the account.
- **Theme**: Light, Dark and System, with **System as default**. Follow OS changes live, with no flash of the wrong theme on load (a small inline script in `index.html` applies it before React mounts).
- **Tokens only**: semantic CSS variables for all color, spacing, type and motion. No hard-coded colors in components.
- **Motion** explains state changes (join, leave, layout switch), and respects reduced-motion.
- **Accessibility**: WCAG 2.2 AA, full keyboard use, screen reader announcements, captions that can be resized. Custom accent colors must be contrast-checked.
- **Responsive** from phone to ultrawide.
- **Mobile web**: touch-first in-call screens, compact bottom dock, swipeable video pages, panels as bottom sheets, camera switching, safe areas, portrait and landscape. Handle incoming calls, screen lock and app switching. Hide unsupported features. Verify every phase on iOS Safari and Android Chrome.
- Design empty, loading, error, permission-denied and reconnecting states for every screen.

## 7. Engineering standards

- Prefer explicit sequential steps over long method chains.
- Hooks and components have a single responsibility; no duplicated logic.
- Validate every input at the boundary. Typed errors with user-readable messages.
- Mint LiveKit tokens only on the server, short-lived, with least-privilege grants. Enforce host permissions on the server, never only in the UI.
- Rate limit joins, passcode attempts and chat. Authorize every room, file and recording request.
- Never log tokens, chat content or transcripts.
- Handle: no camera or mic, denied permissions, device unplugged mid-call, network switch, host leaving, duplicate join.
- Targets: join in under 3 seconds on good broadband; smooth at 50 participants with pagination.

## 8. Privacy and encryption

- Encrypt in transit and at rest.
- Offer an optional **end-to-end encrypted** meeting mode using LiveKit E2EE. In that mode, server recording, server transcription and AI features are unavailable. Disable them visibly and say why.
- AI features are opt-in per meeting and announced to all participants.

## 9. Phases

| Phase | Scope | Done when |
|---|---|---|
| 0 | Monorepo, Docker Compose, CI, design tokens and theming from DESIGN.md | Tokens and both themes match DESIGN.md |
| 1 | Auth, guest link, pre-join, audio/video room, basic grid, leave | Two browsers hold a stable call |
| 2 | Layouts, screen share, device switching, reactions, host controls, waiting room, reconnection | A host can run a real meeting |
| 3 | Meeting chat, DMs, channels, files, presence, ringing calls | Chat survives reload and calls ring |
| 4 | Scheduling, recording, captions, transcript, meeting page | A recording plays back with its transcript |
| 5 | Whiteboard, notes, polls, Q&A, breakouts, side huddle, agenda | Each works with three participants |
| 6 | Catch me up, outcomes rail, moments, connection doctor, customization presets, E2EE mode | Features in section 5 work end to end |
| 7 | Electron desktop: tray, global shortcuts, native notifications, deep links, mini floating window, auto-update, installers | Installable on Windows and macOS |
| 8 | Hardening: load test, accessibility audit, security review, deployment with TURN over TLS | Deployable to production |

## 10. Out of scope unless I ask

Native mobile apps, phone dial-in (SIP), billing, webinar or livestream mode, remote desktop control, third-party calendar sync, enterprise SSO.