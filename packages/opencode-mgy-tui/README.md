# opencode-mgy-tui

OpenCode V2 TUI plugin adding a full-screen `/mgy` route, sidebar & home-footer status indicators, and a server-side RPC bridge to Multigravity (`mgy`) / Antigravity CLI sessions.

## Architecture

- **Multigravity iOS parity:** `/mgy` sessions are standard gateway/upstream cascades created and mutated strictly via gateway endpoints using canonical `file://` workspace URIs and opaque upstream `cascadeId`s — never OpenCode `ses_...` shadow sessions.
- **Shared-server safe watchers:** Server plugin (`mgy.tui.server`) manages ref-counted per-`cascadeId` watchers backed by `watch`/`heartbeat`/`unwatch` with a 30s lease TTL (TUI heartbeats every 10s), automatically reaping watchers if a TUI exits abruptly.
- **Multi-pane isolation:** Durable preferences (`context.storage.store`) are keyed by canonical workspace directory / session ID (`lastSessionByDir`, `draftBySession`, `newDraftByDir`, `filterModeByDir`), while active session/search/scroll/override state stays pane-local (`context.storage.memory`). All RPC calls pass the pane's `location`, and RPC events are filtered by `event.location.directory` and active `cascadeId`.
- **Herdr boundary:** v1 does not emit Herdr socket reports so it never conflicts with `herdr:opencode`; `/mgy` auto-reattaches per workspace and copies `mgy-cli --attach <cascadeId>` (`c` / `Ctrl+Y` / `//copy`).

## Exports & Build

- `.` → `./src/index.ts` (server plugin `mgy.tui.server`; root `index.ts` re-exports it for local directory plugin resolution)
- `./tui` → `./tui.js` (Solid-precompiled TUI plugin `mgy.tui`, committed in repo)
- `./rpc` → `./src/rpc.ts` (`MgyRpc` typed `Rpc.PortableDefinition`)

Rebuild `tui.js` after editing `src/tui.tsx` or `src/ui/*`:

```bash
bun run --cwd packages/opencode-mgy-tui tui
```

## Shortcuts & Local Commands

- Open: `/mgy [new|<id>]` or command palette `Multigravity: open agy sessions`
- Global in `/mgy`: `Ctrl+N` new · `Ctrl+M` model picker · `Ctrl+X` stop · `Ctrl+P` proceed plan · `Ctrl+L` toggle list · `Ctrl+R` refresh · `Ctrl+Y` copy CLI attach · `Esc` unfocus / exit
- Nav mode (after `Esc`): `i` compose · `/` search · `j/k` move/scroll · `Enter` open · `f` toggle CWD/All · `d` delete · `c` copy · `q` exit
- Composer `//` local escapes (so single-slash `/plan`, `/compact`, skills pass directly to agy): `//new`, `//history [N]`, `//model`, `//proceed`, `//stop`, `//copy`, `//delete`, `//list`, `//refresh`, `//help`, `//back`.
