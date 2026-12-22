# opencode-agy-plugin

OpenCode V2 plugin that brings **Antigravity CLI (`agy`)** directly into **OpenCode's 100% native built-in session TUI** via Google Antigravity's official **Agent Client Protocol (`agy acp`)** over `stdio`.

Zero third-party gateway daemons, zero undocumented internal RPCs, zero credential/token scraping, and zero client-side auto-approval.

## Features

- **100% official `agy acp` transport (`src/acp/`):** Pure-ESM zero-dependency JSON-RPC 2.0 over `stdio` client (Node 20+ & Bun, no `Bun.*` APIs) launching an owned `agy acp` subprocess (cleaned up on plugin dispose) plus official `agy models` and `agy conversations clean --yes <id>`. Conversations remain saved natively in `~/.gemini/antigravity-cli`.
- **Strict UI-only display & input boundary:** All agent reasoning, tool execution, permission rules, hooks, and context compaction stay inside Antigravity (`agy`). The plugin strips OpenCode's system prompts and tool schemas (`event.system.length = 0`, `event.tools = {}`), drops synthetic `<system-reminder>`-only turns, rejects raw/non-session `doGenerate()` and OpenCode child subagent (`parentID`) calls, and never autonomously approves permissions or sends `/compact`.
- **Native OpenCode session TUI (`agy/*` provider):** Registers an in-process AI SDK v3 UI-bridge provider (`aisdk:opencode-agy-plugin`, `capabilities: { tools: false }`) exposing `agy/default` plus all live canonical models from `agy models` / ACP. Streams thinking (`reasoning-delta`), ACP `tool_call`/`tool_call_update` mapped onto OpenCode's native built-in tool widgets (`read`, `edit`, `shell`, `grep`, `webfetch`, `todowrite`, `subagent`), raw markdown replies, live `usage_update` context occupancy (`used`/`size`/`turnUsage`), and abort → ACP `session/cancel`.
- **Official ACP mode controls (1-to-1 `Shift+Tab` + `Ctrl+T` + `/agy-mode`):** `Shift+Tab` owns `Build` ↔ `Plan` (keeping `agy/*` pinned and clearing the execution variant in `Plan`), `Ctrl+T` cycles execution permission levels on `agy/*` models in `Build` mode (`default` → `accept-edits` → `auto`, disabled in `Plan` mode), and `/agy-mode` switches any of the 4 official ACP modes directly while keeping OpenCode's agent and variant 1-to-1 in sync.
- **Strictly interactive approval UI (with `agy` CLI choice parity + explicit opt-in `--dangerously-skip-permissions`):** By default `agy acp` runs with interactive approvals routed into OpenCode's native `question` modal (matching `agy` CLI choices — `Yes, run command`, `Yes, and always allow ... (Persist to settings.json)` backed by atomic `~/.gemini/antigravity-cli/settings.json` rule persistence + idle subprocess reload, `No, cancel` — alongside OpenCode's `Skip` and steering `Type your own answer`), backed by a resilient `session.composer.top` warning banner and `/agy-approve`. Users can also explicitly opt in to Google's official `agy acp --dangerously-skip-permissions` flag via `/agy dangerously-skip-permissions` (or `dangerouslySkipPermissions: true` in `opencode.json` plugin options) and restore normal interactive permissions anytime via `/agy dangerously-skip-permissions off` or clicking `⚠ skip-perms (click to restore)` in the sidebar. Zero client-side auto-approval is ever performed.
- **Raw ACP traffic inspector (`/agy-traffic`):** Native `session.panel` pane streaming redacted `agy acp` JSON-RPC wire frames (`acp` layer) and AI SDK stream events (`aisdk` layer), plus a read-only `· agy:<id>` pill in `prompt.footer.status`.
- **Herdr compatibility (primary goal):** Because `agy/*` runs inside OpenCode's native built-in session route, OpenCode's own `herdr:opencode` v13 integration tracks `idle` ↔ `working` ↔ `blocked` and the `ses_...` session identity with full lifecycle hook authority, while `HERDR_*` env stripping keeps child `agy` processes from firing `herdr:antigravity_cli` reports on the same pane; approval form re-sync/cancel keeps Herdr's blocker state aligned. See [Herdr Compatibility](docs/ecosystem-and-compliance.md#herdr-compatibility-primary-goal).

