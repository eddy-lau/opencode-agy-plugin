# `@mgy-toolkit/gateway-client`

Shared pure-ESM Multigravity (`mgy`) gateway client loadable directly by Node 20+ (`packages/mgy-cli`) and Bun (`packages/opencode-mgy-tui`) with zero runtime dependencies and zero `Bun.*` APIs.

## Capabilities

- Base URL resolution (`explicit > MGY_URL > MULTIGRAVITY_URL > http://127.0.0.1:58900`) with query-param redaction (`ticket=`, tokens) and typed `auth_required` / `workspace_not_allowed` / `not_found` / `unreachable` errors.
- Gateway REST + ConnectRPC helpers (`/gateway/status`, `GetAllCascadeTrajectories`, `/gateway/cascade/messages`, `/gateway/cascade/new`, `SendUserCascadeMessage`, `/gateway/cascade/interaction`, plan `proceedPlan` / `dismissProceed`, `ForceStopCascadeTree`, `/gateway/cascade/task/stop`, `DeleteCascadeTrajectory`, `/gateway/models`, `/gateway/slash-commands`).
- Session and message normalizers preserving opaque `cascadeId` vs `trajectoryId`, `RUNNING`/`ACTION`/`ERROR`/`IDLE` statuses, `canProceed`, optionless & `substepIndex` interactions, raw markdown, and `accountEmail`-free model lists.
- RFC 6455 WebSocket client (`ws://` via `node:net`, `wss://` via `node:tls`) with explicit `Origin` header, unmasking fix, and `historyEpoch`-aware stream + adaptive-polling watcher that stops cleanly on 404.
