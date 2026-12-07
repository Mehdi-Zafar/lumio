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