## Prerequisites

- **Antigravity CLI (`agy`)** installed and signed in once (`agy --version`; sign in via `agy` or `agy acp --login`).
- **Bun** (for OpenCode V2 plugins, tests, and rebuilding `tui.js`).

## Install & Setup

### Local plugin symlink

```bash
bun install
ln -sfn /Volumes/Orico/Projects/Personal/opencode-agy-plugin ~/.config/opencode/plugins/opencode-agy-plugin
```

*(Avoid listing the same local plugin in `opencode.json` as well.)*

Then restart OpenCode (`opencode service restart`) or run `/reload`.

### Git / remote install (`opencode.json`)

Because the repository root exports `.`, `./tui`, and `./rpc` with precompiled `tui.js`, it can also be referenced directly as a git plugin spec (e.g. `github:eddy-lau/opencode-agy-plugin`).

## Commands & Shortcuts

- `/models` → pick `agy/default` or any `agy/<model>` directly in OpenCode's native session view.
- `Ctrl+T` (on any `agy/*` model in `Build` mode) → cycle `Build` execution permission levels (`default` → `accept-edits` → `auto` → `default`) without affecting non-`agy` models; disabled while in `Plan` mode.
- `Shift+Tab` (`Build` ↔ `Plan`) → stays on your active `agy/*` model; entering `Plan` clears the execution variant (`Plan · Antigravity`), and returning to `Build` restores your saved execution mode (`default`, `accept-edits`, or `auto`).
- `/agy-mode [default|accept-edits|auto|plan]` → open a mode picker or switch official `agy acp` mode directly, keeping OpenCode's `Build`/`Plan` agent and execution variant 1-to-1 in sync.
- `/agy [new|<id-prefix>|dangerously-skip-permissions [off]]` → opens OpenCode's native `dialog.select` session picker over saved Antigravity CLI conversations and opens/attaches directly inside OpenCode's built-in session view.
  - `/agy dangerously-skip-permissions` (already in an `agy/*` session) → restarts the single `agy acp` subprocess in place with official `--dangerously-skip-permissions` and keeps you in your current conversation (equivalent to `/exit` → `agy -c --dangerously-skip-permissions`).
  - `/agy dangerously-skip-permissions` (on Home or a non-`agy` session) → enables `--dangerously-skip-permissions` on `agy acp` and opens the `/agy` session picker (select `[+ New agy session]` for a fresh session, or pick an existing conversation).
  - `/agy dangerously-skip-permissions off` (or click `⚠ skip-perms (click to restore)` in the sidebar) → restarts `agy acp` back to normal interactive permissions cleanly in place.
  - Optional static startup config in `opencode.json` plugin options: `{ "dangerouslySkipPermissions": true }` (defaults to `false`).
- `/agy-approve` → open a modal to explicitly answer a pending `agy` permission prompt or question.
- `/agy-traffic [all|session|acp|aisdk|noise|full|clear|close]` → open the native side-pane raw ACP + AI SDK traffic inspector.
- `/agy:plan`, `/agy:boost`, `/agy:btw`, `/agy:goal`, `/agy:grill-me`, `/agy:compact`, `/agy:proceed`, plus live ACP `availableCommands` → explicitly forward `agy` slash commands from native OpenCode sessions.
- Native `/compact` → read-only sync of `agy`'s live `contextMeter` token display (compaction itself is managed natively by `agy` or explicitly via `/agy:compact`).

## Runtime State

- Durable OpenCode `ses_... <-> sessionId` bindings live outside the repo at `~/.config/opencode-agy-plugin/sessions.json`.
- Antigravity CLI conversations remain in `~/.gemini/antigravity-cli/`.

## Development & Tests

Rebuild `tui.js` after editing `src/tui.tsx` or `src/ui/*`:

```bash
bun test              # run all unit tests (ACP client, provider, server, traffic)
bun run typecheck     # TypeScript strict check
bun run tui           # Solid-compiled tui.js build
```
