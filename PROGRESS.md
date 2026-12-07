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
