# mgy-toolkit

Terminal + OpenCode V2 TUI clients for **Multigravity (`mgy`)** / Antigravity CLI sessions.

## Packages

| Package | Status | Description |
|---|---|---|
| [`packages/gateway-client`](packages/gateway-client/README.md) | Working | Pure-ESM zero-dependency mgy gateway client for Node 20+ and Bun (REST/ConnectRPC, hardened WS + epoch-aware watcher, normalizers) |
| [`packages/mgy-cli`](packages/mgy-cli/README.md) | Working | Line-oriented, Herdr-friendly Node ESM terminal client for agy sessions via the local mgy gateway |
| [`packages/opencode-mgy-tui`](packages/opencode-mgy-tui/README.md) | Working | OpenCode V2 TUI plugin: full-screen `/mgy` chat route, sidebar/footer slots, live streaming, approvals/questions, plan proceed, slash commands, model picker |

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

Then run `/reload` inside OpenCode and open `/mgy` (or `Multigravity: open agy sessions` from the command palette).

Rebuild `tui.js` after editing `packages/opencode-mgy-tui/src/**/*.tsx`:

```bash
bun run --cwd packages/opencode-mgy-tui tui
```

## Compatibility Contract

- **Multigravity iOS:** `/mgy` sessions are normal gateway/upstream cascades (`/gateway/cascade/new`, `SendUserCascadeMessage`, `/gateway/cascade/interaction`, `ForceStopCascadeTree`, `DeleteCascadeTrajectory`) using canonical `file://` workspace URIs and opaque upstream `cascadeId`s, so they appear in and can be managed live from the Multigravity iOS app. No shadow OpenCode `ses_...` sessions or plugin-only storage of record.
- **Herdr:** v1 does not add a competing Herdr reporter in the OpenCode plugin. OpenCode's native Herdr integration only tracks native OpenCode session routes, so Herdr lifecycle (`idle`/`working`/`blocked`) and pane auto-resume (`resume_argv`) for agy sessions stay with `mgy-cli`; `/mgy` auto-reattaches per workspace (`lastSessionByDir`) and offers a one-key copy action (`c` / `Ctrl+Y` / `//copy`) for `mgy-cli --attach <cascadeId>`.

## Development & Tests

```bash
bun test                                      # unit tests across all packages
node --check packages/mgy-cli/bin/mgy-cli     # Node syntax verification
bun run --cwd packages/opencode-mgy-tui typecheck
bun run --cwd packages/opencode-mgy-tui tui   # Solid-compiled tui.js build
```
