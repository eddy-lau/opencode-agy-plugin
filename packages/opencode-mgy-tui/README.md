# opencode-mgy-tui

OpenCode V2 plugin that brings **Multigravity (`mgy`) / Antigravity CLI (`agy`)** directly into **OpenCode's 100% native built-in session TUI**, while preserving live Multigravity iOS & `mgy-cli` parity and keeping the custom full-screen multi-session board available under `/mgy-board`.

## Features & Architecture

- **Native OpenCode session TUI (`mgy/*` provider):** Registers an in-process AI SDK v3 agent-delegation provider (`aisdk:opencode-mgy-tui`, `capabilities: { tools: false }`) exposing `mgy/default` (honors iOS/desktop active model without hijacking) plus all live models from `/gateway/models`. Streams `agy` thinking (`reasoning-delta`), `toolDetails` mapped onto OpenCode's native built-in tool widgets (`read`, `edit`, `shell`, `grep`, `webfetch`, `todowrite`, `subagent`), raw markdown replies, token usage from `contextMeter`, and abort → `ForceStopCascadeTree`.
- **Multigravity iOS parity & durable bindings:** Every native `mgy/*` OpenCode session is backed 1:1 by a real upstream gateway cascade using canonical `file://` workspace URIs. Bindings and auto-approve preferences persist atomically outside the repo at `~/.config/mgy-cli/opencode-sessions.json`.
- **Native OpenCode `question` UI + Auto-Approve controls:** Routes `mgy` approvals, multi-question/write-in prompts, and plan `canProceed` into OpenCode's native `question` modal (auto-cancelling cleanly if resolved on iOS first). Auto-approve permissions (`AUTO_APPROVE_TYPES`: `permission`, `file_permission`, `run_command`, `approval`, `browser_download`, `mcp` — keeping `ask_question`, `elicitation`, and `canProceed` interactive) can be controlled four ways:
  1. Clickable `· mgy:ask` / `· mgy:auto` pill in OpenCode's `prompt.footer.status` (shown only on `mgy/*` models).
  2. One-click `"Allow & auto-approve permissions (this session)"` option inside native permission `question` cards.
  3. `/mgy-auto [on|off|global|menu]` (TUI) / `/mgy:auto` (server) / `Ctrl+P` command palette.
  4. Clickable `auto-approve` toggle in `sidebar.content`, plus automatic compatibility with OpenCode's `--auto` / wildcard `session.permissions` (`effect: "allow"`).
- **Native Herdr tracking:** Because `mgy/*` runs inside OpenCode's native built-in session route, OpenCode's own `herdr:opencode` plugin tracks `idle` → `working` → `done` automatically without competing socket reports.
- **Preserved custom `/mgy-board` route:** Full-screen split multi-session dashboard (`MgyApp`) with ref-counted 30s-lease `WatcherManager` and multi-pane location/storage isolation.

## Exports & Build

- `.` → `./src/index.ts` (server plugin `mgy.tui.server`; root `index.ts` re-exports it for local directory plugin resolution)
- `./tui` → `./tui.js` (Solid-precompiled TUI plugin `mgy.tui`, committed in repo)
- `./rpc` → `./src/rpc.ts` (`MgyRpc` typed `Rpc.PortableDefinition`)

Rebuild `tui.js` after editing `src/tui.tsx` or `src/ui/*`:

```bash
bun run --cwd packages/opencode-mgy-tui tui
```

## Commands & Shortcuts

### Native OpenCode Mode (Default)
- `/models` → pick `mgy/default` or any `mgy/<model>` directly in OpenCode's native session view.
- `/mgy [new|<id-prefix>]` → opens OpenCode's native `dialog.select` session picker over live `mgy`/iOS cascades and opens/attaches directly inside OpenCode's built-in session view.
- `/mgy-auto [on|off|global|menu]` (or `/mgy:auto`) → toggle permission auto-approve for the current session or global default.
- `/mgy:plan`, `/mgy:boost`, `/mgy:btw`, `/mgy:goal`, `/mgy:grill-me`, `/mgy:proceed`, plus live `/gateway/slash-commands` → forward `agy` slash commands from native OpenCode sessions.
- Native `/compact` → forwarded to `agy`'s `/compact` on the bound cascade.

### Optional Custom Board (`/mgy-board`)
- Open: `/mgy-board [new|<id>]` or select `Open full /mgy-board dashboard` inside `/mgy`.
- Global in `/mgy-board`: `Ctrl+N` new · `Ctrl+M` model picker · `Ctrl+X` stop · `Ctrl+P` proceed plan · `Ctrl+L` toggle list · `Ctrl+R` refresh · `Ctrl+Y` copy CLI attach · `Esc` unfocus / exit.
- Nav mode (after `Esc`): `i` compose · `/` search · `j/k` move/scroll · `Enter` open · `f` toggle CWD/All · `d` delete · `c` copy · `q` exit.
- Composer `//` local escapes: `//new`, `//history [N]`, `//model`, `//proceed`, `//stop`, `//copy`, `//delete`, `//list`, `//refresh`, `//help`, `//back`.
