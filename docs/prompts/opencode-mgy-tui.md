# Implementation prompt: `gateway-client` + OpenCode `mgy` TUI plugin

You are implementing the deferred parts of the `mgy` toolkit monorepo end to end on this machine. Do the work directly; ask the user only if a credential or decision is genuinely missing.

## Architecture contract (reviewed by `agy`, 2026-12-19)

- **Multigravity iOS compatibility:** every session created or managed by the OpenCode plugin MUST be a normal `mgy` gateway / upstream Antigravity cascade session, created and mutated only through gateway endpoints (`/gateway/cascade/new`, ConnectRPC `SendUserCascadeMessage`, `/gateway/cascade/interaction`, `ForceStopCascadeTree`, `DeleteCascadeTrajectory`, `/gateway/cascade/messages`, `/gateway/cascade/stream`). It MUST appear in and be manageable from the Multigravity iOS app exactly like sessions created by `mgy-cli`, the web UI, or the iOS app. Never create OpenCode `ses_...` shadow sessions or plugin-only storage of record; local storage is UI prefs/drafts only.
- **Herdr compatibility boundary (v1):** OpenCode V2's native Herdr TUI integration (`herdr-tui-session.js`) only tracks `route.type === "session"` (native OpenCode sessions); `/mgy` is `route.type === "plugin"`, so it gets no native Herdr lifecycle/resume reporting. Keep `mgy-cli` as the Herdr lifecycle/resume reporter for agy sessions (`source`/`agent: "mgy-cli"`, monotonic persisted seq, `resume_argv: ["mgy-cli", "--attach", <cascadeId>]`, `pane.release_agent` on exit). Do NOT add a competing `pane.report_agent` / `pane.report_agent_session` reporter in the plugin in v1, and NEVER emit Herdr socket calls from the shared OpenCode server plugin (no `HERDR_PANE_ID`, stale env). `/mgy` provides per-workspace auto-reattach (`lastSessionByDir`) and a copy action for `mgy-cli --attach <id>`; sessions created by `/mgy` remain attachable/resumable from `mgy-cli` and Herdr via their normal gateway `cascadeId` and canonical `workspaceUri`.
- **Never hijack shared state:** do not alter iOS/desktop-selected session model unless the user explicitly picks an override for the active session; do not hold locks or mutate sessions outside normal gateway calls; cross-client approvals/deletes must reconcile cleanly.

## Current repository state

