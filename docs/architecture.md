[← Back to Documentation](README.md) · [README](../README.md)

# Architecture, ACP Client & Troubleshooting

## System Architecture

`opencode-agy-plugin` is split into three clean layers with a strict UI-only boundary:

```mermaid
flowchart LR
    subgraph TUI["OpenCode TUI (tui.js · SolidJS)"]
        Native["Built-in Session View<br/>Sidebar · Footer · Question Modal"]
        Panels["Unified session.panel<br/>ArtifactPane · TrafficPane"]
        FV["opencode-file-viewer<br/>(Optional, auto-detected)"]
    end

    subgraph Server["OpenCode V2 Server Plugin (src/index.ts)"]
        Bridge["AI SDK v3 UI Bridge<br/>(agy/* · tools: false)"]
        RPC["AgyRpc (id: 'agy')<br/>Sessions · Modes · Auth · Artifacts"]
        Interact["Interactive Approval Router<br/>(zero auto-approval)"]
    end

    subgraph ACP["Pure-ESM ACP Client (src/acp/)"]
        Client["client.js · acp-state.js<br/>acp-transport.js · normalize.js"]
    end

    AGY["Official Antigravity CLI<br/>agy acp (stdio JSON-RPC 2.0)"]

    Native <-->|"AgyRpc ({ location })"| RPC
    Native <-->|"AI SDK v3 Stream"| Bridge
    Panels <-->|"artifactsList / traffic"| RPC
    Panels -.->|"fileviewer.view"| FV
    Bridge <--> Client
    RPC <--> Client
    Interact <--> Client
    Client <-->|"stdin / stdout JSON-RPC"| AGY
```

### Layer Breakdown

1. **Pure-ESM ACP Transport (`src/acp/`)**: Zero-dependency JSON-RPC 2.0 over `stdio` client loadable directly by **Node 20+** and **Bun** (zero `Bun.*` APIs). Manages the owned `agy acp` subprocess (cleaned up on plugin dispose), strips `HERDR_*` env vars from child processes (`sanitizeAcpChildEnv`), maintains live session state (`acp-state.js`), formats inline unified diffs (`formatUnifiedDiff`), and parses official `agy models`, `agy usage --json`, and `agy conversations clean --yes <id>`.
2. **Server Plugin (`index.ts` → `src/index.ts`, `agy.tui.server`)**:
   - Registers an in-process AI SDK v3 UI-bridge provider (`aisdk:opencode-agy-plugin`, `provider: "agy"`, `capabilities: { tools: false, input: ["text", "image", "audio", "pdf"] }`).
   - Uses a process-wide live-SDK registry proxy (`globalThis[Symbol.for("opencode-agy-plugin:live-sdk-registry:v1")]`) so cached OpenCode `LanguageModelV3` handles seamlessly route to the live plugin instance across `/reload`.
   - Exposes the typed `AgyRpc` contract (`src/rpc.ts`, `id: "agy"`), read-only brain artifact scanner (`src/artifacts.ts`), atomic `settings.json` rule helpers (`src/permissions.ts`), read-only opt-in MCP converter (`src/mcp.ts`), redacted traffic store (`src/traffic.ts`), and durable `SessionMap` (`src/session-map.ts`).
3. **TUI Plugin (`src/tui.tsx` → precompiled `tui.js`, `agy.tui`)**:
   - Compiled with `@opentui/solid`'s Babel Solid transform via `bun run tui` (zero `jsxDEV`, zero `jsx-runtime`, zero runtime `src/acp/` imports).
   - Claims a single unified `<Switch>` `session.panel` slot hosting both `ArtifactPane.tsx` and `TrafficPane.tsx`, plus native sidebar/footer/composer slots (`StatusSlots.tsx`, `PendingActionSlot.tsx`).
   - Auto-detects `opencode-file-viewer` at runtime via `context.keymap.commands()` (`fileviewer.view`) with zero hard coupling.

---

## Strict UI-Only Compliance Boundary

To remain strictly compliant with Google Antigravity's Terms of Service and match official ACP IDE clients (Zed, JetBrains, Android Studio, Xcode) on the wire:

- **Zero prompt or tool hijacking:** Registers `agy/*` with `capabilities: { tools: false }`, clears `event.system.length = 0` and `event.tools = {}` in the `context` hook, and drops synthetic `<system-reminder>`-only turns.
- **No raw inference or external loops:** Explicitly rejects direct/unannotated `doGenerate()` calls and OpenCode child subagent (`parentID` without `fork`) calls.
- **Minimal client capabilities:** Advertises only `clientCapabilities: { elicitation: { form: {} } }` — intentionally omitting `fs` and `terminal` so file and shell execution stay 100% inside `agy`.
- **Read-only compaction:** OpenCode's `compaction` hook only syncs `agy`'s live `contextMeter` token display (`buildReadOnlyCompactionResult`) and never autonomously triggers `/compact`.
- **Zero client-side auto-approval:** Every permission and elicitation prompt requires explicit user interaction.

