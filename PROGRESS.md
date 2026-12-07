# Progress

Status per phase. "Verified" means it was run, not just written.

## Phase 0: Monorepo, infra, CI, tokens and theming — done

Works (verified):
- pnpm workspaces + Turborepo; `pnpm typecheck`, `pnpm lint`, `pnpm test` pass across 5 packages.
- Docker Compose: Postgres 17, Redis 7, LiveKit 1.13.11, Egress 1.15 (reports "service ready"), SeaweedFS S3.
- Design tokens from DESIGN.md in `packages/ui/src/tokens.css`; unit test parses DESIGN.md's table and checks
  all 11 tokens and 4 tile colors in both themes, plus WCAG AA contrast for text, muted text and accent text.
- Theme: Light, Dark, System (default). Playwright (real Chromium) verifies OS changes are followed live,
  computed token values match in both themes, and a stored theme is applied before first paint (no flash).
- `/styleguide` route shows every token, type size, radius and control in both themes.
- API `/api/health` checks Postgres and Redis (integration test against Compose services).

Not yet / skipped:
- CI workflow written (`.github/workflows/ci.yml`) but not run: there is no GitHub remote.
- Multi-participant browser check does not apply to Phase 0 (no calls yet).

Setup notes:
- MinIO images are no longer published; SeaweedFS replaces it (decision D2).
- Postgres is on host port 55432 because 5432/5433 are taken by native services on this machine.

## Phase 1: Auth, guest link, pre-join, room, basic grid, leave — done

Works (verified):
- Email + password sign-up/sign-in (Better Auth, HTTP-only cookies, Redis-backed rate limits). Guest join by
  link via anonymous sessions; guests cannot create meetings (API tests).
- Instant meetings with invite codes (`/m/kqd-mvwx-pta`); "Copy invite link" in the call.
- Pre-join: mirrored camera preview, mic/camera toggles, live mic level meter, microphone/camera/speaker pickers
  (speaker hidden where `setSinkId` is unsupported), "Sara and Bilal are already here" from LiveKit, network check
  (latency + throughput to the API), camera/mic denied / missing / busy messages with "Try again".
- LiveKit room with simulcast, dynacast, adaptive stream, RED/DTX; pre-join tracks are published directly.
- Basic grid sized by best fit; speaker glow; name chip with "· speaking" and a muted mic badge; floating dock
  (Mute, Stop video, Leave) that fades when idle and returns on movement or focus; "Click to hear the meeting"
  when autoplay is blocked; Reconnecting / Connection good / poor / lost in the top bar.
- End states: left (with Rejoin), duplicate join from another tab, removed, ended, connection lost.
- LiveKit webhooks keep meeting status and participant history current (checked in Postgres).
- Playwright, two separate browser contexts through the real SFU: video frames keep advancing on both sides over a
  15 s window, mute and stop-video propagate, leave works, second-tab join disconnects the first, fast Join before
  the preview starts still publishes camera and mic. Pixel 7 emulation: guest joins, tiles stack, 44 px targets.

Not verified / known gaps:
- Background blur is wired (`@livekit/track-processors`) but not visually verified: the fake camera is a flat test
  pattern. Verify on a real camera.
- Google sign-in is built behind config and was not run (no credentials). Setup: create an OAuth client at
  https://console.cloud.google.com/apis/credentials with redirect URI `<APP_ORIGIN>/api/auth/callback/google`, then
  set `GOOGLE_CLIENT_ID` and `GOOGLE_CLIENT_SECRET`.
- Email verification and password reset are not enabled (no email provider configured).
- Real iOS Safari / Android Chrome devices were not available; mobile was checked with Chromium Pixel 7 emulation.
