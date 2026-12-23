[← Back to Documentation](README.md) · [README](../README.md)

# Ecosystem Landscape & Compliance Analysis

> Last updated: 2026-12-23
>
> *Disclaimer: This document is a technical assessment against Google Antigravity's published Terms of Service, FAQ, and Agent Client Protocol (ACP) documentation as of December 2026. It is not formal legal advice.*

## Summary

Several open-source projects integrate Google Antigravity (`agy`) with OpenCode or expose `agy acp` in terminal/editor UIs. However, **`opencode-agy-plugin`** occupies a distinct position among OpenCode plugins:

- It is the only researched OpenCode plugin that delivers an interactive **`agy` experience inside OpenCode's native session TUI** while maintaining a **strict thin-ACP-UI boundary** (matching official ACP editor clients like Zed and JetBrains on the wire).
- The only other strictly compliant OpenCode plugin identified (`chigarow/antigravity-for-opencode`) uses a different architecture: invoking `agy` in headless mode (`agy -p`) as a whole-task sub-agent tool.

---

## Compliance Criteria (Google Antigravity Policy)

Under Google Antigravity's published Terms of Service, FAQ, and ACP documentation, strict compliance rests on three requirements:

1. **Unmodified official binary & interface only**
   - Drive the unmodified `agy` CLI exclusively through officially documented interfaces (`agy acp` over stdio JSON-RPC, or `agy -p` headless mode).
   - Never extract, read, store, or reuse consumer Google OAuth tokens outside the official `agy` runtime.
   - Never call undocumented internal RPCs/endpoints, patch binaries, or pool/rotate multiple accounts.
2. **Antigravity remains the core agent harness**
   - `agy` must retain ownership of its own sign-in, system prompt, native tools, session history, approvals, and context compaction.
   - Never strip `agy`'s native tools (e.g., `enabledTools: []`) or redirect tool execution back to an outer harness.
3. **No raw-model proxying or outer-harness hijacking**
   - Never repurpose `agy` as a raw LLM inference backend, OpenAI-compatible proxy, or turn-by-turn model provider for an external agent loop.
   - Never wrap `agy acp` in an outer harness that injects its own system instructions, serialized external tool schemas, replayed conversation history, or automated orchestration loops.

---

## Project Comparison Matrix