See [Ecosystem & Compliance Analysis](ecosystem-and-compliance.md) for the complete policy analysis and comparison matrix.

---

## Key Runtime Mechanics

### Fast Session Resume & Native History Import
- Reattaching a conversation uses fast ACP `session/resume` first, falling back to `session/load` (`-32601`) only if unsupported, avoiding redundant history replays.
- When opening an existing `agy` conversation via `/agy`, prior turns (user prompts, assistant reasoning, tool calls, replies, and real context token counts) are imported natively into OpenCode via `context.client.experimental.session.import` (`src/ui/history-import.ts`), with an automatic zero-LLM Markdown recap fallback (`x-agy-replay`) if native import is unavailable.

### Multimodal Prompt Forwarding
- Pasted/attached images, audio, PDFs, embedded text/binary resources, and resource links are converted by `extractUserPromptPayload` into official ACP `ContentBlock`s, enforcing ACP's **20 MiB per-block** and **30 MiB total** limits.
- Base64 payloads are automatically redacted in `/agy-traffic`.

### Tool Rendering & Inline Unified Diffs
- ACP `tool_call` and `tool_call_update` payloads (including inline file diffs and `content`/`rawOutput`) are formatted with pure-ESM `formatUnifiedDiff` and mapped directly onto OpenCode's native built-in tool widgets (`read`, `edit`, `shell`, `grep`, `webfetch`, `todowrite`, `subagent`).

### Elicitation Forms & Paired Write-In Collapse
- Typed JSON-Schema `elicitation/create` prompts map cleanly onto OpenCode's native `question` modal, including multi-select `type: "array"` fields (`items.anyOf`/`oneOf`/`enum`) and automatic collapse of paired optional `*_other` write-in fields into OpenCode's native `Type your own answer` input.

---

## Using `src/acp/` Standalone (Node 20+ & Bun)

The `./acp` export is a pure-ESM, zero-dependency official `agy acp` stdio client that can be imported outside OpenCode in Node 20+ or Bun:

```js
import { createAcpClient } from "opencode-agy-plugin/acp"

const client = createAcpClient({
  workspaceDir: process.cwd(),
})

try {
  const status = await client.getStatus()
  console.log("Connected:", status.gateway?.version)

  const models = await client.listModels()
  console.log("Models:", models.map((m) => m.id))
} finally {
  await client.close()
}
```

TypeScript declarations are exported via `src/acp/index.d.ts`.

---

## Troubleshooting & FAQ

### `agy` binary not found / Gateway offline
- Verify `agy --version` works in your shell.
- If `agy` is installed in a non-standard directory not present in OpenCode's background service `PATH`, set `"agyBin": "/absolute/path/to/agy"` in your `opencode.json` plugin options.

### Authentication required / expired session
- Run `/agy-login` directly inside OpenCode (supports `oauth-personal`, `gemini-api-key`, and `agent-platform`), or run `agy acp --login` in your terminal.

### Plugin not showing up or duplicate commands after local install
- Never both symlink into `~/.config/opencode/plugins/opencode-agy-plugin` **and** list the plugin in `opencode.json`. Use one method only, then run `opencode service restart` or `/reload`.

### Inspecting raw protocol frames
- Run `/agy-traffic` (or click `/agy-traffic` in the sidebar) to view live redacted `acp` JSON-RPC frames and `aisdk` stream events with direction badges (`aisdk → acp`, `aisdk ← acp`, `oc → aisdk`, `oc ← aisdk`).

### Herdr pane stays `blocked` after OpenCode server restart
- Herdr's managed `herdr-tui-session.js` (v13) keeps a `blockerChanges` latch driven by ephemeral form events. If an OpenCode server restart drops a `form.replied`/`form.cancelled` event, refreshing the Herdr session clears it. See [Known Upstream Herdr Caveat](ecosystem-and-compliance.md#known-upstream-herdr-caveat).

### Rebuilding after editing TUI code (Contributors)
- Always run `bun run tui` after editing `src/tui.tsx` or `src/ui/*` so the Solid-precompiled `tui.js` stays up to date, and verify with `bun test` and `bun run typecheck`.
