# Architecture decisions

Short records of choices made while building Lumio. Newest at the bottom of each phase.

## Phase 0

**D1. TypeScript pinned to 6.0.3, not 7.0.** The latest TypeScript (7.0.2, the native Go port) is outside
typescript-eslint 8.75's supported range (`>=4.8.4 <6.1.0`). Type-aware linting matters more than compiler
speed here, so the toolchain uses 6.0.3. Revisit when typescript-eslint supports 7.x.

**D2. SeaweedFS instead of MinIO for local S3.** The spec asks for MinIO locally, but `minio/minio` and
`quay.io/minio/minio` are no longer pullable. SeaweedFS (`chrislusf/seaweedfs`) exposes an S3-compatible API on
port 9000 with static credentials from `infra/s3.json`. The app only speaks the S3 API, so any S3-compatible store
(AWS S3, R2, MinIO if you have an image) works in production by changing env vars.

**D3. Egress shares LiveKit's network namespace in Docker.** LiveKit advertises `127.0.0.1` as its ICE address
so browsers on the host reach it through Docker's port mapping. Egress also joins rooms over WebRTC; inside its
own container `127.0.0.1` would be itself, so it runs with `network_mode: service:livekit`.

**D4. Postgres on host port 55432.** This machine already has native Postgres services on 5432 and 5433.

**D5. Workspace packages ship TypeScript source.** `@lumio/ui`, `@lumio/shared` and `@lumio/db` export `src/`
directly. Vite compiles them for the web app; the API is bundled with esbuild (`apps/api/build.ts`), which inlines
workspace packages and keeps third-party dependencies external. No per-package build step is needed.

**D6. Token-only colors are enforced by Tailwind config.** `packages/ui/src/tailwind.css` clears Tailwind's
default palette (`--color-*: initial`) and maps only semantic tokens, so `bg-red-500` and friends do not exist.
Raw values appear only in `tokens.css`. A unit test parses DESIGN.md and fails if any token drifts.

**D7. Theme boot script lives in `@lumio/ui` and is inlined by a Vite plugin.** One source of truth for the
"no flash" logic: `themeBootScript` is injected into `<head>` by `transformIndexHtml`, runs before CSS paints,
and also applies saved accent, density and radius preferences.

**D8. Spacing scales with density.** Tailwind's `--spacing` is bound to `--space-unit` (`4px * --density`), so
a compact or comfortable density preference changes the whole layout. Touch targets use `min-h-11` style
minimums and the `--touch-target` token, and density is clamped so they stay at least 44px.

## Phase 1

**D9. Guests are Better Auth anonymous users.** "Join by link without an account" uses the `anonymous` plugin:
the browser gets a real HTTP-only session cookie, so every API call (join, later chat) is authorized the same
way. Guests cannot create meetings (`requireAccount`). Their chosen display name is stored on the anonymous user.

**D10. LiveKit identity = user id.** One identity per person per room. A second join from another tab or device
replaces the first; the first tab shows "You joined from somewhere else" with "Use this tab instead". This is
the spec's "duplicate join" handling and keeps roles and history keyed by user.

**D11. Join tokens are minted per join, live 10 minutes, carry least-privilege grants.** No `roomAdmin`,
`roomRecord` or `canUpdateOwnMetadata`; role lives in server-set participant metadata. LiveKit refreshes tokens
for connected clients, so long calls are unaffected. Host powers will go through API routes that check the role.

**D12. Pre-join tracks are handed to the call.** The camera and mic opened for the preview are published as-is
(blur processor included), so joining does not re-open devices: faster joins and no camera flicker. If Join is
pressed before a preview track has started, the call acquires the device itself.

**D13. Meeting history from LiveKit webhooks.** Join rows are written when the token is minted; `participant_left`
(scoped to rows created before that connection joined, so a rejoin is not closed) and `room_started`/`room_finished`
keep status and times correct. LiveKit reaches the API at `host.docker.internal:3001` in development.

**D14. Network check measures the path to Lumio's API.** Latency (median of 3 pings), 256 KB download and upload
against `/api/network/*`. It is a fast pre-join signal, not a WebRTC test; Phase 6's connection doctor adds live
WebRTC stats.

**D15. Background blur uses `@livekit/track-processors`.** By default it downloads the MediaPipe segmentation
model from Google's CDN on first use. To self-host, pass `assetPaths` (see the library docs). The toggle is hidden
when the browser lacks support.

**D16. Grid tiles are sized by a best-fit search.** `fitGrid` tries every column count and keeps the one with the
largest 16:9 tiles for the stage's measured size, so the same grid works on a phone in portrait and on ultrawide.