- Public repo: `eddy-lau/mgy-toolkit` (renamed from `eddy-lau/mgy`)
- Local path: `/Volumes/Orico/Projects/Personal/mgy-toolkit`
- Existing package: `packages/mgy-cli/bin/mgy-cli` (working standalone Node client; currently CommonJS — convert cleanly to Node ESM with `"type": "module"` during the refactor; `~/.local/bin/mgy-cli` is a symlink to it).
- Existing placeholder: `packages/opencode-mgy-tui/README.md` (planned; no code yet).
- Bun workspaces configured in root `package.json` (`packages/*`); Bun `1.4.3`, Node `v24.20.0`, OpenCode `v2.6.3` (`@opencode/plugin` v2.3.2), `mgy` v1.3.6.
- `~/.config/opencode/` has existing plugins that must keep working: `herdr-agent-state`, `herdr-tui-session`/`herdr-opencode`, `agent-tasks-kanban`, `magpie-models`, `rtk`, `shared-memory`, `opencode-file-viewer`, `opencode-pure-acp`.
- Multigravity gateway: `~/.multigravity`, default `http://127.0.0.1:58900` (`MGY_URL` override). `.multigravity/.env` has `MULTIGRAVITY_ALLOWED_WORKSPACE_ROOTS=~:/Volumes/Orico/Projects`; do not remove it.
- Runtime state outside repo: `~/.config/mgy-cli/herdr-seq`; preserve monotonic Herdr sequence behavior.
- `mgy-cli` source is the verified reference for gateway payloads, approval cards, slash items, queueing, raw WebSocket Origin handling, and Herdr integration. Read it before editing.
- `mgy` gateway v1.3.6 live facts (verified 2026-12-19): upstream healthy; `cascadeId !== trajectoryId` on all top-level trajectories; `GetAllCascadeTrajectories` returns gateway-synthesized `resolvedStatus` (`IDLE`/`RUNNING`/`ACTION`/`ERROR`), `needsInput`, `actionKind`, `isWorking`, `hasRunningTasks`, `hasError`, `errorMessage`, `isUnread`, `triageBucket`, `workspaceName`, `repoName`, `currentBranch`, `environmentKind`, top-level `workspaces[]`; does not return `model`/`activeModelName` per session. `/gateway/cascade/messages` returns `historyEpoch`, `nextOffset`, `incremental`, `messages`, `queuedMessages`, `queueMode`, `managedQueueEnabled`, `deliveryStrategy`, `contextMeter`, `activePlan`, `subagents`, `hasRunningSubagents`, `runningTasks`, `pendingInteraction`, `interactionDismissed`, `canProceed`, `proceedArtifactUri`; a `limit` query is ignored when `afterOffset` is supplied; tail messages mutate in-place while streaming; responses include heavy `cascadeConfig`/`cascadeConfigRaw` and `toolDetails` that must not be forwarded over RPC.
- `ACTION` sessions can have `status: IDLE`, `needsInput: true`, `actionKind: "proceed"`, `canProceed: true`, `proceedArtifactUri` with no `pendingInteraction` (plan Proceed action on iOS). Must be rendered/actionable, not collapsed to `IDLE`.
- `/gateway/models` returns canonical slug `id` (e.g. `gemini-4-neon-high`, `claude-opus-5-5-high`), display `name`, `enum`, `defaults`, `desktopActiveModel`; keep `id` and `name` strictly separate and strip `accountEmail`/account fields before storing/logging.
- `/gateway/slash-commands` returns system commands and skills with canonical `kind` and `name` (54 entries); preserve canonical case.
- OpenCode V2 runs a shared background server (`http://127.0.0.1:4096`) by default. Server plugin `dispose()` does NOT run when a TUI exits/crashes; server `process.cwd()` is wrong for workspace identity; TUI `context.storage.store` is live-synced across all running TUI instances.

## Goal

1. Create `packages/gateway-client` — shared pure-ESM JS (+ `.d.ts` or JSDoc types, zero `Bun.*` APIs, zero runtime dependencies) mgy gateway client loadable directly by Node 20+ (`mgy-cli`) and Bun (`opencode-mgy-tui`).
2. Convert `packages/mgy-cli` to `"type": "module"` ESM and refactor it to import `packages/gateway-client` without breaking existing CLI behavior, Herdr reporting, or the `~/.local/bin/mgy-cli` symlink under plain `node`.
3. Implement `packages/opencode-mgy-tui` — an **OpenCode V2 TUI plugin** that adds a full-screen `/mgy` route/panel for live agy/mgy sessions. Use public OpenCode V2 plugin APIs only; do not patch/fork OpenCode. Do not make agy a raw model provider/proxy (prior ToS boundary).

## Decisions locked by user

- Approach: OpenCode TUI plugin route/panel (same renderer/theme/keymaps/OpenTUI components; not byte-identical built-in session view).
- v1 scope: **core parity + polish**:
  - session list/new/attach/continue/delete(with confirmation)
  - streaming markdown transcript, concise tools/thinking summaries
  - approvals/questions (options, write-in, skip, multi-select, multi-question), plan `canProceed` action
  - queued sends while busy
  - slash commands, model picker
  - stop, history, search/filter, context meter, drafts, toasts/notifications
  - copy `mgy-cli --attach <cascadeId>` handoff action
