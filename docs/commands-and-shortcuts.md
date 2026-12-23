[← Back to Documentation](README.md) · [README](../README.md)

# Commands, Shortcuts & UI Reference

All commands and shortcuts operate strictly inside OpenCode's native V2 session TUI while keeping agent reasoning, tools, permissions, and history inside Antigravity (`agy`).

---

## Keyboard Shortcuts

| Shortcut | Context | Action |
|---|---|---|
| `Shift+Tab` | Any `agy/*` session | Switch `Build` ↔ `Plan` while keeping your active `agy/*` model pinned. Entering `Plan` clears the execution variant (`Plan · Antigravity`); returning to `Build` restores your previously selected execution mode (`default`, `accept-edits`, or `auto`). |
| `Ctrl+T` | `agy/*` session in `Build` mode | Cycle `Build` execution permission levels (`default` → `accept-edits` → `auto` → `default`) without affecting non-`agy` models. Intentionally disabled while in `Plan` mode. |
| `ctrl+f` | Inside `/agy` session picker | **Fork** the highlighted Antigravity conversation via official ACP `session/fork` and open the forked session. |
| `ctrl+y` | Inside `/agy` session picker | **Copy** the `agy --resume <id>` CLI command to clipboard (includes `--dangerously-skip-permissions` when active). |
| `ctrl+d` | Inside `/agy` session picker | **Delete** the highlighted Antigravity conversation (shows confirmation dialog before calling `agy conversations clean --yes <id>`). |
| `ctrl+a` | Inside `/artifact` picker | Open the selected artifact in the **built-in `ArtifactPane`** even when `opencode-file-viewer` is installed. |
| `Esc` | Interactive approval / `Questions` modal | Dismisses the modal and sends official ACP `outcome: "cancelled"` so `agy acp` unblocks cleanly. |

---

## 1-to-1 Mode Mapping Matrix

`opencode-agy-plugin` maintains a strict 1-to-1 bijection between OpenCode's composer state (`Build`/`Plan` agent + `agy/*` variant) and all 4 official `agy acp` modes:

| OpenCode Agent | OpenCode Variant (`Ctrl+T`) | Official `agy acp` Mode | Behavior |
|---|---|---|---|
| `Build` | *(cleared)* | `default` | Standard interactive approvals for edits and shell commands. |
| `Build` | `accept-edits` | `accept-edits` | Auto-accepts file edits inside `agy`; shell commands still prompt. |
| `Build` | `auto` | `auto` | Antigravity's built-in autonomous approval policy. |
| `Plan` | *(cleared; `Ctrl+T` disabled)* | `plan` | Planning mode (`Plan · Antigravity`). |

Switching modes via `Shift+Tab`, `Ctrl+T`, `/agy-mode`, `/agy:proceed`, or clicking `mode:` in the sidebar always keeps OpenCode's composer and `agy acp` 1-to-1 in sync.

---

## Plugin Slash Commands

### Session Management (`/agy`)

| Command | Description |
|---|---|
| `/agy` | Open OpenCode's native `dialog.select` picker over saved Antigravity CLI conversations (`~/.gemini/antigravity-cli`), attach/open directly inside OpenCode's built-in session view, and import prior turns natively via `experimental.session.import` (with automatic zero-LLM Markdown recap fallback). |
| `/agy new` | Start a fresh Antigravity session in the current workspace. |
| `/agy <id-prefix>` | Attach directly to a saved conversation matching `<id-prefix>`. |
| `/agy dangerously-skip-permissions` | Restart the single `agy acp` subprocess with Google's official `--dangerously-skip-permissions` flag (stays in place if already in an `agy/*` session; opens the `/agy` picker if called from Home or a non-`agy` session). Refuses cleanly (`409 busy`) if a turn is actively running. |
| `/agy dangerously-skip-permissions off` | Restart `agy acp` cleanly back to normal interactive permissions in place (also triggered by clicking `⚠ skip-perms (click to restore)` in the sidebar). |

### Modes & Thinking Effort (`/agy-mode`, `/agy-effort`)

| Command | Description |
|---|---|
| `/agy-mode [default\|accept-edits\|auto\|plan]` | Open a mode picker or switch official `agy acp` mode directly, keeping OpenCode's `Build`/`Plan` agent and variant 1-to-1 in sync. |
| `/agy-effort [low\|medium\|high\|xhigh]` | *(Alias: `/agy-thought`)* Open the thinking-level picker or set ACP `configOptions` `thought_level` directly. Works both before Turn 1 and live mid-session; also clickable from the sidebar `effort:` row. |

### Artifact Viewer (`/artifact`)

