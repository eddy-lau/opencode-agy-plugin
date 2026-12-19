# Implementation prompt: `gateway-client` + OpenCode `mgy` TUI plugin

You are implementing the deferred parts of the `mgy` monorepo end to end on this machine. Do the work directly; ask the user only if a credential or decision is genuinely missing.

## Current repository state

- Public repo: `eddy-lau/mgy-toolkit`
- Local path: `/Volumes/Orico/Projects/Personal/mgy-toolkit`
- Existing package: `packages/mgy-cli/bin/mgy-cli` (working standalone Node ESM line client; `~/.local/bin/mgy-cli` is a symlink to it).
- Existing placeholder: `packages/opencode-mgy-tui/README.md` (planned; no code yet).
- Bun workspaces configured in root `package.json` (`packages/*`); Bun `1.4.3`, Node `v24.20.0`, OpenCode `v2.6.3`, `mgy` v1.3.6.
- `~/.config/opencode/` has existing plugins that must keep working: `herdr-agent-state`, `magpie-models`, `rtk`, `agent-tasks-kanban`, `shared-memory`, `opencode-file-viewer`, `opencode-pure-acp`.
- Multigravity gateway: `~/.multigravity`, default `http://127.0.0.1:58900` (`MGY_URL` override). `.multigravity/.env` has `MULTIGRAVITY_ALLOWED_WORKSPACE_ROOTS=~:/Volumes/Orico/Projects`; do not remove it.
- Runtime state outside repo: `~/.config/mgy-cli/herdr-seq`; preserve monotonic Herdr sequence behavior.
- `mgy-cli` source is the verified reference for mgy gateway calls, payloads, approval cards, slash items, queueing, raw WebSocket Origin handling, and Herdr integration. Read it before editing.

## Goal

1. Create `packages/gateway-client` — shared typed/E SM mgy gateway client used by CLI and plugin.
2. Refactor `packages/mgy-cli` to use the shared client without breaking any existing behavior or its symlink at `~/.local/bin/mgy-cli`.
3. Implement `packages/opencode-mgy-tui` — an **OpenCode V2 TUI plugin** that adds a full-screen `/mgy` route/panel for live agy/mgy sessions. Use public OpenCode V2 plugin APIs only; do not patch/fork OpenCode. Do not make agy a raw model provider/proxy (prior ToS boundary).

## Decisions locked by user

- Approach: OpenCode TUI plugin route/panel (same renderer/theme/keymaps/OpenTUI components; not byte-identical built-in session view).
- v1 scope: **core parity + polish**:
  - session list/new/attach/continue
  - streaming markdown transcript, concise tools/thinking summaries
  - approvals/questions (options, write-in, skip, multi-select, multi-question)
  - queued sends while busy
  - slash commands, model picker
  - stop, history, search/filter, context meter, drafts, toasts/notifications
- Deferred to v2: diffs/changes view, artifacts/images/attachments, terminals, automations, quota page, full subagents/workflows views.
- Keep standalone `mgy-cli` for headless/Herdr and accurate Herdr `mgy-cli` agent state. Plugin route relies on OpenCode's native Herdr `opencode` integration; do not add a competing Herdr reporter in v1.

## OpenCode V2 plugin docs (source of truth)

- https://opencode.ai/docs/build/plugins
- https://opencode.ai/docs/build/plugins/cli
- https://opencode.ai/docs/build/plugins/rpc
- https://opencode.ai/docs/build/plugins/server
- https://opencode.ai/docs/cli/plugins

Relevant API patterns:
- Package exports: `"."` server (`@opencode/plugin`), `"./tui"` TUI (`@opencode/plugin/tui`), `"./rpc"` typed `Rpc.define` contract.
- Server: `Plugin.define({ id, setup(ctx) })`; `ctx.rpc.register(Contract, impl)`; emit events via `registration.events.emit`.
- TUI: `Plugin.define({ id, setup(context) })`; `context.client.rpc(Contract)`; commands/keymaps via `context.keymap.layer`; routes via `context.ui.router.register`; slots (`sidebar.content`, `home.footer.status`, `session.panel`, etc.); dialogs/toasts via `context.ui`; notifications via `context.attention.notify`; persistent state via `context.storage.store`; theme tokens via `context.theme`; JSX via Solid/OpenTUI; `usePlugin`.
- Plugin loading: local directory under `packages/opencode-mgy-tui` with `package.json` exports; symlink `~/.config/opencode/plugins/mgy-tui` → `/Volumes/Orico/Projects/Personal/mgy-toolkit/packages/opencode-mgy-tui` (or explicit config if discovery requires); verify `opencode plugin list` and `/reload`.