- Deferred to v2: diffs/changes view, artifacts/images attachments (render placeholders for iOS image/slash messages), terminals, automations, quota page, full subagents/workflows views.
- Keep standalone `mgy-cli` for headless/Herdr use, accurate Herdr `mgy-cli` lifecycle states (`working`/`blocked`/`idle`), and Herdr auto-resume (`resume_argv`). Plugin route auto-reattaches per workspace; do not add a competing Herdr reporter in v1.

## OpenCode V2 plugin docs (source of truth)

- https://opencode.ai/docs/build/plugins
- https://opencode.ai/docs/build/plugins/cli
- https://opencode.ai/docs/build/plugins/rpc
- https://opencode.ai/docs/build/plugins/server
- https://opencode.ai/docs/cli/plugins

Relevant API patterns (verify against local `@opencode/plugin` v2.3.2 declarations and existing plugins):
- Package exports: `"."` server (`@opencode/plugin`), `"./tui"` TUI (`@opencode/plugin/tui`), `"./rpc"` typed `Rpc.define` contract.
- Server: `Plugin.define({ id, setup(ctx) })`; `ctx.rpc.register(Contract, impl)`; emit events via `registration.events.emit`.
- TUI: `Plugin.define({ id, setup(context) })`; `context.client.rpc(Contract)`; commands/keymaps via `context.keymap.layer` / `context.keymap.mode.push`; routes via `context.ui.router.register`; slots (`sidebar.content`, `home.footer.status`, `session.panel`, etc.); dialogs/toasts via `context.ui`; notifications via `context.attention.notify`; persistent state via `context.storage.store` (live-synced across TUI instances) and pane-local `context.storage.memory`; theme tokens via `context.theme`; JSX via Solid/OpenTUI compiled with `@opentui/solid/bun-plugin`; `usePlugin`.
- Plugin loading & build (OpenCode V2 quirks verified on this machine):
  - Local directory installs (`~/.config/opencode/plugins/mgy-tui` → `packages/opencode-mgy-tui`) resolve `<dir>/index.ts` (server) and `<dir>/tui.js` (TUI) **literally, ignoring `package.json` `exports`**; git/npm installs use `exports`. Keep **both** root `index.ts` (one-line re-export of `./src/index.ts`), root `tui.js` (committed compiled output), and `package.json` `exports` (`"."` → `./src/index.ts`, `"./tui"` → `./tui.js`, `"./rpc"` → `./src/rpc.ts`).
  - Raw `.tsx` breaks Solid reactivity because OpenCode's loader lowers JSX with React semantics (`jsxDEV`/`jsx-runtime`). Precompile `src/tui.tsx` → `tui.js` with `build.ts` using `createSolidTransformPlugin()` from `@opentui/solid/bun-plugin` + minimal `tsconfig.build.json`, failing the build if `jsxDEV`/`jsx-runtime` leaks into output.
  - **Forbidden script names:** Do NOT name any script `build`, `prepare`, `preinstall`, `install`, `postinstall`, or `prepack` in `packages/opencode-mgy-tui/package.json` (breaks `opencode plugin add github:...`). Name the TUI build script `"tui": "bun build.ts"`.
  - Avoid duplicate registration (never have both a `~/.config/opencode/plugins/mgy-tui` symlink and an `opencode.json` `plugins` entry for the same ID). Note `opencode plugin list` shows `-` for local directory plugins; verify active load via runtime logs, `/reload`, `/mgy` command, and RPC roundtrip.

## Repository layout to complete