| Project | Category | Transport & Auth | Tool & Loop Ownership | Compliance Posture |
|---|---|---|---|---|
| **`opencode-agy-plugin`** *(this repo)* | OpenCode V2 server + TUI plugin | Official `agy acp` over stdio; auth stays in `agy` | **Antigravity (`agy`)** owns 100% of tools, prompts, history, approvals, compaction | **Strictly compliant** |
| **Zed / JetBrains / Android Studio / Xcode** | Official IDE ACP clients | Official `agy acp` over stdio | **Antigravity (`agy`)** | **Strictly compliant** |
| **[formulahendry/vscode-acp](https://github.com/formulahendry/vscode-acp)**, **[formulahendry/acp-ui](https://github.com/formulahendry/acp-ui)**, **[lsaether/acp-tui](https://github.com/lsaether/acp-tui)** | Generic thin ACP editor/desktop/TUI clients | Official `agy acp` over stdio | **Antigravity (`agy`)** | **Strictly compliant** |
| **[jswysnemc/agy-tui](https://github.com/jswysnemc/agy-tui)** | Standalone Rust TUI for `agy acp` | Official `agy acp` over stdio | **Antigravity (`agy`)** *(core TUI mode)* | **Strictly compliant** *(caveat on optional orchestration/bridges)* |
| **[chigarow/antigravity-for-opencode](https://github.com/chigarow/antigravity-for-opencode)** (`opencode-agy`) | OpenCode sub-agent plugin | Official headless `agy` CLI subprocess (`agy -p`) | **OpenCode** is main agent; delegates self-contained tasks to unmodified `agy` | **Compliant** *(under headless/sub-agent safe harbor)* |
| **[NeuralNomadsAI/opencode-agy-agent](https://github.com/NeuralNomadsAI/opencode-agy-agent)** | OpenCode ACP provider plugin | Official `agy acp --agent opencode`; auth stays in `agy` | **OpenCode** owns tools via local MCP bridge (`opencode-bridge`) + `Tool Permission = strict` | **Gray area / fails strict boundary** |
| **[anthonyhaussman/opencode-agy-auth](https://github.com/anthonyhaussman/opencode-agy-auth)** (`google-agy-acp`) | OpenCode auth/ACP provider plugin | Local `agy acp` provider | OpenCode provider/MCP-bridge orientation | **Gray area / fails strict boundary** |
| **[NoeFabris/opencode-antigravity-auth](https://github.com/NoeFabris/opencode-antigravity-auth)**, **[rahularya01/opencode-antigravity](https://github.com/rahularya01/opencode-antigravity)**, **[andyvandaric/opencode-ag-auth](https://github.com/andyvandaric/opencode-ag-auth)** | Unofficial direct-OAuth OpenCode providers | Bypasses `agy`; direct OAuth + internal endpoints (some add multi-account rotation) | **OpenCode** (uses Antigravity as raw model proxy) | **Non-compliant (prohibited)** |
| **[YulenJade/opencode-for-antigravity](https://github.com/YulenJade/opencode-for-antigravity)** | Reverse orchestrator | Antigravity delegates to local OpenCode CLI | **Antigravity** remains primary harness | **Outside scope** *(reverse direction)* |
| **`opencode-cli-enforcer`** | OpenCode V2 provider plugin | `@anthropic-ai/claude-agent-sdk` (Claude Code) | OpenCode + Claude Code SDK | **Outside scope** *(Anthropic, not Antigravity)* |

---

## Tier-by-Tier Analysis

### 1. Strictly Compliant

#### `opencode-agy-plugin` (This Repository)
Acts strictly as a native OpenCode V2 display and user-input frontend for `agy acp`:
- **Official interfaces only:** `src/acp/` is a pure-ESM zero-dependency JSON-RPC 2.0 client over `stdio` driving unmodified `agy acp` (advertising only `clientCapabilities.elicitation.form` — intentionally omitting `fs` and `terminal`; using standard ACP `session/new`, `session/resume`, `session/load`, `session/fork`, `session/close`, `session/set_config_option`, `additionalDirectories`, `authenticate`/`logout`, and strictly opt-in `mcpServers`), plus official `agy models`, `agy usage --json`, and `agy conversations clean --yes <id>`. Opt-in `forwardMcpServers` (default `false`) passes user-configured stdio/HTTP MCP servers directly to `agy` via the standard ACP `mcpServers` field without altering `agy`'s native tools or creating an OpenCode tool-hijacking bridge.
- **Zero prompt/tool hijacking:** Registers `agy/*` with `capabilities: { tools: false, input: ["text", "image", "audio", "pdf"] }` (`src/index.ts`), clears `event.system.length = 0` and `event.tools = {}` in the `context` hook, and drops synthetic `<system-reminder>`-only turns (`src/provider.ts`).
- **No raw inference or external loops:** Explicitly rejects direct/unannotated `doGenerate()` calls and OpenCode child subagent (`parentID` without `fork`) loops (`src/provider.ts`).
- **Read-only compaction & strictly interactive approvals:** OpenCode's `compaction` hook performs only a read-only `contextMeter` sync (`buildReadOnlyCompactionResult`) and never autonomously sends `/compact`. All `session/request_permission` and `elicitation/create` prompts route interactively to the user (`src/interactions.ts`, `src/tui.tsx`) with **zero client-side auto-approval** — intercepting `session/request_permission` to silently reply `allow` without prompting would spoof human consent and move policy authority out of `agy`. Users who want fewer prompts stay 100% compliant by using `agy`'s own built-in policy controls: official ACP modes (`accept-edits` / `auto`), persisted `~/.gemini/antigravity-cli/settings.json` allow rules (managed via `/agy-permissions`), or explicitly opting in to Google's official `--dangerously-skip-permissions` flag (`/agy dangerously-skip-permissions` or `dangerouslySkipPermissions: true`).

#### Official & Generic Thin ACP Clients
- **Zed, JetBrains IDEs, Android Studio, Xcode** (first-class ACP Registry integrations) and generic open-source ACP clients (**`formulahendry/vscode-acp`**, **`formulahendry/acp-ui`**, **`lsaether/acp-tui`**) render ACP chat/tool/permission events directly while leaving the entire agent loop inside `agy acp`.

#### `jswysnemc/agy-tui`
- Pure-Rust standalone TUI client built directly on standard `agy acp` with multi-session sidebar switching and zero-config connection.
- **Compliance caveat:** Its core ACP TUI mode follows the same compliant UI-only philosophy as `opencode-agy-plugin`, though optional features such as cross-ACP worker orchestration or a WeChat bridge must be used carefully so they do not introduce automated outer loops or share a single personal subscription across multiple users.

#### `chigarow/antigravity-for-opencode` (`opencode-agy`)
- Spawns the unmodified `agy` CLI in headless mode (`agy -p`) as an isolated sub-agent via an `agy` tool and `/agy` command, with a strict environment allowlist and auth kept inside `agy`.
- **Compliance caveat:** Permitted under Google's documented safe harbor for headless CLI execution and whole-task sub-agent delegation, though heavy automated outer-agent loops can still trigger automated anti-abuse scrutiny in practice.

---

### 2. Gray Area / Fails Strict Boundary

#### `NeuralNomadsAI/opencode-agy-agent` & `anthonyhaussman/opencode-agy-auth` (`google-agy-acp`)
- **What they do right:** Both drive the unmodified local `agy acp` binary and keep Google login/token management isolated inside `agy` (no credential scraping).
- **Where they diverge from strict compliance:** Instead of leaving tool execution and instructions inside `agy`, this architecture spawns `agy acp --agent opencode` alongside a local MCP bridge (`opencode-bridge` on `127.0.0.1`), instructs users to set `agy` Tool Permission to `strict` so **OpenCode owns tool execution**, and extends `agy` with OpenCode's system instructions.
- **Risk:** Even without credential extraction, inverting tool/prompt ownership turns `agy acp` into a model/reasoning backend for OpenCode's outer agent loop — conflicting with Google's explicit prohibition against wrapping `agy acp` in an outer harness that injects custom system prompts or takes over tool loops on consumer OAuth plans.

---

### 3. Clearly Non-Compliant (Prohibited)

#### `NoeFabris/opencode-antigravity-auth`, `rahularya01/opencode-antigravity`, `andyvandaric/opencode-ag-auth`
- Bypass the official `agy` CLI entirely and connect OpenCode directly to Antigravity/Google endpoints using consumer OAuth flows as a native/raw model provider.
- Some forks additionally implement multi-account quota rotation.
- **Risk:** Directly violates Google's prohibitions on reusing consumer OAuth credentials outside the official runtime, operating a raw model proxy, and pooling/rotating accounts — carrying high risk of automated account flags or suspension.

---

### 4. Outside Scope / Different Direction

- **`YulenJade/opencode-for-antigravity`:** Reverses the integration — Antigravity acts as the primary orchestrator delegating tasks to the local OpenCode CLI. Compliant so long as it relies on official Antigravity customization/CLI mechanisms.
- **`opencode-cli-enforcer`:** OpenCode V2 plugin wrapping Claude Code via `@anthropic-ai/claude-agent-sdk` (governed by Anthropic's terms rather than Google Antigravity's).

---

## Key Differentiators of `opencode-agy-plugin`

Beyond strict compliance, `opencode-agy-plugin` combines capabilities not jointly present in other OpenCode plugins:

1. **100% Native OpenCode V2 Session UX (`src/provider.ts`, `src/tui.tsx`):** Forwards multimodal attachments (images, audio, PDFs, embedded resources), streams `agy` thinking, tool calls with inline unified edit diffs and command/tool outputs (mapped to native `read`, `edit`, `shell`, `grep`, `webfetch`, `todowrite`, `subagent` widgets), markdown replies, live context-window usage, live mid-turn steering, clickable sidebar `mode:`/`effort:` controls, and sidebar plan tier + account quota bars directly inside OpenCode's built-in session view (preserving native Herdr tracking).
2. **Native ACP Session, History, Command & Config Parity:** `/agy` attaches/resumes saved `agy` conversations (`session/list`, fast `session/resume` with `session/load` fallback, inline `ctrl+f` Fork / `ctrl+y` Copy cmd / `ctrl+d` Delete actions, and `session.deleted` unbind + `session/close`), importing prior turns natively via `experimental.session.import` (with zero-LLM recap fallback); native `/fork` invokes ACP `session/fork`; live `available_commands_update` reloads all built-in ACP commands and installed skills under `/agy:*`; `Shift+Tab`, `Ctrl+T`, and `/agy-mode` maintain a 1-to-1 bijection with all four official `agy acp` modes (`default`, `accept-edits`, `auto`, `plan`); `/agy-effort` exposes ACP `configOptions` (`thought_level`); and plugin options pass `addDirs`/`additionalDirectories`, `agent`, `logFile`, `disableTelemetry`, and strictly opt-in `forwardMcpServers`.
3. **Interactive Approval Resilience, Auth & Observability:** Routes `session/request_permission` (`Yes`, optional `Persist to settings.json`, `No, cancel`, write-in steering) and `elicitation/create` through OpenCode's native `question` UI with a `session.composer.top` fallback banner + `/agy-approve`, `/agy-permissions` rule manager, `/agy-login` & `/agy-logout` (`authenticate`/`logout`), opt-in official `--dangerously-skip-permissions`, and a live redacted `/agy-traffic` ACP wire inspector.

---

## Herdr Compatibility (Primary Goal)

Making `agy` work cleanly inside a **Herdr** pane is a primary goal of `opencode-agy-plugin`, not an incidental side effect. Herdr's native `antigravity-cli` integration (`herdr:antigravity_cli`, v4) is session-hook-only: its `~/.gemini/config/hooks/herdr-agent-state.sh` reports the Antigravity `conversationId` for pane resume, while lifecycle state depends on Herdr screen detection. Running `agy acp` under OpenCode therefore creates two problems the plugin explicitly resolves:

1. **Pane ownership / split-brain:** Herdr sees the OpenCode process (`agent: "opencode"`), but a child `agy acp` inheriting `HERDR_*` env vars can fire the `antigravity-cli` hook and register a competing `herdr:antigravity_cli` agent source on the same pane.
2. **Reliable OpenCode-native lifecycle:** `agy/*` must run on OpenCode's native built-in session route so OpenCode's own `herdr:opencode` v13 integration tracks `working` / `idle` / `blocked` (approval forms) and the `ses_...` session identity, with no custom route or competing socket report.

How the plugin enforces this:

- **Native OpenCode session route:** `agy/*` is an in-process AI SDK provider (`capabilities: { tools: false }`) rendered in OpenCode's built-in session view. Herdr therefore tracks the pane as `agent: "opencode"`, `source: "herdr:opencode"`, with the OpenCode `ses_...` root session ID and `screen_detection_skipped: true` full-lifecycle hook authority.
- **`HERDR_*` env stripping:** Child `agy` processes (`agy acp`, `agy models`, `agy usage --json`, `agy conversations clean`) receive a shallow copy of the environment with every `HERDR_*` key (case-insensitive) removed via `sanitizeAcpChildEnv`, while `resolveAgyBin` still resolves against the original env. The `agy` child cannot detect Herdr or emit `herdr:antigravity_cli` reports in standalone/local-TUI modes (in shared-service mode the daemon likewise has no `HERDR_*` env).
- **`approval.cleared` form-store re-sync:** On RPC `approval.cleared` (and after `/agy-approve` Path B direct ACP/plan fallback), the TUI invalidates and re-syncs `context.data.session.form` immediately and again after 350ms; stale OpenCode forms are cancelled first when Path B resolves directly. `PendingActionSlot` also invalidates and re-syncs the form cache on `approval.cleared`, keeping OpenCode's form cache and Herdr's `reconcileBlockers()` aligned so permission/question dialogs produce accurate `blocked` → `working`/`idle` transitions.
- **Pane resume continuity:** Durable `ses_...` ↔ Antigravity `cascadeId` bindings in `~/.config/opencode-agy-plugin/sessions.json` let an OpenCode session resumed by Herdr re-attach/resume the corresponding `agy` conversation via fast `session/resume` (falling back to `session/load`, or explicitly reattaching with `/agy`).

### Verification (2026-12-20 / 2026-12-23, Herdr 0.9.5)

- `herdr integration status`: `opencode` current (v13), `antigravity-cli` current (v4).
- Live OpenCode panes running this plugin's `agy/*` sessions report `agent: "opencode"`, `source: "herdr:opencode"`, the matching `ses_...` ID, and `screen_detection_skipped: true`; after approval resolution, panes unblock cleanly to `working`/`idle` and `herdr agent read` succeeds.
- Live `agy acp` child processes inherit no `HERDR_*` environment variables.
- Automated & live checks (2026-12-23): `bun test` **98 pass / 0 fail** (including `sanitizeAcpChildEnv`, `spawnFn`, and default `execFileFn` Herdr-env tests); `bun run typecheck` clean; `tui.js` rebuilt with zero `jsxDEV`, `jsx-runtime`, or runtime `src/acp/` imports; live `agy acp` v1.6.2 and live Herdr OpenCode TUI E2E passes.

### Known Upstream Herdr Caveat

The Herdr-managed `~/.config/opencode/herdr-tui-session.js` (v13) keeps a `blockerChanges` latch driven by ephemeral `form.replied` / `form.cancelled` events. After an OpenCode server restart or dropped ephemeral event, the latch can remain stale and keep a pane `blocked` even after the form is gone; refreshing the Herdr integration/session clears it. `opencode-agy-plugin` mitigates the plugin-side causes above (form re-sync/cancel and env stripping) but intentionally does not modify Herdr's managed file.

---

## Why `opencode-agy-plugin` Stays Focused on `agy` (Multi-Agent ACP Evaluation)

Because ~85% of `src/acp/` and the UI-only bridge are already standard ACP, we evaluated generalizing `opencode-agy-plugin` into a multi-agent ACP host supporting other CLI agents (specifically **OpenAI Codex** via `@zed-industries/codex-acp` and **Anthropic Claude Code** via `@agentclientprotocol/claude-agent-acp`).

**Conclusion:** Generalizing to Codex and Claude is technically straightforward, but delivers **little practical value** once evaluated against OpenCode's native provider support and each vendor's 2026 subscription policies:

| Agent / Subscription | Native OpenCode Subscription Support? | Practical Value of an ACP UI Plugin? |
|---|---|---|
| **Google Antigravity (`agy`)** *(Google AI Pro/Ultra, Workspace Team/PAYG, Enterprise)* | **Partial (limited pilot)** — Dec 2026 30-day pilot for personal `@gmail.com` Ultra only, Gemini-only, separate monthly pool, Gemini API region check (excludes HK/Macau); raw Antigravity OAuth proxies remain prohibited | **High (unique sweet spot).** Thin UI over official `agy acp` is permanent, explicitly permitted, works across all Antigravity plans & regions (including HK/Macau), exposes core Antigravity quota + Claude/Orchestrator models, and preserves native `agy` sessions. |
| **OpenAI Codex** *(ChatGPT Plus/Pro/Business)* | **Yes (built-in native OAuth)** — `/connect` → OpenAI → Sign in with ChatGPT (Codex OAuth) | **Negligible.** OpenAI already permits third-party Codex OAuth in OpenCode against your existing ChatGPT subscription quota; `codex-acp` adds no subscription unlock beyond running Codex CLI's own agent loop (`codex resume`) instead of OpenCode's. |
| **Anthropic Claude** *(Claude Pro/Max)* | **No** — OpenCode removed `opencode-anthropic-auth` due to Anthropic ToS; native OpenCode requires an API key | **Negligible / misleading.** Under Anthropic's 2026 Agent SDK / ACP policy (the same restriction that affected Zed's `claude-agent-acp` integration), third-party ACP clients are also blocked from flat-rate Pro/Max pools and restricted to separate monthly Agent SDK credit caps + pay-as-you-go "extra usage" / API key billing. When paying via API key or Console credits, OpenCode's built-in Anthropic provider is strictly cleaner (full native OpenCode tools, subagents, and skills with zero ACP bridge overhead). |
| **GitHub Copilot / Qwen / Kimi** | **Yes** — native OAuth, OpenCode Go, or vendor coding plans | **None.** Already supported natively in OpenCode. |
| **Google Gemini CLI** (`gemini --acp`) | **No** — consumer OAuth deprecated in OpenCode (API key only) | **Low.** Largely superseded by `agy acp` for Antigravity users. |

### Architectural Takeaway
- **Keep the plugin single-agent (`agy acp`):** Avoiding multi-agent registry, per-vendor `npx` lifecycle, and multi-provider UI complexity keeps `opencode-agy-plugin` lean, fast, and aligned with the one ecosystem (`agy`) where a thin ACP UI frontend inside OpenCode unlocks irreplaceable, compliant value.
- **Future-proofing note:** `src/acp/` already consumes ACP **Session Config Options** (`configOptions` / `config_option_update` and `session/set_config_option`) for `thought_level` and can extend cleanly if Google migrates `models`/`modes` from legacy fields onto `configOptions`, without introducing multi-agent bloat.

---

## Comparison with Google's Official OpenCode Support (Dec 2026 AI Ultra Pilot)

On December 9, 2026, Google launched a **30-day pilot** (through **January 9, 2027**) allowing personal `@gmail.com` **Google AI Ultra** subscribers to sign in natively inside select third-party coding agents (**OpenCode**, Amp, fx, Hermes Agent, omp, OpenClaw, and Pi) via `/connect` → **Google AI Ultra plan**.

Rather than making `opencode-agy-plugin` redundant, the two approaches are **complementary**:

| Dimension | Official Google AI Ultra in OpenCode (Pilot) | `opencode-agy-plugin` (`agy acp` Thin UI) |
|---|---|---|
| **Agent Harness** | **OpenCode owns the loop** (OpenCode system prompt, native tools, subagents, skills, compaction) | **Antigravity (`agy`) owns the loop** (`agy` tools, subagents, skills, hooks, sandbox, compaction); OpenCode acts strictly as the TUI |
| **Eligible Plans & Accounts** | **Personal `@gmail.com` Google AI Ultra only** (individual or paying family manager; excludes Free, Plus, **Pro**, family members, **Google Workspace**, and Enterprise) | **All Antigravity plans** — Free, Plus, Pro, Ultra, Google Workspace (Starter, Team Standard/Premium, Workspace PAYG), GCP PAYG, Gemini Enterprise |
| **Regional Availability** | **Dual requirement:** account must be in a region supporting **both** Google AI Ultra **and** the **Gemini API (Google AI Studio)**. Regions like **Hong Kong and Macau** support Google AI Ultra and Antigravity but are excluded from Gemini API regions, causing eligibility blocks/sign-in loops | Uses **Google Antigravity** eligibility via local `agy acp` — works cleanly in **Hong Kong, Macau**, and all other Antigravity-supported territories |
| **Models** | **Gemini only** (Gemini 4 Neon / Carbon / Hydrogen, Gemini 3.5 Flash-Lite) | **Every model available in your `agy` plan** — Gemini 4 + **Antigravity-included Claude models** + **Orchestrator** |
| **Quota Pool** | **Separate pooled monthly allowance** shared across eligible third-party agents (zero impact on core Antigravity quota) | Draws from your **core Antigravity quota** (5-hour + weekly resets on Pro/Ultra, Workspace Team/PAYG, optional AI Credit overages) |
| **Data & Privacy Terms** | **Gemini API Unpaid Services terms** (prompts/responses may be logged for product improvement, including human review — unsuitable for confidential/proprietary repos) | **Standard Antigravity / Workspace / Enterprise terms** (Workspace and Enterprise keep telemetry off under admin controls) |
| **Longevity** | **Fixed 30-day pilot** (Dec 9, 2026 – Jan 9, 2027; post-pilot terms TBD) | Built on the permanent official `agy acp` interface (same protocol used by Zed, JetBrains, Android Studio, Xcode) |
| **Session Continuity** | Stored as OpenCode sessions only | Native `agy` conversations (`~/.gemini/antigravity-cli`); attach/resume existing `agy` sessions (`/agy`) or switch back via `agy --resume <id>` |

### When to Use Which
- **Use Official Google AI Ultra in OpenCode** *(if in an eligible Gemini API region on personal Ultra)* on **non-confidential repos** when you want **OpenCode's own agent harness** and want to spend the bonus separate monthly Gemini 4 allowance without touching your core Antigravity quota.
- **Use `opencode-agy-plugin`** when you are in a region excluded from the Gemini API list (such as **Hong Kong or Macau**), use **Pro / Workspace / Enterprise** plans, need **Claude models or Orchestrator**, work on **confidential/proprietary repositories**, want **`agy`'s native harness and resumable CLI/App sessions**, or want guaranteed continuity beyond the pilot window. For eligible Ultra users, running both inside OpenCode is strictly additive.