## Repository layout to complete

```text
packages/
├── gateway-client/
│   ├── package.json
│   ├── src/          # gateway URL/config, session list, messages, create, send/queue, interaction, stop, models, slash commands, normalizers
│   └── test/
├── mgy-cli/
│   ├── package.json
│   ├── bin/mgy-cli   # remains Node-executable, imports shared client
│   ├── src/
│   └── test/
└── opencode-mgy-tui/
    ├── package.json  # exports "." server, "./tui", "./rpc"; peers @opentui/core, @opentui/solid, solid-js
    └── src/
        ├── rpc.ts
        ├── gateway.ts
        ├── index.ts
        ├── tui.tsx
        └── ui/
```

Use Bun workspaces/tests. Keep gateway-client loadable by Node `mgy-cli` without a fragile runtime build (plain ESM JS or documented build artifacts); OpenCode loads TS/TSX plugin parts at runtime.

## `gateway-client` requirements

Extract reusable logic from `mgy-cli`:

- Base URL resolution: explicit option > `MGY_URL` > `MULTIGRAVITY_URL` > `http://127.0.0.1:58900`.
- HTTP helpers + ConnectRPC JSON helper (`/api/exa.language_server_pb.LanguageServerService/<Method>` with `Connect-Protocol-Version: 1`).
- Gateway endpoints & shapes:
  - `/gateway/status`
  - `GetAllCascadeTrajectories` with `X-Exclude-Archived: 1`; filter subagents (`trajectoryMetadata.parentConversationId` / `nestingDepth`); sort by lastModifiedTime; session record helpers.
  - `/gateway/cascade/messages?cascadeId=&limit=&...`; history/incremental/afterOffset helpers.
  - `/gateway/cascade/new` (`workspaceUri`, `prompt`, `model`, `X-Client-Message-Id`); slash-command creation uses prompt `""` then sends items separately.
  - `SendUserCascadeMessage` body `{cascadeId, items, model?, deliveryStrategy?}`; queue while busy `deliveryStrategy: 2`; `X-Client-Message-Id`; slash items `[{item:{slashCommand:{info:{name}}}}, {text:" "+rest}]`.
  - `/gateway/cascade/interaction` full payload for `permission`, `file_permission`, `ask_question`, `run_command`, `approval`, `browser_download`, `mcp`, `elicitation`; `X-Mgy-Interaction-Source` header.
  - `ForceStopCascadeTree {conversationId}`; `/gateway/cascade/task/stop` optional.
  - `/gateway/models` and `/gateway/slash-commands` (cache TTL ~2 min).
  - Optional raw WebSocket client for `/gateway/cascade/stream` with `Origin` header + ws ticket (current CLI has working implementation), and polling-friendly polling/diff helpers for plugin server.
- Normalizers: statuses (`CASCADE_RUN_STATUS_IDLE/RUNNING`), busy detection (`status RUNNING`, non-daemon `runningTasks`, running subagents), pending interaction extraction, age/display helpers.
- Tests for session filtering/sorting, cwd matching, slash item building, queue decisions, interaction payload variants.

## `mgy-cli` requirements

Preserve all current functionality:

- Options: `--attach/-a`, `--continue/-c`, `--new/-n`, `--list/-l`, `--model/-m`, `--dir`, `--history`, `--auto-approve`, `--gateway`, `--no-color`, `--help`.
- Commands: `/help`, `/new [prompt]`, `/list`, `/attach <id|#|title>`, `/history [N]`, `/status`, `/stop`, `/model [query]`, `/quit`.
- Multi-line `\` continuation; queued sends while busy; streaming via WS or polling; approval/question prompts; auto-approve permission types; EPIPE-safe; Herdr reporting source/agent `mgy-cli`, persisted seq, resume argv `mgy-cli --attach <id>`, release on exit.
- `~/.local/bin/mgy-cli` symlink must keep resolving to the repo executable.

## `opencode-mgy-tui` requirements

**Server part**
- Server plugin id e.g. `mgy.tui.server`; option `gatewayUrl` (fallback `MGY_URL` / localhost default).
- RPC id `mgy` methods (define JSON Schema input/output in `rpc.ts`):
  - status
  - sessions list (filters/search input if useful)
  - session messages/history (pagination/afterOffset)
  - session create
  - send message (text, slash command, model, delivery strategy/queue)
  - submit interaction
  - stop
  - models list
  - slash commands list
- RPC events: `session.updated` (messages/status/title/model/context/pendingInteraction), `approval.pending`, `approval.cleared`, plus error/status events as needed.
- Live updates: while TUI subscribes, poll/diff `/gateway/cascade/messages` (~750ms–1s) and emit only meaningful changes; clean up timers/subscriptions on dispose. Do not leak per-session pollers after TUI exits/reloads.
- Gateway offline/upstream unhealthy handled cleanly via RPC error shapes.

**TUI part**
- TUI plugin id distinct (e.g. `mgy.tui`). `/mgy` command + keymap layer opens full-screen route.
- Sidebar slot `sidebar.content` showing gateway state/current session count; optional footer status.
- Session browser:
  - recent sessions with title, workspace, status badge, steps, age, model;
  - cwd/all filter, title/id search;
  - new in cwd, attach/resume, refresh;
  - persist last session, filter prefs, draft, selected model in `context.storage.store`.
- Chat view:
  - header: title, workspace, model, status, steps, context meter, plan progress;
  - transcript: markdown rendering with `SyntaxStyle` owned by `context.renderer.nativeScene`, user/agent messages, concise tools/thinking/error/subagent summaries;
  - live streaming append/diff, auto-follow with manual scroll pause;
  - history window + `/history N`.
- Composer:
  - multiline input; Enter sends, modifier-newline; queued send (`WHEN_IDLE`) while running;
  - slash command completion from mgy list; local commands distinct from agy slash commands;
  - model picker.
- Approval/question overlay:
  - card shows title/description/target/args/options/write-in/skip;
  - multi-select + sequential multi-question;
  - submit via RPC interaction; errors shown; optimistic clear only after success;
  - `context.attention.notify` on blur for approval pending and turn done.
- Controls: `/stop` via `ForceStopCascadeTree`; reconnect/offline states; toasts/retry; cleanup on dispose.
- Theme/UX: use `context.theme` tokens only, no hardcoded light/dark palettes; responsive down to narrow widths; keyboard/mouse usable; accessible labels; no clipping/overlap; no private host renderables.
- Keep existing mgy-cli and existing OpenCode plugins unaffected.

## Verification

- `bun test` for gateway-client, CLI helpers, plugin server helpers/normalizers.
- `node --check packages/mgy-cli/bin/mgy-cli`; `mgy-cli --list`; piped `/status` + `/quit` attach test against `ad754a56-948d-46e5-80c8-d2d15b14b584`; prefix attach + `--history 2`.
- Symlink test: `readlink ~/.local/bin/mgy-cli` points into repo; executable works.
- `opencode plugin list` includes plugin; `/reload` succeeds; `/mgy` route opens in TUI.
- Scratch OpenCode/Herdr pane smoke: list → new → send `Reply with exactly: OK` → streaming transcript → approval card if encountered → `/stop` → resume existing session. Clean up throwaway sessions with `DeleteCascadeTrajectory`; close only panes you created; do not kill main Herdr server; verify pane IDs (env `HERDR_PANE_ID` may be stale).
- `mgy status` still connected; `mgy-cli` Herdr reporting still works; no secrets/tokens in logs or repo.
- Update `README.md`, `packages/*/README.md`, `docs/agents/handoff.md`, `docs/agents/decisions.md`.
- Commit logical changes and push `main` to `origin` (`git@github.com:eddy-lau/mgy-toolkit.git`); verify clean status.

## Constraints

- Do not print/commit tokens, CSRF tokens, OAuth data, env secrets, logs, or runtime state.
- Do not modify `~/.multigravity/.env` allowed-roots setting; avoid unnecessary `mgy service restart` (restart changes managed CLI port; re-check `mgy status` if needed).
- Do not modify unrelated repos/files. If `DevMachineSetup` needs a docs pointer, keep it minimal and commit only intended changes.
- Report changed files, commits, verification results, and any limitations in the final response.
