# Decision log (append-only)

| Date | Tool | Decision | Why |
|---|---|---|---|
| 2026-12-19 | opencode | Create public monorepo `eddy-lau/mgy` in `/Volumes/Orico/Projects/Personal/mgy` with Bun workspaces; keep standalone `mgy-cli`, plan shared gateway client and OpenCode TUI plugin | User requested monorepo under Personal and public GitHub repo; separates reusable mgy tooling from machine setup docs |
| 2026-12-19 | opencode | Use OpenCode V2 TUI plugin route/panel (`/mgy`) instead of core patch or agy-as-provider | Plugin API supports routes/slots/keymaps/theme/RPC; core session view not pluggable; preserves Antigravity ToS boundary |
| 2026-12-19 | opencode | Defer plugin implementation via checked-in prompt `docs/prompts/opencode-mgy-tui.md` | User requested repo setup + prompt file first |
| 2026-12-19 | opencode | Rename repo `eddy-lau/mgy` → `eddy-lau/mgy-toolkit`, root package `mgy` → `mgy-toolkit`; keep local path and package names | Root name collided with upstream mgy binary/brand; repo holds clients + shared lib |
| 2026-12-19 | opencode | Rename local path `/Volumes/Orico/Projects/Personal/mgy` → `/Volumes/Orico/Projects/Personal/mgy-toolkit`; update `~/.local/bin/mgy-cli` symlink and Herdr workspace label | Match repo rename |
