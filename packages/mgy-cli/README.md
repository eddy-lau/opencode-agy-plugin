# mgy-cli

Standalone line-oriented Node ESM terminal client for Antigravity (`agy`) sessions through the local Multigravity gateway (`@mgy-toolkit/gateway-client`). Shares sessions live with Multigravity iOS/web and OpenCode `/mgy`, and reports serialized, monotonic `mgy-cli` lifecycle state (`idle`/`working`/`blocked`) and `resume_argv` to Herdr.

## Key Features

- Plain Node 20+ ESM execution directly via symlink (`~/.local/bin/mgy-cli -> packages/mgy-cli/bin/mgy-cli`).
- Validates `--model` / `/model` against `/gateway/models` canonical slug IDs; never leaks overrides onto attached sessions.
- Displays `RUNNING`, `ACTION` (including `canProceed` plan banner + `/proceed`), `ERROR`, and `IDLE` states, plus optionless `run_command`/`approval` cards and multi-question prompts.
- Lazy atomic `~/.config/mgy-cli/herdr-seq` persistence (never initialized on `--list`/`--help`), promise-chain serialized Herdr socket writes, and awaited `pane.release_agent` on `/quit`, `rl.close`, `SIGTERM`, and `SIGHUP`.

See root [`README.md`](../../README.md) for usage. Source: `bin/mgy-cli`, `src/`.
