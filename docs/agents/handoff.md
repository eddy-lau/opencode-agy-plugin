# Handoff
> Last updated: 2026-12-19   By: agy

## State
- Implemented `packages/gateway-client` (`@mgy-toolkit/gateway-client`): pure-ESM zero-dependency client for Node 20+ and Bun with base URL resolution, query redaction, typed errors (`auth_required`, `workspace_not_allowed`, `not_found`, `unreachable`), full session/message/model/slash normalizers, plan `proceedPlan` (`SendUserCascadeMessage` `artifactComments`) & `dismissProceed`, `DeleteCascadeTrajectory { cascadeId }`, hardened RFC 6455 WS client (unmask fix + `wss://` via `node:tls`), and `historyEpoch`-aware stream+polling watcher.
- Converted `packages/mgy-cli` to Node ESM (`"type": "module"`) importing `@mgy-toolkit/gateway-client` with serialized promise-chain Herdr socket writes, lazy atomic `~/.config/mgy-cli/herdr-seq`, awaited `pane.release_agent`, `mgy-cli` request ID prefix, explicit `--gateway`/`--dir` in `resume_argv`, `--model` validation, optionless/substep interaction handling, `ACTION`/`ERROR`/`canProceed` (`/proceed`) support, and history-floor deduplication on WS attach. Symlink `~/.local/bin/mgy-cli` verified under plain Node.
- Implemented `packages/opencode-mgy-tui`: OpenCode V2 server plugin (`mgy.tui.server`, typed `MgyRpc` contract, ref-counted 30s-lease `WatcherManager`, heavy-blob DTO sanitization) and Solid-precompiled TUI plugin (`mgy.tui`, committed `tui.js` with zero `jsxDEV`/`jsx-runtime`, `/mgy` full-screen route, shared-poller `sidebar.content` & `home.footer.status` slots, theme-token `SyntaxStyle`, multi-pane storage & RPC location isolation, approval/multi-question overlay, plan proceed banner, slash completion + `//` local escapes).
- Linked `~/.config/opencode/plugins/mgy-tui -> packages/opencode-mgy-tui` (no duplicate `opencode.json` entry); verified `opencode plugin list` shows `mgy.tui.server` alongside all existing plugins.
- Verified end-to-end: 26 unit tests (176 assertions) passing across all 3 packages, `tsc --noEmit`, `node --check`, live `mgy-cli` + Herdr lifecycle (`idle → working → idle → blocked → released`), live OpenCode `/mgy` + `/reload`, live iOS-compatible session creation (normal & `/plan`, canonical `file://` URI, no `ses_...`), live cross-client streaming & delete reconciliation, `ACTION`/`canProceed` rendering, and two concurrent OpenCode panes (Repo A & Repo B) with isolated drafts/sessions/events and abrupt pane kill.

## In flight
- None (v1 complete and verified). Deferred v2 items: diffs/changes view, artifacts/images attachments, terminals, automations, quota page, full subagents/workflows views.

## Notes
- Runtime state outside repo: `~/.config/mgy-cli/herdr-seq`, `~/.multigravity/.env` (`MULTIGRAVITY_ALLOWED_WORKSPACE_ROOTS=~:/Volumes/Orico/Projects`).
- OpenCode V2 client RPC calls must pass `{ location: context.location ?? context.data.location.default() }` so shared-server calls route to the pane's exact directory instance and emitted `event.location.directory` matches the pane filter.