```text
packages/
├── gateway-client/
│   ├── package.json       # pure ESM, zero runtime deps, loadable by Node + Bun
│   ├── src/               # plain ESM .js (+ .d.ts): gateway URL/config, session list, messages, create, send/queue, interaction, proceed, stop, delete, models, slash commands, WS/poller watchers, normalizers
│   └── test/
├── mgy-cli/
│   ├── package.json       # "type": "module"
│   ├── bin/mgy-cli        # remains Node-executable ESM, imports shared client
│   ├── src/
│   └── test/
└── opencode-mgy-tui/
    ├── package.json       # "type": "module"; exports "." -> ./src/index.ts, "./tui" -> ./tui.js, "./rpc" -> ./src/rpc.ts; script "tui": "bun build.ts" (NO build/prepare scripts); peers @opentui/core, @opentui/solid, solid-js
    ├── index.ts           # one-line re-export of ./src/index.ts (required for local-dir plugin resolution)
    ├── tui.js             # Solid-compiled output committed in repo
    ├── build.ts           # Bun.build + createSolidTransformPlugin() + jsxDEV/jsruntime guard
    ├── tsconfig.build.json
    └── src/
        ├── rpc.ts
        ├── gateway.ts
        ├── index.ts
        ├── tui.tsx
        └── ui/
```

Use Bun workspaces/tests. Keep `packages/gateway-client` plain ESM `.js` (+ `.d.ts`) with zero `Bun.*` APIs and zero runtime dependencies so `node` executes `packages/mgy-cli/bin/mgy-cli` directly without a runtime build step. Precompile `packages/opencode-mgy-tui/tui.js` via `bun run tui`.

## `gateway-client` requirements

Extract reusable logic from `mgy-cli`, preserving iOS parity and adding the reviewed fixes:

- Base URL resolution: explicit option > `MGY_URL` > `MULTIGRAVITY_URL` > `http://127.0.0.1:58900`. Never read `~/.multigravity/.env` or upstream CSRF tokens; the gateway owns upstream auth/CSRF.
- HTTP helpers + ConnectRPC JSON helper (`/api/exa.language_server_pb.LanguageServerService/<Method>` with `Connect-Protocol-Version: 1`). Redact query params (`ticket=...`) in all thrown errors/logs; strip `accountEmail`/account fields from model payloads before persisting/logging. Surface typed `auth_required` errors (401/403) explaining local loopback vs paired gateway access for non-loopback `MGY_URL`.
- Gateway endpoints & shapes:
  - `/gateway/status`: expose `upstream.is_healthy`, `summary` counts (`running_count`, `action_count`, `unread_count`, `error_count`, `queued_count`, `total_active`), `unified_cursor`, `compat`.
  - `GetAllCascadeTrajectories` with optional `includeArchived` (default `false` → `X-Exclude-Archived: 1`); filter subagents via `meta.parentConversationId || s.parentConversationId || (meta.nestingDepth || 0) > 0 || (meta.rootConversationId && meta.rootConversationId !== id)`; sort by `lastModifiedTime`; preserve **both** opaque `cascadeId` (canonical session ID) and `trajectoryId` (`s.trajectoryId`, fallback for interaction payload); preserve `resolvedStatus` (`RUNNING` | `ACTION` | `ERROR` | `IDLE`), `needsInput`, `actionKind`, `isWorking`, `hasRunningTasks`, `hasError`, `errorMessage`, `isUnread`, `triageBucket`, `workspaceName`, `repoName`, `currentBranch`, `environmentKind`, and all top-level `workspaces[]` URIs/paths; bidirectional `cwdMatches` (exact > ancestor/child, canonicalized via `fs.realpathSync` fallback `path.resolve`).
  - `/gateway/cascade/messages?cascadeId=&limit=&...`: track `historyEpoch` (reset full window if epoch changes); fetch bounded `limit` normally and `afterOffset = max(0, totalMessages - 1)` when epoch matches; note gateway ignores `limit` when `afterOffset` is supplied and mutates tail message in-place while streaming; expose `messages` (raw markdown preserved; include `imageUrls`, `slashCommands`, `toolDetails`), `activeModel`/`activeModelName`, `contextMeter`, `activePlan`, `queuedMessages`, `queueMode`, `managedQueueEnabled`, `deliveryStrategy`, `subagents`, `hasRunningSubagents`, `runningTasks`, `pendingInteraction`, `interactionDismissed`, `canProceed`, `proceedArtifactUri`; strip heavy `cascadeConfig`/`cascadeConfigRaw` in normalized DTOs.
  - `/gateway/cascade/new` (`workspaceUri` via `pathToFileURL(realpathSync(dir)).href`, no trailing slash; `prompt`, canonical `model` id; `X-Client-Message-Id`); for slash-command creation use `prompt: ""` without reusing the follow-up `X-Client-Message-Id`, then send `SendUserCascadeMessage` with a fresh `X-Client-Message-Id` and canonical `cmd.name` (preserve case). Retain returned `cascadeId` if the follow-up send fails. Surface clear error when `workspaceUri` is outside `MULTIGRAVITY_ALLOWED_WORKSPACE_ROOTS`.
  - `SendUserCascadeMessage` body `{cascadeId, items, model?, deliveryStrategy?}`; omit `model` when no explicit override was set on an attached session (never send a persisted global default on existing sessions); `deliveryStrategy: 2` (WHEN_IDLE) when queueing while busy; `X-Client-Message-Id`; slash items `[{item:{slashCommand:{info:{name: cmd.name}}}}, {text:" "+rest}]`; avoid stale-busy race via server state/refresh or explicit auto/queue mode.
  - `/gateway/cascade/interaction` full payload for `permission`, `file_permission`, `ask_question`, `run_command`, `approval`, `browser_download`, `mcp`, `elicitation`; do NOT drop optionless cards (`options` empty); include `substepIndex` in dedup key `${type}:${stepIndex}:${substepIndex || 0}:${trajectoryId || ""}`; fallback `trajectoryId` to session's `trajectoryId`; configurable `X-Mgy-Interaction-Source` (`mgy-cli` vs `opencode-mgy-tui`); plus `canProceed` plan-proceed action (verify exact gateway proceed call against a live `/plan` cascade).
  - `ForceStopCascadeTree {conversationId}` (re-fetch state afterward; do not blindly assume idle when `runningTasks` remain); `DeleteCascadeTrajectory` (verify exact request field name `cascadeId` vs `conversationId` against live gateway); `/gateway/cascade/task/stop` for per-task stop.
  - `/gateway/models` (keep `id` vs `name` strictly separate; resolve/validate outgoing model to canonical `id`; never send display names or `MODEL_PLACEHOLDER_*`) and `/gateway/slash-commands` (cache TTL ~2 min, keyed case-insensitively while retaining canonical `cmd.name`).
  - Hardened WebSocket client for `/gateway/cascade/stream` with `Origin` + ws ticket: fix RFC 6455 slice-before-unmask bug (extract mask before advancing buffer), add `wss://` via `node:tls` (default port 443), redact `ticket=` in errors/logs. Provide stream-primary + adaptive-polling fallback watcher (750ms active / 3–5s idle, `historyEpoch`-aware, stops cleanly on 404/deleted session).
- Normalizers: full status (`RUNNING`/`ACTION`/`ERROR`/`IDLE`), busy detection (`status RUNNING`, non-daemon `runningTasks`, running subagents), pending interaction + `canProceed` extraction, raw markdown preserved in `gateway-client` (keep link-stripping in `mgy-cli` only), age/display helpers.
- Tests for session filtering/sorting (`rootConversationId` subagents, `ACTION`/`ERROR` status, `cascadeId !== trajectoryId`), bidirectional cwd matching, canonical model resolution, slash item case preservation & distinct `X-Client-Message-Id`, queue decisions, optionless interaction + `substepIndex` dedup + `canProceed`, WS frame unmasking + `wss://` URL handling + `ticket=` redaction, `historyEpoch` poll reset + 404 stop-on-delete.

## `mgy-cli` requirements

Preserve all current functionality and include these correctness fixes during refactor:

