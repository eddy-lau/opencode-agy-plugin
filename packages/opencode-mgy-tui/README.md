# opencode-mgy-tui (planned)

OpenCode V2 TUI plugin package. Implementation has not started yet.

Architecture: `/mgy` sessions are normal `mgy` gateway/upstream cascade sessions shared live with the Multigravity iOS app and `mgy-cli` (no shadow OpenCode sessions). Herdr lifecycle/resume for agy sessions stays with `mgy-cli`; the plugin does not add a competing Herdr reporter.

See [`docs/prompts/opencode-mgy-tui.md`](../../docs/prompts/opencode-mgy-tui.md) for the reviewed implementation prompt.

Planned exports:

- `.` — server plugin (`@opencode/plugin`): RPC methods/events + mgy gateway bridge
- `./tui` — TUI plugin (`@opencode/plugin/tui`): `/mgy` full-screen route, sidebar/footer slots, chat/session/approval UI
- `./rpc` — typed `Rpc.define` contract
