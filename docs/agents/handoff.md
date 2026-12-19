# Handoff
> Last updated: 2026-12-19   By: agy

## State
- Standalone OpenCode V2 plugin (`opencode-agy-plugin`) at `/Volumes/Orico/Projects/Personal/opencode-agy-plugin`, integrating directly with official Antigravity CLI (`agy acp`) over `stdio`:
  - `src/acp/`: pure-ESM zero-dependency official `agy acp` stdio JSON-RPC 2.0 client (Node 20+ & Bun, no `Bun.*` APIs) with transport (`acp-transport.js`), live session state store (`acp-state.js`), client (`client.js`), push watcher (`watcher.js`), normalizers (`normalize.js`), errors (`errors.js`), and binary/workspace helpers (`url.js`).
  - `src/index.ts`, `src/rpc.ts`, `src/gateway.ts`, `src/provider.ts`, `src/interactions.ts`, `src/traffic.ts`, `src/session-map.ts`: server plugin `agy.tui.server`, RPC contract `AgyRpc` (`id: "agy"`), UI-only AI SDK v3 provider (`agy/*`, `aisdk:opencode-agy-plugin`, `capabilities: { tools: false }`), strictly interactive approval routing, `/agy-traffic` raw ACP + AI SDK inspector store, and atomic session bindings at `~/.config/opencode-agy-plugin/sessions.json`.
  - `src/tui.tsx` & `src/ui/*`: TUI plugin `agy.tui` (`/agy`, `/agy-approve`, `/agy-traffic`, `/agy-board`), official `agy --resume <id>` copy action, and Solid-precompiled root `tui.js`.
  - Root `package.json`: exports `.`, `./tui`, `./rpc`, `./acp` for both local symlink and direct git plugin installs.

## In flight
- None.

## Notes
- Runtime state outside repo: `~/.config/opencode-agy-plugin/sessions.json`, `~/.gemini/antigravity-cli/`.
- Local plugin symlink: `~/.config/opencode/plugins/opencode-agy-plugin -> /Volumes/Orico/Projects/Personal/opencode-agy-plugin`.
- Update git remote `origin` once the GitHub repo is renamed (`git remote set-url origin git@github.com:eddy-lau/opencode-agy-plugin.git`).
