# opencode-agy-plugin

OpenCode V2 plugin that brings **Antigravity CLI (`agy`)** directly into **OpenCode's 100% native built-in session TUI** via Google Antigravity's official **Agent Client Protocol (`agy acp`)** over `stdio`.

Zero third-party gateway daemons, zero undocumented internal RPCs, zero credential/token scraping, and zero client-side auto-approval.

## Features

- **100% official `agy acp` transport (`src/acp/`):** Pure-ESM zero-dependency JSON-RPC 2.0 over `stdio` client (Node 20+ & Bun, no `Bun.*` APIs) launching an owned `agy acp` subprocess (cleaned up on plugin dispose) plus official `agy models`, `agy usage --json`, and `agy conversations clean --yes <id>`. Uses fast ACP `session/resume` (falling back to `session/load`) to avoid redundant history replays, supports `additionalDirectories`, `configOptions` (`thought_level`), `authenticate`/`logout`, and strictly opt-in `mcpServers` forwarding. Conversations remain saved natively in `~/.gemini/antigravity-cli`.
- **Strict UI-only display & input boundary:** All agent reasoning, tool execution, permission rules, hooks, and context compaction stay inside Antigravity (`agy`). The plugin strips OpenCode's system prompts and tool schemas (`event.system.length = 0`, `event.tools = {}`), drops synthetic `<system-reminder>`-only turns, rejects raw/non-session `doGenerate()` and OpenCode child subagent (`parentID`) calls, and never autonomously approves permissions or sends `/compact`.
- **Native OpenCode session TUI (`agy/*` provider):** Registers an in-process AI SDK v3 UI-bridge provider (`aisdk:opencode-agy-plugin`, `capabilities: { tools: false, input: ["text", "image", "audio", "pdf"] }`) exposing `agy/default` plus all live canonical models from `agy models` / ACP. Forwards pasted/attached images, audio, PDFs, embedded text/binary resources, and resource links as official ACP `ContentBlock`s (enforcing ACP's 20 MiB / 30 MiB limits). Streams thinking (`reasoning-delta`), ACP `tool_call`/`tool_call_update` with inline unified edit diffs and command/tool outputs mapped onto OpenCode's native built-in tool widgets (`read`, `edit`, `shell`, `grep`, `webfetch`, `todowrite`, `subagent`), raw markdown replies, live `usage_update` context occupancy (`used`/`size`/`turnUsage`), live mid-turn steering, native OpenCode `/fork` → ACP `session/fork`, and abort → ACP `session/cancel`.
- **Native session attach, history import & lifecycle (`/agy`):** Attaching an existing Antigravity CLI conversation imports prior turns directly as native OpenCode multi-turn messages (`User`, `Assistant` with reasoning/tools/text, `Idle`, and real context token counts) via `experimental.session.import`, with automatic zero-LLM read-only Markdown recap fallback (`x-agy-replay`). The `/agy` picker includes inline footer actions (`ctrl+f` Fork via `session/fork`, `ctrl+y` Copy `agy --resume` command, `ctrl+d` Delete with confirmation), and deleting an OpenCode session (`session.deleted`) automatically unbinds it from `sessions.json` and calls `session/close` while preserving the Antigravity conversation on disk.
- **Live ACP slash commands, skills, thinking effort & elicitation forms:** Advertises `clientCapabilities.elicitation.form` (strictly omitting `fs`/`terminal`) for typed JSON-Schema question forms, automatically reloads OpenCode's `/agy:*` command menu whenever `agy acp` sends `available_commands_update` (built-in commands + all installed user skills), and exposes ACP `configOptions` (`thought_level`: `low`/`medium`/`high`/`xhigh`) via `/agy-effort` (alias `/agy-thought`) and a clickable `effort:` sidebar row.
- **Official ACP mode controls (1-to-1 `Shift+Tab` + `Ctrl+T` + `/agy-mode`):** `Shift+Tab` owns `Build` ↔ `Plan` (keeping `agy/*` pinned and clearing the execution variant in `Plan`), `Ctrl+T` cycles execution permission levels on `agy/*` models in `Build` mode (`default` → `accept-edits` → `auto`, disabled in `Plan` mode), and `/agy-mode` switches any of the 4 official ACP modes directly while keeping OpenCode's agent and variant 1-to-1 in sync.
- **Strictly interactive approval UI (with `agy` CLI choice parity, rule manager & explicit opt-in `--dangerously-skip-permissions`):** By default `agy acp` runs with interactive approvals routed into OpenCode's native `question` modal (`Yes, run command`, optional `Yes, and always allow ... (Persist to settings.json)` backed by atomic `~/.gemini/antigravity-cli/settings.json` rule persistence + idle subprocess reload, `No, cancel`, and steering `Type your own answer`; `Esc` dismisses/cancels cleanly), backed by a resilient `session.composer.top` warning banner, `/agy-approve`, and `/agy-permissions` to view/remove persisted `allow`/`deny`/`ask` rules. Users can also explicitly opt in to Google's official `agy acp --dangerously-skip-permissions` flag via `/agy dangerously-skip-permissions` (or `dangerouslySkipPermissions: true` in `opencode.json` plugin options) and restore normal interactive permissions anytime via `/agy dangerously-skip-permissions off` or clicking `⚠ skip-perms (click to restore)` in the sidebar (which appears only while skip-permissions is active to avoid accidental clicks). Zero client-side auto-approval is ever performed — see [Ecosystem & Compliance Analysis](docs/ecosystem-and-compliance.md) for why permission bypass must remain owned by `agy`.
- **In-TUI auth, artifact viewer (`/artifact`), sidebar account quota & plan tier, and raw ACP traffic inspector (`/agy-traffic`):** Supports official ACP `/agy-login` (`oauth-personal`, `gemini-api-key`, `agent-platform`) and `/agy-logout` directly inside OpenCode, plus `/artifact` (alias `/agy-artifact`) to browse and read Markdown plans, walkthroughs, and other Antigravity artifacts from `~/.gemini/antigravity-cli/brain/<cascadeId>/` in a native side/fullscreen panel (styled Markdown + raw toggle, `n`/`p` navigation, copy content/path). Displays the active Antigravity plan tier (e.g. `Usage ↻ · Google AI Ultra`) alongside live 5-hour and 7-day account quota bars with reset countdowns (`agy usage --json`) in the sidebar (click to refresh), plus a native `session.panel` pane streaming redacted `agy acp` JSON-RPC wire frames (`acp` layer, with base64 blobs and sensitive env/header values redacted) and AI SDK stream events (`aisdk` layer) with explicit two-sided direction badges (`aisdk → acp`, `aisdk ← acp`, `oc → aisdk`, `oc ← aisdk`) and a compact `· agy:<id>` / `· !skip` pill in `prompt.footer.status`.
- **Herdr compatibility (primary goal):** Because `agy/*` runs inside OpenCode's native built-in session route, OpenCode's own `herdr:opencode` v13 integration tracks `idle` ↔ `working` ↔ `blocked` and the `ses_...` session identity with full lifecycle hook authority, while `HERDR_*` env stripping keeps child `agy` processes from firing `herdr:antigravity_cli` reports on the same pane; approval form re-sync/cancel keeps Herdr's blocker state aligned. See [Herdr Compatibility](docs/ecosystem-and-compliance.md#herdr-compatibility-primary-goal).

## Prerequisites

- **Antigravity CLI (`agy`)** installed and signed in (`agy --version`; sign in via `agy`, `agy acp --login`, or in-TUI `/agy-login`).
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

Because the repository root exports `.`, `./tui`, `./rpc`, and `./acp` with precompiled `tui.js`, it can also be referenced directly as a git plugin spec (e.g. `github:eddy-lau/opencode-agy-plugin`).

## Sidebar & Status Indicators

When an `agy/*` session is active, the OpenCode sidebar displays:
- **Gateway summary (`agy: …`)** — clickable to open `/agy`.
- **`⚠ skip-perms (click to restore)`** — shown only when `--dangerously-skip-permissions` is active; click to restore normal interactive permissions.
- **`session <id> (click to copy)`** — copies `agy --resume <id>` (with `--dangerously-skip-permissions` if active).
- **`mode: <mode> (/agy-mode)`** — clickable to switch official ACP mode (`default`, `accept-edits`, `auto`, `plan`).
- **`effort: <level> (/agy-effort)`** — clickable to set ACP `thought_level` (`low`, `medium`, `high`, `xhigh`).
- **`/agy-traffic · /artifact`** — opens the raw ACP + AI SDK traffic inspector or the session's Antigravity artifact viewer side pane.
- **`Usage ↻ · <plan tier>`** — live 5h/7d account quota bars and reset countdowns (`agy usage --json`; click to refresh; tier appears once `agy acp` opens a session).

## Commands & Shortcuts

- `/models` → pick `agy/default` or any `agy/<model>` directly in OpenCode's native session view.
- `Ctrl+T` (on any `agy/*` model in `Build` mode) → cycle `Build` execution permission levels (`default` → `accept-edits` → `auto` → `default`) without affecting non-`agy` models; disabled while in `Plan` mode.
- `Shift+Tab` (`Build` ↔ `Plan`) → stays on your active `agy/*` model; entering `Plan` clears the execution variant (`Plan · Antigravity`), and returning to `Build` restores your saved execution mode (`default`, `accept-edits`, or `auto`).
- `/agy-mode [default|accept-edits|auto|plan]` → open a mode picker or switch official `agy acp` mode directly, keeping OpenCode's `Build`/`Plan` agent and execution variant 1-to-1 in sync.
- `/agy-effort [low|medium|high|xhigh]` *(alias `/agy-thought`)* → open the thinking-level picker or set ACP `thought_level` directly (works before Turn 1 or live mid-session; also clickable in the sidebar `effort:` row).
- `/agy [new|<id-prefix>|dangerously-skip-permissions [off]]` → opens OpenCode's native `dialog.select` session picker over saved Antigravity CLI conversations and opens/attaches directly inside OpenCode's built-in session view (importing prior turns natively via `experimental.session.import`, with automatic zero-LLM Markdown recap fallback).
  - Inline picker actions: `ctrl+f` **Fork** (ACP `session/fork` + open forked session), `ctrl+y` **Copy cmd** (copies `agy --resume <id>`), `ctrl+d` **Delete** (confirmation dialog + `agy conversations clean --yes <id>`).
  - `/agy dangerously-skip-permissions` (already in an `agy/*` session) → restarts the single `agy acp` subprocess in place with official `--dangerously-skip-permissions` and keeps you in your current conversation (equivalent to `/exit` → `agy -c --dangerously-skip-permissions`).
  - `/agy dangerously-skip-permissions` (on Home or a non-`agy` session) → enables `--dangerously-skip-permissions` on `agy acp` and opens the `/agy` session picker (select `[+ New agy session]` for a fresh session, or pick an existing conversation).
  - `/agy dangerously-skip-permissions off` (or click `⚠ skip-perms (click to restore)` in the sidebar) → restarts `agy acp` back to normal interactive permissions cleanly in place.
  - Deleting an OpenCode session automatically unbinds it in `sessions.json` and calls `session/close` while preserving the Antigravity CLI conversation on disk.
- Native `/fork` → clones the bound Antigravity conversation via official ACP `session/fork` (preserving full conversation history and active mode).
- **Mid-turn steering** → sending a follow-up prompt while `agy` is actively working forwards it live into the running turn via concurrent ACP `session/prompt` (when not blocked on a permission prompt).
- `/agy-approve` → open a modal to explicitly answer a pending `agy` permission prompt or question.
- `/agy-permissions` → list and remove saved `allow`/`deny`/`ask` permission rules in `~/.gemini/antigravity-cli/settings.json` (with automatic idle `agy acp` reload on removal).
- `/agy-login` / `/agy-logout` → sign in via official ACP `authenticate` (`oauth-personal`, `gemini-api-key`, `agent-platform`) or sign out via official ACP `logout` with confirmation.
- `/artifact [name|list|builtin|full|close]` *(alias `/agy-artifact`)* → browse and read Markdown plans, walkthroughs, images, PDFs, and other artifacts saved for the active `agy` conversation (`~/.gemini/antigravity-cli/brain/<cascadeId>/`). Automatically opens artifacts in **[opencode-file-viewer](https://github.com/eddy-lau/opencode-file-viewer)** (`fileviewer.view`) when installed (zero hard dependency; unlocks native OpenTUI Markdown + Tree-sitter + inline PNG/PDF/Office rendering), with seamless fallback to the built-in `ArtifactPane` (`ctrl+a` / `/artifact builtin` / `v` handoff, `j`/`k` scroll, `n`/`p` next/prev, `w` md/raw toggle, `y` copy content, `c` copy path, `r` reload, `f` fullscreen, `Esc` close).
- `/agy-traffic [all|session|acp|aisdk|noise|full|clear|close]` → open the native side-pane raw ACP + AI SDK traffic inspector.
- `/agy:plan`, `/agy:boost`, `/agy:btw`, `/agy:goal`, `/agy:grill-me`, `/agy:compact`, `/agy:schedule`, `/agy:browser`, `/agy:teamwork`, `/agy:learn`, `/agy:usage`, `/agy:proceed`, plus all live ACP `availableCommands` and installed skills (reloaded automatically on first session open) → explicitly forward `agy` slash commands from native OpenCode sessions.
- Native `/compact` → read-only sync of `agy`'s live `contextMeter` token display (compaction itself is managed natively by `agy` or explicitly via `/agy:compact`).

## Optional Plugin Configuration (`opencode.json`)

All options default conservatively for strict compliance and minimal overhead:

| Option | Type | Default | Description |
|---|---|---|---|
| `agyBin` | `string` | auto-detected | Explicit path to the `agy` binary. |
| `sandbox` | `boolean` | `false` | Pass `--sandbox` to `agy acp`. |
| `dangerouslySkipPermissions` | `boolean` | `false` | Opt-in `--dangerously-skip-permissions` at startup. |
| `addDirs` | `string[]` | `[]` | Extra workspace directories passed via `--add-dir` and ACP `additionalDirectories`. |
| `agent` | `string` | unset | Pass `--agent <name>` to `agy acp`. |
| `logFile` | `string` | unset | Pass `--log-file <path>` to `agy acp`. |
| `disableTelemetry` | `boolean` | `false` | Pass `--disable-telemetry` to `agy acp`. |
| `forwardMcpServers` | `boolean` | `false` | Strictly opt-in: forward enabled OpenCode local (`stdio`) & remote (`http`) MCP servers to `agy acp` via official ACP `mcpServers`. |
| `processPerSession` | `boolean` | `false` | Spawn a dedicated `agy acp` subprocess per session instead of sharing one per workspace. |

## Runtime State

- Durable OpenCode `ses_... <-> sessionId` bindings live outside the repo at `~/.config/opencode-agy-plugin/sessions.json`.
- Antigravity CLI conversations remain in `~/.gemini/antigravity-cli/`.

## Development & Tests

Rebuild `tui.js` after editing `src/tui.tsx` or `src/ui/*`:

```bash
bun test              # run all unit tests (ACP client, provider, server, traffic, permissions, mouse, usage)
bun run typecheck     # TypeScript strict check
bun run tui           # Solid-compiled tui.js build
```
