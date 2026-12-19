# mgy-toolkit

Terminal + OpenCode V2 TUI clients for **Multigravity (`mgy`)** / Antigravity CLI sessions.

## Packages

| Package | Status | Description |
|---|---|---|
| [`packages/gateway-client`](packages/gateway-client/README.md) | Working | Pure-ESM zero-dependency mgy gateway client for Node 20+ and Bun (REST/ConnectRPC, hardened WS + epoch-aware watcher, normalizers) |
| [`packages/mgy-cli`](packages/mgy-cli/README.md) | Working | Line-oriented, Herdr-friendly Node ESM terminal client for agy sessions via the local mgy gateway |
| [`packages/opencode-mgy-tui`](packages/opencode-mgy-tui/README.md) | Working | OpenCode V2 plugin: in-process `mgy/*` AI SDK v3 provider driving OpenCode's native built-in session TUI, `/mgy` native session picker, native `question` approvals + auto-approve controls (`mgy:ask`/`mgy:auto`), `/mgy:*` slash commands, and optional `/mgy-board` multi-session dashboard |

Architecture & implementation specification: [`docs/prompts/opencode-mgy-tui.md`](docs/prompts/opencode-mgy-tui.md).

## Install & Setup

```bash
bun install
```

### `mgy-cli`

```bash
ln -sf /Volumes/Orico/Projects/Personal/mgy-toolkit/packages/mgy-cli/bin/mgy-cli ~/.local/bin/mgy-cli
```

Requires Node 20+ and a running Multigravity gateway (`mgy status`, default `http://127.0.0.1:58900`; override with `MGY_URL` or `--gateway`).

```bash
mgy-cli --continue          # latest session for cwd (exact > child > ancestor), else global
mgy-cli --new               # new session in cwd
mgy-cli --attach <id>       # specific session (full id, unique prefix, or title)
mgy-cli --list              # recent sessions (RUNNING/ACTION/ERROR/IDLE)
mgy-cli --auto-approve      # auto-confirm permission/approval cards
```

Interactive commands: `/help`, `/new [prompt]`, `/list`, `/attach <id|#|title>`, `/history [N]`, `/status`, `/proceed`, `/stop`, `/model [query|clear]`, `/quit`. Lines ending with `\` continue on the next line. While a turn runs, typed text is queued (`WHEN_IDLE`); approval cards accept option numbers, `y`, `n`, write-in text, or `s` to skip.

### `opencode-mgy-tui` (OpenCode V2 plugin)

Link the package into OpenCode's local plugins directory (avoid duplicate entries in `opencode.json`):

```bash
ln -sfn /Volumes/Orico/Projects/Personal/mgy-toolkit/packages/opencode-mgy-tui ~/.config/opencode/plugins/mgy-tui
```

Then run `/reload` inside OpenCode and either:
- Select `mgy/default` (or any `mgy/<model>`) in OpenCode's native `/models` picker and prompt `agy` directly inside OpenCode's built-in session TUI; or
- Run `/mgy` (or `Multigravity: open agy session (native)`) to pick/attach any live Multigravity / iOS cascade or start a new `mgy/default` session in OpenCode's native UI; or
- Run `/mgy-auto` (or click `mgy:ask` / `mgy:auto` in OpenCode's prompt footer) to toggle auto-approve for permission/command prompts; or
- Run `/mgy-board` to open the optional custom full-screen multi-session board.

Rebuild `tui.js` after editing `packages/opencode-mgy-tui/src/**/*.tsx`:

```bash
bun run --cwd packages/opencode-mgy-tui tui
```

## Compatibility Contract

- **Multigravity iOS:** Every `mgy/*` OpenCode session is backed 1:1 by a real upstream `agy` cascade created and mutated via the local `mgy` gateway (`/gateway/cascade/new`, `SendUserCascadeMessage`, `/gateway/cascade/interaction`, `ForceStopCascadeTree`, `DeleteCascadeTrajectory`) using canonical `file://` workspace URIs, with durable `ses_... <-> cascadeId` bindings stored outside the repo at `~/.config/mgy-cli/opencode-sessions.json`. Sessions created or continued in OpenCode stay live in Multigravity iOS and `mgy-cli`, and answering an approval on iOS automatically cancels the matching OpenCode `question` modal.
- **Herdr:** Because `mgy/*` runs inside OpenCode's native built-in session view (`route.type === "session"`), OpenCode's native `herdr:opencode` reporter automatically tracks `idle` → `working` → `done` with zero competing socket reports. Standalone `mgy-cli` continues to manage its own Herdr lifecycle, and both the native sidebar and `/mgy-board` provide one-click copy for `mgy-cli --attach <cascadeId>`.

## Development & Tests

```bash
bun test                                      # unit tests across all packages
node --check packages/mgy-cli/bin/mgy-cli     # Node syntax verification
bun run --cwd packages/opencode-mgy-tui typecheck
bun run --cwd packages/opencode-mgy-tui tui   # Solid-compiled tui.js build
```
