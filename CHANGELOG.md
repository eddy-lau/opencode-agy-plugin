# Changelog

All notable changes to `opencode-agy-plugin` are documented in this file.

The format is based on [Keep a Changelog](https://keepachangelog.com/en/1.1.0/).

## [Unreleased]

## [1.0.0] - 2027-01-01

### Added
- **Permission modal `⚠ Dangerously skip permissions` option**: immediately restarts `agy acp` with Google's official `--dangerously-skip-permissions` flag mid-turn, fast-resumes via `session/resume`, and continues seamlessly inside the same OpenCode turn with zero further prompts (falling back to deferred idle restart only if another concurrent session on the same subprocess is busy; live sidebar/footer TUI sync via `onSkipPermissionsChanged` and parity in `/agy-approve`, preserving zero client-side auto-approval).
- **Artifact viewer (`/artifact`, alias `/agy-artifact`)** with read-only brain artifact browsing (`~/.gemini/antigravity-cli/brain/<cascadeId>/`), native `ArtifactPane` (styled/raw Markdown toggle, `n`/`p` switching, copy content/path, fullscreen), clickable `/agy-traffic · /artifact` sidebar row, and zero-dependency auto-integration with [`opencode-file-viewer`](https://github.com/eddy-lau/opencode-file-viewer) (`fileviewer.view`) when installed.
- **3-layer automatic ACP transport recovery**: (1) self-heals closed/stale ACP clients automatically before starting a turn (preserving flags such as `--dangerously-skip-permissions`), (2) auto-reconnects and retries your original prompt once if a transport error occurs before any tools or output run, and (3) auto-reconnects + resumes via `session/resume` on mid-turn disconnects after tools/output started and opens an interactive OpenCode `Questions` prompt (`Reconnect & continue` / `Stop here` / custom write-in).
- **One-line stable `curl` installer (`install.sh`)**: installs the latest stable GitHub Release by default (supporting `opencode plugin add` with safe upgrade deduplication and directory-checkout fallback), `--with-file-viewer`, `--method <auto|opencode|dir>`, `--ref`, `--edge`, `--no-restart`, and `--uninstall`.
- **Public open-source launch & documentation hub**: revamped marketing `README.md` with live animated GIF demos (OpenCode TUI + Herdr lifecycle compatibility), dedicated documentation guides under `docs/`, `CONTRIBUTING.md`, `SECURITY.md`, `CODE_OF_CONDUCT.md`, GitHub Issue/PR templates, and GitHub Actions CI + release asset automation.

### Fixed
- **Preserved live `agy acp` turns across OpenCode plugin reloads**: introduced process-wide `WorkspaceRuntimePool` (`src/workspace-pool.ts`) so server reloads (skill/config changes, `/reload`, plugin reconciliation) reuse warm `agy acp` subprocesses, keep in-flight turns running without `Error: ACP transport closed`, and preserve runtime `--dangerously-skip-permissions`.
- **Preserved user-renamed OpenCode session titles** across subsequent `agy` turns instead of overwriting custom titles with upstream session names.
- Bounded long multi-line and single-line permission/question prompts (`formatBoundedQuestionBlock`) so approval choices always stay visible inside OpenCode's `Questions` dock.
- Compacted `prompt.footer.status` pill (`· agy` / `· !skip` while running) so OpenCode's working spinner stays visible on narrow split panes.
- Collapsed paired optional `*_other` write-in elicitation fields into parent choice questions and added multi-select `type: "array"` (`items.anyOf`/`oneOf`/`enum`) routing.

## [0.1.0] - 2026-12-23

### Added
- **Pure-ESM zero-dependency official `agy acp` client (`src/acp/`)**: JSON-RPC 2.0 over `stdio` compatible with Node 20+ and Bun, fast `session/resume` (with `session/load` fallback), `additionalDirectories`, `configOptions` (`thought_level`), `authenticate`/`logout`, opt-in `mcpServers`, and official `agy models`, `agy usage --json`, and `agy conversations clean`.
- **Native OpenCode V2 session TUI (`agy/*` provider)**: in-process AI SDK v3 UI-only bridge (`capabilities: { tools: false, input: ["text", "image", "audio", "pdf"] }`), streaming reasoning, inline unified edit diffs, native tool widgets, multimodal attachment forwarding (20/30 MiB limits), live context occupancy, mid-turn steering, and native `/fork` → ACP `session/fork`.
- **Session attach & native history import (`/agy`)**: native `dialog.select` picker with inline `ctrl+f` Fork, `ctrl+y` Copy resume command, `ctrl+d` Delete, `experimental.session.import` native multi-turn history import (plus zero-LLM `x-agy-replay` fallback), and `session.deleted` cleanup.
- **1-to-1 ACP mode & effort controls**: `Shift+Tab` (`Build` ↔ `Plan`), `Ctrl+T` (`default` → `accept-edits` → `auto`), `/agy-mode`, `/agy-effort` (`/agy-thought`), and clickable sidebar controls.
- **Strictly interactive approvals, rules & auth**: native `question` modal (`Yes`, atomic `settings.json` rule persistence, `No, cancel`, write-in steering, `Esc` cancel), `/agy-approve`, `/agy-permissions`, `/agy-login`, `/agy-logout`, and strictly opt-in `/agy dangerously-skip-permissions`.
- **Live commands/skills, quota & traffic inspector**: live `available_commands_update` → `/agy:*` reloading, sidebar plan tier + 5h/7d quota bars, and redacted `/agy-traffic` side-pane wire inspector.
- **Herdr compatibility**: native `herdr:opencode` full-lifecycle tracking (`idle` ↔ `working` ↔ `blocked`), `HERDR_*` child process env isolation, approval form cache re-sync, and durable session resume bindings.
