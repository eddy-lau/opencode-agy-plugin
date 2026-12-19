# opencode-mgy-tui (planned)

OpenCode V2 TUI plugin package. Implementation has not started yet.

See [`docs/prompts/opencode-mgy-tui.md`](../../docs/prompts/opencode-mgy-tui.md) for the full implementation prompt.

Planned exports:

- `.` — server plugin (`@opencode/plugin`): RPC methods/events + mgy gateway bridge
- `./tui` — TUI plugin (`@opencode/plugin/tui`): `/mgy` full-screen route, sidebar/footer slots, chat/session/approval UI
- `./rpc` — typed `Rpc.define` contract
