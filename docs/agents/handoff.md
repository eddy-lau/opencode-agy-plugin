# Handoff
> Last updated: 2026-12-19   By: opencode

## State
- Initialized public monorepo `eddy-lau/mgy-toolkit` (renamed from `eddy-lau/mgy`) at `/Volumes/Orico/Projects/Personal/mgy-toolkit`; root package name `mgy-toolkit`.
- Imported existing standalone `mgy-cli` into `packages/mgy-cli/bin/mgy-cli`; `~/.local/bin/mgy-cli` points to it via symlink.
- Added implementation prompt for planned `gateway-client` + `opencode-mgy-tui` OpenCode V2 TUI plugin at `docs/prompts/opencode-mgy-tui.md`.
- Architecture reviewed by `agy` (2026-12-19) against live gateway v1.3.6, Multigravity iOS parity, Herdr integration, and OpenCode v2.6.3 plugin mechanics; prompt updated with iOS/Herdr compatibility contracts, P0/P1 fixes, and E2E verification matrix.
- Plugin implementation intentionally deferred.

## In flight
- Implement `packages/gateway-client` + `packages/opencode-mgy-tui` per prompt; then validate in OpenCode TUI and update docs.

## Notes
- Runtime state outside repo: `~/.config/mgy-cli/herdr-seq`, `~/.multigravity/.env` (`MULTIGRAVITY_ALLOWED_WORKSPACE_ROOTS=~:/Volumes/Orico/Projects`).
