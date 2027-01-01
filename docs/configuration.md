[← Back to Documentation](README.md) · [README](../README.md)

# Configuration, Permissions & Runtime State

All plugin options default conservatively for strict compliance, interactive approvals, and minimal overhead.

---

## Plugin Options (`opencode.json`)

After installing the latest [stable release](https://github.com/eddy-lau/opencode-agy-plugin/releases/latest) via `install.sh` or `opencode plugin add github:eddy-lau/opencode-agy-plugin#v1.0.0`, configure options by upgrading the entry in `~/.config/opencode/opencode.json` to OpenCode V2's `{ "package", "options" }` form (keeping the installed release tag):

```json
{
  "plugins": [
    {
      "package": "github:eddy-lau/opencode-agy-plugin#v1.0.0",
      "options": {
        "agyBin": "/usr/local/bin/agy",
        "sandbox": false,
        "dangerouslySkipPermissions": false,
        "addDirs": ["../shared-types"],
        "agent": null,
        "logFile": null,
        "disableTelemetry": false,
        "forwardMcpServers": false,
        "processPerSession": false
      }
    }
  ]
}
```

### Full Option Reference

| Option | Type | Default | Description |
|---|---|---|---|
| `agyBin` | `string` | auto-detected | Explicit path to the `agy` binary (otherwise auto-resolved from `PATH` / standard install locations). |
| `sandbox` | `boolean` | `false` | Pass `--sandbox` to `agy acp`. |
| `dangerouslySkipPermissions` | `boolean` | `false` | **Strictly opt-in.** Pass Google's official `--dangerously-skip-permissions` flag to `agy acp` at startup. |
| `addDirs` | `string[]` | `[]` | Extra workspace directories passed via `--add-dir` and official ACP `additionalDirectories` (canonicalized via realpath). |
| `agent` | `string` | unset | Pass `--agent <name>` to `agy acp`. |
| `logFile` | `string` | unset | Pass `--log-file <path>` to `agy acp`. |
| `disableTelemetry` | `boolean` | `false` | Pass `--disable-telemetry` to `agy acp`. |
| `forwardMcpServers` | `boolean` | `false` | **Strictly opt-in.** Read enabled OpenCode local (`stdio`) and remote (`http`) MCP servers via read-only `ctx.mcp.transform` and forward them to `agy acp` via official ACP `mcpServers`. |
| `processPerSession` | `boolean` | `false` | Spawn a dedicated `agy acp` subprocess per session instead of sharing one subprocess per workspace. |
| `sessionMapPath` | `string` | `~/.config/opencode-agy-plugin/sessions.json` | Override the path where OpenCode `ses_...` ↔ Antigravity `cascadeId` bindings are stored. |

---

## Permission Model & Safety

### Strictly Interactive by Default

`opencode-agy-plugin` performs **zero client-side auto-approval**. Every `session/request_permission` and `elicitation/create` request from `agy acp` is routed interactively into OpenCode's native `question` UI:

1. **`Yes, run command`** (or corresponding action label) — approves this single tool call (`allow_once`).
2. **`Yes, and always allow <rule> (Persist to settings.json)`** *(when a clean rule can be derived)* — atomically persists the allow rule into `~/.gemini/antigravity-cli/settings.json` (`permissions.allow`) and schedules an idle `agy acp` reload so Antigravity's own policy engine enforces it going forward.
3. **`⚠ Dangerously skip permissions`** *(when not already active or queued)* — immediately cancels the old interactive turn, restarts `agy acp` with Google's official `--dangerously-skip-permissions` flag, fast-resumes the conversation (`session/resume`), and continues automatically inside the same turn so remaining commands run with zero further prompts (falls back to approve-once + idle restart only if another concurrent session on the same subprocess is actively running; zero client-side auto-approval).
4. **`No, cancel`** — denies the call (`deny`).
5. **`Type your own answer`** — denies the blocked call, waits for the terminal tool unlock, and steers `agy` with your written instruction via `session/prompt`.
6. **`Esc`** — dismisses the dialog and replies `outcome: "cancelled"` cleanly to `agy acp`.

If a permission dialog is dismissed or missed, a resilient warning banner appears in `session.composer.top` and `/agy-approve` reopens the pending interaction anytime.

### Managing Saved Rules (`/agy-permissions`)

Run `/agy-permissions` to view all `allow`, `deny`, and `ask` rules persisted in `~/.gemini/antigravity-cli/settings.json` and remove any rule interactively (with automatic idle `agy acp` reload).

### Opt-In `--dangerously-skip-permissions`

If you intentionally want unattended execution (equivalent to running `agy --dangerously-skip-permissions` in the terminal), you can opt in via:
- Permission modal choice: select **`⚠ Dangerously skip permissions`** right inside the interactive approval prompt (or `/agy-approve`) to restart `agy acp` with `--dangerously-skip-permissions` immediately, fast-resume the conversation, and continue inside the same turn with zero further prompts (falling back to deferred idle restart only if another concurrent session on the shared subprocess is busy; zero client-side auto-approval).
- Runtime command: `/agy dangerously-skip-permissions` (restarts the single `agy acp` subprocess in place with official `--dangerously-skip-permissions` when idle; refuses with `409 busy` if a turn is active).
- Startup option: `"dangerouslySkipPermissions": true` in `opencode.json`.

While active:
- The sidebar shows `⚠ skip-perms (click to restore)` (hidden during normal mode to prevent accidental clicks).
- The footer shows `· !skip:<id>` (or `· !skip` while running).
- Run `/agy dangerously-skip-permissions off` or click the sidebar badge to restore normal interactive permissions cleanly in place.

> [!NOTE]
> Even with `--dangerously-skip-permissions` enabled, permission bypass is owned 100% by Google's official `agy` binary — the plugin itself never fabricates permission approvals. See [Ecosystem & Compliance Analysis](ecosystem-and-compliance.md) for the full compliance rationale.

---

## Opt-In MCP Server Forwarding (`forwardMcpServers`)

By default (`forwardMcpServers: false`), OpenCode MCP servers are not forwarded to `agy acp`, so `agy` uses only its own native tools and Antigravity MCP configuration.

When you explicitly set `"forwardMcpServers": true`:
- The plugin inspects OpenCode's enabled local (`stdio`) and remote (`http`) MCP server configurations via OpenCode's read-only `ctx.mcp.transform` hook (`src/mcp.ts`).
- Enabled servers are passed to `agy acp` using the standard ACP `mcpServers` field on `session/new` / `session/resume` / `session/load`.
- Environment variables and HTTP headers on forwarded MCP servers are automatically redacted in `/agy-traffic` logs.
- `agy`'s own native tools remain completely untouched (no tool stripping or OpenCode tool-hijacking bridge).

---

## Runtime State & Multi-Workspace Isolation

All runtime state lives outside any project repository:

| Path | Purpose |
|---|---|
| `~/.config/opencode-agy-plugin/sessions.json` | Atomic, durable OpenCode `ses_...` ↔ Antigravity `cascadeId` bindings, active mode, and workspace metadata. |
| `~/.gemini/antigravity-cli/` | Native Antigravity CLI conversations, `settings.json` permission rules, and `brain/<cascadeId>/` artifacts. |

Every TUI RPC call passes an explicit `{ location }` workspace target so OpenCode's shared background server routes calls and events to the exact workspace pane with zero cross-workspace leakage.