- Options: `--attach/-a`, `--continue/-c`, `--new/-n`, `--list/-l`, `--model/-m`, `--dir`, `--history`, `--auto-approve`, `--gateway`, `--no-color`, `--help`.
- Commands: `/help`, `/new [prompt]`, `/list`, `/attach <id|#|title>`, `/history [N]`, `/status`, `/stop`, `/model [query]`, `/quit`.
- Multi-line `\` continuation; queued sends while busy; streaming via WS or polling; approval/question prompts; auto-approve permission types; EPIPE-safe; Herdr reporting source/agent `mgy-cli`, persisted seq, resume argv `mgy-cli --attach <id>`, release on exit.
- Convert to Node ESM (`"type": "module"`); validate `--model` against `/gateway/models` before sending; keep model ID and display name separate.
- Serialize Herdr socket writes in a promise chain (matching `herdr-agent-state.js`), remove uncancelled 120ms `setTimeout`, `await releaseHerdr()` before exit on `/quit`, `rl.close`, `SIGTERM`, `SIGHUP`; initialize `herdr-seq` lazily with atomic rename (never on `--list`); include explicit `--gateway`/`--dir` in `resume_argv` when non-default; align request ID prefix to `mgy-cli`.
- Handle optionless `run_command`/`approval` cards; surface `ACTION`/`ERROR` statuses in `--list` and `canProceed` banners; preserve canonical slash command case; use distinct client-message IDs for slash `/new`; fix RFC 6455 unmask + `wss://` + URL redaction in shared client.
- `~/.local/bin/mgy-cli` symlink must keep resolving to the repo executable and work under plain `node`.

## `opencode-mgy-tui` requirements

**Server part**
- Server plugin id e.g. `mgy.tui.server`; option `gatewayUrl` (fallback `MGY_URL` / localhost default).
- RPC id `mgy` methods (define JSON Schema input/output in `rpc.ts` as `Rpc.PortableDefinition` with typed `errors` and strict schemas):
  - status
  - sessions list (`workspaceDir?`, `includeArchived?`, `query?`)
  - session messages/history (`cascadeId`, `limit`, `offset?`, `afterOffset?`)
  - session create (`workspaceDir` required/defaulting to `ctx.location.directory`, `prompt`, `model?`)
  - send message (text, slash command, model override, delivery strategy/queue)
  - submit interaction
  - proceed (`cascadeId`, `proceedArtifactUri?`)
  - stop
  - session delete (`cascadeId`)
  - watch / heartbeat / unwatch (`clientId`, `cascadeId`) for ref-counted live updates
  - models list
  - slash commands list
- RPC events (every session event MUST include `cascadeId` and `historyEpoch` where applicable): `session.updated` (stripped of `cascadeConfig`/`cascadeConfigRaw`), `approval.pending`, `approval.cleared`, `session.deleted`, `gateway.status`, `session.error`.
- Live updates (shared-server safe): use ref-counted per-`cascadeId` watchers backed by `watch`/`heartbeat`/`unwatch` with a **30s lease TTL** (TUI heartbeats every 10s) so crashed/closed TUIs never leak pollers on OpenCode's shared background server. Prefer WS `/gateway/cascade/stream` with adaptive polling fallback (750ms active / 3–5s idle), stop immediately on 404/deleted, dispose all watchers + `registration.dispose()` on server plugin cleanup/reload.
- All workspace identity from `ctx.location.directory` / explicit RPC `workspaceDir`; never `process.cwd()`. Canonicalize via realpath; reject outside allowed roots with clear error.
- Gateway offline/upstream unhealthy handled cleanly via RPC error shapes.

