# Conventions

- Monorepo for Multigravity (`mgy`) terminal/OpenCode tooling.
- `packages/mgy-cli`: standalone line-oriented terminal client (Node; convert from CJS to ESM during shared-client refactor).
- `packages/opencode-mgy-tui`: OpenCode V2 TUI plugin (planned; implementation prompt in `docs/prompts/opencode-mgy-tui.md`).
- `packages/gateway-client`: shared mgy gateway client (planned).
- Do not commit secrets, CSRF tokens, credentials, logs, or local state.
- Keep runtime state outside repo (`~/.config/mgy-cli/`, `~/.multigravity/`).
- Validate CLI changes with `node --check packages/mgy-cli/bin/mgy-cli`.

# Project memory

- `docs/agents/handoff.md` — current state
- `docs/agents/decisions.md` — decision log
