# Conventions

- Standalone OpenCode V2 plugin (`opencode-agy-plugin`) for strictly compliant Antigravity CLI (`agy acp`) integration.
- `src/acp/`: pure-ESM zero-dependency official `agy acp` stdio JSON-RPC client loadable directly by Node 20+ and Bun (no `Bun.*` APIs; zero undocumented RPCs or third-party gateway dependencies).
- Server entrypoint `index.ts` → `src/index.ts` (`agy.tui.server`), RPC contract `src/rpc.ts` (`AgyRpc`, id `"agy"`), Solid-precompiled `tui.js` (`agy.tui`) built via `bun run tui` (never add `build`/`prepare`/`install`/`prepack` script names).
- Keep `tui.js` free of `jsxDEV`/`jsx-runtime` and free of runtime `src/acp/` imports; pass explicit `{ location: context.location ?? context.data.location.default() }` on all TUI RPC calls.
- Strict UI-only display/input boundary: never add client-side auto-approval, keep default `agy acp` strictly interactive (official `--dangerously-skip-permissions` is strictly opt-in via explicit `/agy dangerously-skip-permissions` or plugin config `dangerouslySkipPermissions: true`; OpenCode MCP forwarding is strictly opt-in via `forwardMcpServers: true`), never advertise `fs`/`terminal` clientCapabilities, and never expose raw non-session inference or external agent loops.
- Do not commit secrets, tokens, credentials, logs, or local state.
- Keep runtime state outside repo (`~/.config/opencode-agy-plugin/`, `~/.gemini/antigravity-cli/`).
- Validate changes with `bun test`, `bun run typecheck`, and `bun run tui`.

# Repositories

| Repo (path) | Remote | Purpose | Build/test | Own AGENTS.md |
|---|---|---|---|---|
| `.` | `git@github.com:eddy-lau/opencode-agy-plugin.git` | OpenCode V2 plugin for Antigravity CLI (`agy acp`) | `bun test`, `bun run typecheck`, `bun run tui` | yes |
| `../opencode-file-viewer` | `git@github.com:eddy-lau/opencode-file-viewer.git` | Companion OpenCode V2 inline file-viewer plugin (used by `/artifact` handoff) | `bun run smoke`, `bun run tui` | yes |

# Project memory

- `docs/agents/handoff.md` — current state
- `docs/agents/decisions.md` — decision log