**TUI part**
- TUI plugin id distinct (e.g. `mgy.tui`). `/mgy` command + keymap layer/mode opens full-screen route.
- Sidebar slot `sidebar.content` showing gateway state/current session count; optional `home.footer.status`. Back slots with a single throttled/cached status signal (15–30s or event-driven); never open a per-slot poller.
- Session browser:
  - recent sessions with title, workspace/branch, status badge (`RUNNING`/`ACTION`/`ERROR`/`IDLE` + unread indicator), steps, age (show `model` only if already cached — never N+1 fetch messages per row);
  - cwd/all filter using `context.location?.directory ?? context.data.location.default().directory`, title/id search;
  - new in active OpenCode directory (showing workspace path and clear allowed-roots error if rejected), attach/resume, delete (with confirmation), copy `mgy-cli --attach <id>`, refresh;
  - **Multi-pane storage isolation:** `context.storage.store` is live-synced across all running TUI instances — key `lastSessionByDir`, `draftBySession`, `newDraftByDir`, and `filterModeByDir` by canonical workspace/session ID; persist `defaultNewSessionModel` (applied only to new sessions, validated against `/gateway/models`); keep active pane `cascadeId`/search/scroll/modal state in `context.storage.memory` or local signals.
- Chat view:
  - header: title, workspace, model (active session model vs explicit override), status, steps, `contextMeter`, `activePlan`, queued-message indicator, `canProceed` banner;
  - transcript: markdown rendering with `SyntaxStyle` owned by `context.renderer.nativeScene` (cleaned up via `context.renderer.idle().then(() => style.destroy())` on unmount/theme change), raw markdown preserved, user/agent messages (including placeholders for `imageUrls` and `slashCommands` badges), server `queuedMessages`, concise tools/thinking/error/subagent summaries;
  - live streaming append/diff, auto-follow with manual scroll pause; history window + `/history N`.
- Composer:
  - multiline input; Enter sends, modifier-newline; queued send (`WHEN_IDLE`) while running; reflect server `queuedMessages` from iOS/other clients;
  - slash command completion from mgy list; keep local route actions on keybindings/palette or distinct escape (`//cmd`) so agy slash commands (`/plan`, etc.) pass through;
  - model picker: `defaultNewSessionModel` for new sessions; explicit per-session override only when user chooses one; never auto-send persisted model on attached sessions.
- Approval/question overlay:
  - card shows title/description/target/args/options/write-in/skip; optionless cards supported;
  - multi-select + sequential multi-question; plan `canProceed` banner/action;
  - submit via RPC interaction; errors shown; optimistic clear only after success; auto-dismiss with toast on `approval.cleared` (e.g. answered on iOS);
- Controls: `/stop` via `ForceStopCascadeTree` + state refresh; reconnect/offline states; toasts/retry; cleanup on dispose.
- Keymap & events: push dedicated mode `context.keymap.mode.push("mgy")` on route mount (pop on unmount), disable single-key shortcuts while composer/dialog/overlay active; filter all RPC events by `event.location?.directory` and active `cascadeId`; never emit raw OSC terminal escapes from plugin.
- Theme/UX: use `context.theme` tokens only, no hardcoded light/dark palettes; responsive down to narrow widths; keyboard/mouse usable; accessible labels; no clipping/overlap; no private host renderables.
- Keep existing `mgy-cli` and existing OpenCode plugins unaffected.

## Verification

- `bun test` for gateway-client, CLI helpers, plugin server helpers/normalizers:
  - gateway-client: `GetAllCascadeTrajectories` normalization (`ACTION`/`ERROR`/`RUNNING`/`IDLE`, `cascadeId !== trajectoryId`, `rootConversationId` subagent filtering, multi-workspace + bidirectional `cwdMatches`); slash item building (canonical case, distinct `X-Client-Message-Id`); model ID/name separation and no override leak on attached session; interaction payload variants (all 8 types + empty-`options` `run_command` + `substepIndex` dedup + `canProceed`); WS unmasking/`wss://`/URL redaction; `historyEpoch` reset + 404 stop.
  - opencode-mgy-tui server: ref-counted `watch`/`heartbeat`/`unwatch`, lease TTL expiry, `cascadeConfigRaw` stripping, dispose cleanup.
  - mgy-cli: Herdr serialized seq, awaited `pane.release_agent`, `resume_argv` with `--gateway`/`--dir`, lazy atomic `herdr-seq`.
