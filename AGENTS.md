# Conventions

- Monorepo for Multigravity (`mgy`) terminal/OpenCode tooling.
- `packages/gateway-client`: shared pure-ESM zero-dependency mgy gateway client loadable directly by Node 20+ and Bun (no `Bun.*` APIs).
- `packages/mgy-cli`: standalone line-oriented Node ESM terminal client (`"type": "module"`) importing `@mgy-toolkit/gateway-client`.
- `packages/opencode-mgy-tui`: OpenCode V2 TUI plugin (server `src/index.ts`, RPC contract `src/rpc.ts`, Solid-precompiled `tui.js` built via `bun run --cwd packages/opencode-mgy-tui tui`; never add `build`/`prepare`/`install`/`prepack` script names).
- Do not commit secrets, CSRF tokens, credentials, logs, or local state.
- Keep runtime state outside repo (`~/.config/mgy-cli/`, `~/.multigravity/`).
- Validate changes with `bun test`, `node --check packages/mgy-cli/bin/mgy-cli`, and `bun run --cwd packages/opencode-mgy-tui tui`.

# Project memory

- `docs/agents/handoff.md` — current state
- `docs/agents/decisions.md` — decision log
