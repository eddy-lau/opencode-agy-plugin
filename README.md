# mgy-toolkit

Terminal + OpenCode TUI clients for **Multigravity (`mgy`)** / Antigravity CLI sessions.

## Packages

| Package | Status | Description |
|---|---|---|
| `packages/mgy-cli` | Working | Line-oriented, Herdr-friendly terminal client for agy sessions via the local mgy gateway |
| `packages/opencode-mgy-tui` | Planned | OpenCode V2 TUI plugin: full-screen `/mgy` chat route/panel for the same sessions |
| `packages/gateway-client` | Planned | Shared mgy gateway client used by CLI + plugin |

Implementation prompt for the plugin and shared client: [`docs/prompts/opencode-mgy-tui.md`](docs/prompts/opencode-mgy-tui.md).

## Install `mgy-cli`

The repository can be used directly from `packages/mgy-cli/bin/mgy-cli`:

```bash
ln -sf /Volumes/Orico/Projects/Personal/mgy-toolkit/packages/mgy-cli/bin/mgy-cli ~/.local/bin/mgy-cli
```

Requires Node 20+ and a running Multigravity gateway (`mgy service status`, default `http://127.0.0.1:58900`; override with `MGY_URL` or `--gateway`).

## Usage

```bash
mgy-cli --continue          # latest session for cwd, else latest global
mgy-cli --new               # new session in cwd
mgy-cli --attach <id>       # specific session (unique id prefix or title)
mgy-cli --list              # recent sessions
mgy-cli --auto-approve      # auto-confirm permission/approval cards
```

Interactive commands: `/help`, `/new [prompt]`, `/list`, `/attach <id|#|title>`, `/history [N]`, `/status`, `/stop`, `/model [query]`, `/quit`. Lines ending with `\` continue on the next line. While a turn runs, input is queued (`WHEN_IDLE`); approval cards accept option numbers, `y`, `n`, write-in text, or `s` to skip.

## OpenCode TUI plugin (planned)

The planned plugin adds a full-screen `/mgy` route inside OpenCode's TUI (same renderer/theme/keymap, OpenTUI components), with session list/new/attach, streaming transcript, queued sends, approvals/questions, slash commands, model picker, stop, history/search, and notifications. It uses public OpenCode V2 plugin APIs only — no core patch and no agy-as-raw-provider proxy.

Compatibility contract (reviewed by `agy`):

- **Multigravity iOS:** `/mgy` sessions are normal gateway/upstream cascades (`/gateway/cascade/new`, `SendUserCascadeMessage`, `/gateway/cascade/interaction`, `ForceStopCascadeTree`, `DeleteCascadeTrajectory`) using canonical `file://` workspace URIs and opaque upstream `cascadeId`s, so they appear in and can be managed from the Multigravity iOS app. No shadow OpenCode sessions or plugin-only session storage.
- **Herdr:** v1 does not add a competing Herdr reporter. OpenCode's native Herdr integration only tracks native OpenCode session routes, so Herdr lifecycle (`working`/`blocked`/`idle`) and pane auto-resume for agy sessions stay with `mgy-cli --attach <cascadeId>`; `/mgy` auto-reattaches per workspace and can copy the `mgy-cli` attach command.