- Build/Node checks:
  - `bun run --cwd packages/opencode-mgy-tui tui` succeeds; output `tui.js` has zero `jsxDEV`/`jsx-runtime`.
  - `node --check packages/mgy-cli/bin/mgy-cli` passes under Node; `~/.local/bin/mgy-cli --list`; piped `/status` + `/quit` attach test against `ad754a56-948d-46e5-80c8-d2d15b14b584`; prefix attach + `--history 2`.
  - Symlink test: `readlink ~/.local/bin/mgy-cli` points into repo; executable works.
- Multigravity iOS E2E compatibility matrix against live `127.0.0.1:58900`:
  - TUI → iOS visibility: create session in `/mgy` (and via `/plan` slash command) → appears in `GetAllCascadeTrajectories` with canonical `file://` `workspaceUri`, no shadow `ses_...` ID, visible/readable in iOS app.
  - iOS → TUI interoperability: send/queue from iOS or `mgy-cli` while `/mgy` attached → live streaming update + `queuedMessages`, no model hijacking on reply.
  - Cross-client approval/proceed: approval card answered on other client auto-dismisses TUI overlay via `approval.cleared`; `canProceed: true` / `resolvedStatus: "ACTION"` renders Proceed state not IDLE.
  - Delete on other client: `DeleteCascadeTrajectory` while `/mgy` watching → server stops polling cleanly, TUI clears stale `lastSessionByDir` and shows session deleted.
- OpenCode multi-pane & Herdr matrix (scratch panes only; parse pane IDs from `herdr pane split` JSON, never trust stale `HERDR_PANE_ID`):
  - Plugin load & `/reload`: both server and TUI halves load via symlink, no duplicate registration; existing plugins (`herdr.opencode`, `opencode.file-viewer`, `agent-tasks-kanban`, etc.) still active; `/reload` succeeds without duplicate watchers or leaked `SyntaxStyle`.
  - Two concurrent OpenCode panes (Repo A & Repo B): drafts, active session, and streamed RPC events never cross-talk; `session.create` uses each pane's own `context.location.directory`.
  - Abrupt pane close: kill scratch OpenCode TUI while `/mgy` attached → shared OpenCode server reaps watcher after 30s lease.
  - `mgy-cli` Herdr lifecycle: run `mgy-cli` in scratch Herdr pane → `herdr agent get <pane-id>` reports `agent: "mgy-cli"`, transitions `idle → working → blocked → idle`, valid `resume_argv`, clean release on `/quit` (no stale state).
  - OpenCode `/mgy` non-interference: entering/exiting `/mgy` inside an OpenCode Herdr pane never injects competing `pane.report_agent` sources, leaves `herdr:opencode` working on native sessions, and auto-reattaches `lastSessionByDir` on reopening `/mgy`.
- `opencode plugin list` includes plugin; `/reload` succeeds; `/mgy` route opens in TUI.
- Scratch OpenCode/Herdr pane smoke: list → new → send `Reply with exactly: OK` → streaming transcript → approval card if encountered → `/stop` → resume existing session. Clean up throwaway sessions with `DeleteCascadeTrajectory`; close only panes you created; do not kill main Herdr server.
- `mgy status` still connected; `mgy-cli` Herdr reporting still works; no secrets/tokens in logs or repo.
- Update `README.md`, `packages/*/README.md`, `docs/agents/handoff.md`, `docs/agents/decisions.md`.
- Commit logical changes and push `main` to `origin` (`git@github.com:eddy-lau/mgy-toolkit.git`); verify clean status.

## Constraints

- Do not print/commit tokens, CSRF tokens, OAuth data, env secrets, logs, or runtime state.
- Do not modify `~/.multigravity/.env` allowed-roots setting; avoid unnecessary `mgy service restart` (restart changes managed CLI port; re-check `mgy status` if needed).
- Do not modify unrelated repos/files. If `DevMachineSetup` needs a docs pointer, keep it minimal and commit only intended changes.
- Report changed files, commits, verification results, and any limitations in the final response.