| Command | Description |
|---|---|
| `/artifact` | *(Alias: `/agy-artifact`)* Open the artifact picker for the active `agy` conversation (`~/.gemini/antigravity-cli/brain/<cascadeId>/`). Automatically delegates to [`opencode-file-viewer`](https://github.com/eddy-lau/opencode-file-viewer) (`fileviewer.view`) when installed, or opens the built-in `ArtifactPane` otherwise. |
| `/artifact <name>` | Open a specific artifact directly by filename or stem (e.g. `/artifact implementation_plan` or `/artifact walkthrough.md`). |
| `/artifact list` | Always open the picker list even if only one artifact exists. |
| `/artifact builtin` | Force open in the built-in `ArtifactPane` side panel. |
| `/artifact full` | Open/toggle `ArtifactPane` in fullscreen mode. |
| `/artifact close` | Close the active `ArtifactPane`. |

#### Built-in `ArtifactPane` Keybindings

| Key | Action |
|---|---|
| `j` / `k` or `↓` / `↑` | Scroll line down / up |
| `d` / `u`, `PgDn` / `PgUp`, `g` / `G` | Fast scroll / page scroll / top & bottom |
| `n` / `p` | Next / previous artifact in the conversation |
| `w` | Toggle styled Markdown vs raw source |
| `y` / `c` | Copy artifact content / copy absolute file path |
| `v` | Hand off current artifact to `opencode-file-viewer` (when installed) |
| `r` | Reload artifact list & content from disk |
| `f` | Toggle fullscreen |
| `Esc` | Close pane |

### Approvals, Rules & Authentication

| Command | Description |
|---|---|
| `/agy-approve` | Open a modal to explicitly answer a pending `agy` permission prompt (`Yes`, optional `Persist to settings.json`, `⚠ Dangerously skip permissions` to approve once and restart `agy acp` with `--dangerously-skip-permissions` when idle, `No, cancel`, or write-in steering) or elicitation question (also accessible from the `session.composer.top` warning banner if the native question dock was dismissed). |
| `/agy-permissions` | List and remove persisted `allow` / `deny` / `ask` permission rules in `~/.gemini/antigravity-cli/settings.json` (with automatic idle `agy acp` reload after removal). |
| `/agy-login` | Sign in via official ACP `authenticate` (`oauth-personal`, `gemini-api-key`, `agent-platform`) directly inside OpenCode. |
| `/agy-logout` | Sign out via official ACP `logout` (with confirmation). |

### Traffic Inspector (`/agy-traffic`)

| Command | Description |
|---|---|
| `/agy-traffic [preset]` | Open the native `session.panel` raw ACP + AI SDK traffic inspector. |
| Presets | `all`, `session`, `acp` (JSON-RPC wire frames), `aisdk` (AI SDK stream events), `noise`, `full` (fullscreen), `clear`, `close`. |

Direction badges in `/agy-traffic` show exact boundaries: `aisdk → acp`, `aisdk ← acp`, `oc → aisdk`, `oc ← aisdk`. Base64 payloads and sensitive MCP env/header values are redacted automatically.

---

## Forwarded Antigravity Commands & Live Skills (`/agy:*`)

The plugin registers built-in Antigravity slash commands and **automatically reloads** OpenCode's command menu whenever `agy acp` emits `available_commands_update` (registering all built-in commands plus all installed user skills under `/agy:<name>`):

- `/agy:plan`, `/agy:boost`, `/agy:btw`, `/agy:goal`, `/agy:grill-me`, `/agy:compact`, `/agy:schedule`, `/agy:browser`, `/agy:teamwork`, `/agy:learn`, `/agy:usage`, `/agy:proceed`
- Plus every custom skill and command advertised live by your `agy` installation.

---

## Native OpenCode Integration

| OpenCode Action | Behavior with `agy/*` |
|---|---|
| `/models` | Lists `agy/default` plus every canonical model reported by `agy models` / ACP. |
| `/fork` | Clones the bound Antigravity conversation via official ACP `session/fork` (preserving full history and active mode). |
| **Mid-turn steering** | Sending a follow-up prompt while `agy` is actively working forwards it live into the running turn via concurrent ACP `session/prompt` (when not blocked on a permission prompt). |
| **Multimodal attachments** | Pasted/attached images, audio, PDFs, embedded text/binary resources, and resource links are forwarded as official ACP `ContentBlock`s (enforcing ACP's 20 MiB single-block / 30 MiB total limits). |
| `/compact` | Performs a **read-only sync** of `agy`'s live `contextMeter` token display (compaction itself stays inside `agy` or is triggered explicitly via `/agy:compact`). |
| **Deleting an OpenCode session** | Automatically unbinds the session from `sessions.json` and calls ACP `session/close`, while preserving the Antigravity CLI conversation safely on disk. |

---

## Sidebar & Footer Indicators

When an `agy/*` session is active, the OpenCode sidebar displays:

| Sidebar Row | Action / Meaning |
|---|---|
| **`agy: …`** | Gateway connection summary — click to open `/agy`. |
| **`⚠ skip-perms (click to restore)`** | Shown **only** while `--dangerously-skip-permissions` is active; click to restore normal interactive permissions. |
| **`session <id> (click to copy)`** | Copies `agy --resume <id>` (including `--dangerously-skip-permissions` if active). |
| **`mode: <mode> (/agy-mode)`** | Click to open the ACP mode picker (`default`, `accept-edits`, `auto`, `plan`). |
| **`effort: <level> (/agy-effort)`** | Click to set ACP `thought_level` (`low`, `medium`, `high`, `xhigh`). |
| **`/agy-traffic · /artifact`** | Click either label to open the raw traffic inspector or the artifact viewer. |
| **`Usage ↻ · <plan tier>`** | Live 5-hour and 7-day account quota bars with reset countdowns (`agy usage --json`; click to refresh; plan tier appears once `agy acp` opens a session). |

In the prompt footer (`prompt.footer.status`), a compact read-only pill (`· agy:<id>` or `· !skip:<id>` when idle; compressed to `· agy` / `· !skip` while running) preserves room for OpenCode's working spinner even on narrow split panes.
