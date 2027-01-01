<div align="center">

# opencode-agy-plugin

**Use Google Antigravity (`agy`) natively inside OpenCode's built-in TUI — over Google's official `agy acp` protocol.**

Zero third-party gateway daemons · Zero OAuth scraping · Zero client-side auto-approval · First-class Herdr compatibility

[![Release](https://img.shields.io/github/v/release/eddy-lau/opencode-agy-plugin?label=stable&color=10b981)](https://github.com/eddy-lau/opencode-agy-plugin/releases/latest)
[![CI](https://github.com/eddy-lau/opencode-agy-plugin/actions/workflows/ci.yml/badge.svg)](https://github.com/eddy-lau/opencode-agy-plugin/actions/workflows/ci.yml)
[![License: MIT](https://img.shields.io/badge/License-MIT-blue.svg)](LICENSE)
[![OpenCode V2 Plugin](https://img.shields.io/badge/OpenCode-V2%20Plugin-111827)](docs/getting-started.md)
[![Protocol: Official agy acp](https://img.shields.io/badge/Protocol-Official%20agy%20acp-10b981)](docs/ecosystem-and-compliance.md)
[![Herdr Compatible](https://img.shields.io/badge/Herdr-Full%20Lifecycle-8b5cf6)](#built-for-herdr)

[Highlights](#highlights) · [Built for Herdr](#built-for-herdr) · [Quick Start](#quick-start) · [Documentation](docs/README.md) · [Compliance](docs/ecosystem-and-compliance.md) · [Contributing](CONTRIBUTING.md)

<br />

<img src="docs/assets/demo.gif" alt="opencode-agy-plugin live demo in OpenCode TUI" width="900" />

<sub><i>Live recording: 1-to-1 ACP mode switching (<code>Shift+Tab</code> / <code>Ctrl+T</code>), interactive edit &amp; command approval modals with <code>settings.json</code> persistence, live context/cache stats, and real-time plan tier &amp; 5h/7d quota bars.</i></sub>

</div>

---

## Why `opencode-agy-plugin`?

- **100% Native OpenCode TUI** — Runs `agy/*` right inside OpenCode's built-in session view. Keep native markdown streaming, inline unified diffs, `/fork`, multimodal attachments, live mid-turn steering, and native `herdr:opencode` tracking without switching to a separate wrapper UI.
- **Strictly Compliant by Design** — Talks exclusively to Google's unmodified `agy acp` binary over `stdio` JSON-RPC 2.0 (matching official ACP editor clients like Zed and JetBrains on the wire). Reasoning, tools, auth, approvals, and compaction stay 100% inside `agy` with zero client-side auto-approval.
- **Works Across Every Antigravity Plan & Region** — Supports Free, Plus, Pro, Ultra, Google Workspace, and Enterprise plans across all Antigravity-supported territories (including regions excluded from the Gemini API pilot such as Hong Kong and Macau), with access to every model on your plan (Gemini, Claude, Orchestrator) and resumable `~/.gemini/antigravity-cli` conversations.

---

## Highlights

- **Native Session UX (`agy/*`)** — Streams Antigravity thinking, tool calls with inline unified diffs and outputs (mapped to native `read`, `edit`, `shell`, `grep`, `webfetch`, `todowrite`, `subagent` widgets), multimodal images/audio/PDFs, live mid-turn steering, and native `/fork` → ACP `session/fork`.
- **1-to-1 Official ACP Modes & Effort** — `Shift+Tab` toggles `Build` ↔ `Plan` without yanking your active `agy/*` model; `Ctrl+T` cycles `Build` execution levels (`default` → `accept-edits` → `auto`); `/agy-mode` and `/agy-effort` (clickable in the sidebar) stay 1-to-1 in sync.
- **Resumable Sessions & Native History Import (`/agy`)** — Browse, attach, fork (`ctrl+f`), copy `agy --resume` (`ctrl+y`), or delete (`ctrl+d`) saved Antigravity CLI conversations via fast ACP `session/resume`, importing prior turns natively into OpenCode.
- **Built-In Artifact Viewer (`/artifact`) + `opencode-file-viewer` Auto-Integration** — Browse Markdown plans, walkthroughs, images, and PDFs from `~/.gemini/antigravity-cli/brain/<id>/` directly in OpenCode (see [companion plugin](#supercharge-artifact-with-opencode-file-viewer) below).
- **Strictly Interactive Approvals, Rule Manager & In-TUI Auth** — Routes permissions and typed elicitation forms to OpenCode's native `question` modal (`Yes`, atomic `Persist to settings.json`, `No, cancel`, write-in steering, `Esc` cancel), backed by `/agy-permissions`, `/agy-login`, `/agy-logout`, and strictly opt-in `/agy dangerously-skip-permissions`.
- **Live Skills, Sidebar Quota & Redacted Traffic Inspector** — Automatically reloads all live ACP slash commands and installed skills under `/agy:*`, displays your plan tier + 5h/7d quota bars in the sidebar, and streams redacted ACP/AI SDK frames in `/agy-traffic`.

---

## Built for Herdr

First-class **[Herdr](https://herdr.dev)** compatibility is a primary goal of `opencode-agy-plugin`, not an afterthought.

<div align="center">

<img src="docs/assets/herdr-demo.gif" alt="Live Herdr lifecycle tracking with opencode-agy-plugin" width="900" />

<sub><i>Live recording inside Herdr: watch the left sidebar transition cleanly <code>○ idle</code> → <code>● working</code> → <code>● blocked</code> (on <code>agy</code> approval modal) → <code>● working</code> → <code>○ idle</code> under <code>agents · opencode</code> with zero split-brain.</i></sub>

</div>

- **Full-lifecycle hook authority (`idle` ↔ `working` ↔ `blocked`):** Because `agy/*` runs on OpenCode's native built-in session route, Herdr's `herdr:opencode` integration tracks every state transition directly via hooks (`screen_detection_skipped: true`) instead of relying on native `antigravity-cli` screen detection.
- **Zero split-brain pane ownership:** Child `agy` processes have all `HERDR_*` environment variables stripped automatically, preventing `agy acp` from registering a competing `herdr:antigravity_cli` agent on the same pane.
- **Reliable unblock & workspace resume:** Approval form cache re-sync clears blocked indicators cleanly on resolution, and durable `ses_...` ↔ `agy` bindings reattach your exact conversation via fast ACP `session/resume` when Herdr resumes a workspace.

Read the full technical deep dive and verification evidence in **[Herdr Compatibility](docs/ecosystem-and-compliance.md#herdr-compatibility-primary-goal)**.

---

## Supercharge `/artifact` with `opencode-file-viewer`

Pair `opencode-agy-plugin` with **[`opencode-file-viewer`](https://github.com/eddy-lau/opencode-file-viewer)** for the best artifact-review experience inside OpenCode — **zero configuration and zero hard dependency**:

- **Automatic runtime integration:** When `opencode-file-viewer` is installed, `/artifact` detects `fileviewer.view` automatically and opens Antigravity plans, walkthroughs, and screenshots in `opencode-file-viewer`.
- **Rich native TUI rendering:** Unlocks native OpenTUI Markdown, Tree-sitter syntax-highlighted code blocks, and inline viewing for **PNG/images, PDFs, DOCX, PPTX, and XLSX** artifacts right in your terminal.
- **Zero-dependency built-in fallback:** Without `opencode-file-viewer` (or anytime via `/artifact builtin` / `ctrl+a`), `/artifact` seamlessly uses the built-in `ArtifactPane` side/fullscreen panel (with `v` to hand off to `opencode-file-viewer`).

---

## Quick Start

### Prerequisites

- **Antigravity CLI (`agy`)** installed and signed in (`agy --version`; sign in via `agy`, `agy acp --login`, or `/agy-login`).
- **OpenCode V2** and **Bun**.

### One-Line Install — Stable Release (Recommended)

Installs the latest **[stable release](https://github.com/eddy-lau/opencode-agy-plugin/releases/latest)** automatically (re-run the same command anytime to upgrade to a newer stable release):

```bash
curl -fsSL https://github.com/eddy-lau/opencode-agy-plugin/releases/latest/download/install.sh | bash
```

Want rich native Markdown, Tree-sitter, PNG, PDF, and Office rendering for `/artifact`? Include the companion [`opencode-file-viewer`](https://github.com/eddy-lau/opencode-file-viewer) plugin in the same one-liner:

```bash
curl -fsSL https://github.com/eddy-lau/opencode-agy-plugin/releases/latest/download/install.sh | bash -s -- --with-file-viewer
```

### Or Ask Your AI Agent to Install It

Paste this into OpenCode, Antigravity (`agy`), Claude Code, or any coding agent:

```text
Install the latest stable release of opencode-agy-plugin for OpenCode using:
curl -fsSL https://github.com/eddy-lau/opencode-agy-plugin/releases/latest/download/install.sh | bash -s -- --with-file-viewer
Then verify `agy --version`, check that there are no duplicate plugin entries between ~/.config/opencode/plugins/ and ~/.config/opencode/opencode.json, and restart OpenCode (`opencode service restart`).
```

<details>
<summary><b>Alternative install methods (OpenCode CLI, plugin options, local dev, uninstall)</b></summary>

**Via OpenCode CLI (pinned to the latest [stable release tag](https://github.com/eddy-lau/opencode-agy-plugin/releases/latest)):**
```bash
opencode plugin add github:eddy-lau/opencode-agy-plugin#v1.0.0
opencode plugin add github:eddy-lau/opencode-file-viewer   # optional companion
opencode service restart
```

**Passing plugin options in `~/.config/opencode/opencode.json` (after installing above):**
```json
{
  "plugins": [
    {
      "package": "github:eddy-lau/opencode-agy-plugin#v1.0.0",
      "options": {
        "sandbox": false,
        "addDirs": ["/path/to/shared-lib"]
      }
    }
  ]
}
```

**Local clone & symlink (for development):**
```bash
git clone https://github.com/eddy-lau/opencode-agy-plugin.git
cd opencode-agy-plugin
bun install
mkdir -p ~/.config/opencode/plugins
ln -sfn "$PWD" ~/.config/opencode/plugins/opencode-agy-plugin
```
*(Do not also list the plugin in `opencode.json` while symlinked locally. Restart with `opencode service restart` or `/reload`.)*

**Uninstall:**
```bash
curl -fsSL https://github.com/eddy-lau/opencode-agy-plugin/releases/latest/download/install.sh | bash -s -- --uninstall
```

</details>

### Basic Usage

| Action | How |
|---|---|
| **Start an Antigravity session** | Run `/models` → pick `agy/default` (or any `agy/<model>`), or run `/agy new` |
| **Resume / fork / manage `agy` sessions** | Run `/agy` (`ctrl+f` Fork · `ctrl+y` Copy `agy --resume` · `ctrl+d` Delete) |
| **Switch official ACP modes & effort** | `Shift+Tab` (`Build` ↔ `Plan`) · `Ctrl+T` (`default` → `accept-edits` → `auto`) · `/agy-effort` |
| **Review plans & walkthroughs** | Run `/artifact` (or click `/artifact` in the sidebar) |
| **Check quota, rules & wire frames** | Click `Usage ↻` in the sidebar · `/agy-permissions` · `/agy-traffic` |

---

## Documentation

All detailed references live in the **[Documentation Hub](docs/README.md)**:

| Guide | Topics Covered |
|---|---|
| **[Getting Started](docs/getting-started.md)** | Prerequisites, Git vs local install, pairing `opencode-file-viewer`, first session walkthrough, updating |
| **[Commands, Shortcuts & UI](docs/commands-and-shortcuts.md)** | Every slash command, keyboard shortcut, 1-to-1 mode matrix, `/artifact` & `ArtifactPane` keys, sidebar & footer anatomy |
| **[Configuration & Permissions](docs/configuration.md)** | All `opencode.json` options (`sandbox`, `addDirs`, `forwardMcpServers`, etc.), interactive approvals, `/agy-permissions`, opt-in `--dangerously-skip-permissions`, runtime state |
| **[Architecture & Troubleshooting](docs/architecture.md)** | Architecture diagram, strict UI-only compliance boundary, multimodal & history import mechanics, standalone `src/acp/` API, FAQ |
| **[Ecosystem, Compliance & Herdr](docs/ecosystem-and-compliance.md)** | Google Antigravity ToS analysis, plugin comparison matrix, Dec 2026 AI Ultra pilot comparison, Herdr compatibility deep dive |

---

## Standalone `agy acp` Client (`opencode-agy-plugin/acp`)

The `./acp` export (`src/acp/index.js`) is a **pure-ESM, zero-dependency** official `agy acp` stdio JSON-RPC 2.0 client loadable directly in **Node 20+** and **Bun**:

```js
import { createAcpClient } from "opencode-agy-plugin/acp"

const client = createAcpClient({ workspaceDir: process.cwd() })
const models = await client.listModels()
await client.close()
```

---

## Contributing & License

- **Contributing:** See [CONTRIBUTING.md](CONTRIBUTING.md) for local dev setup, test/typecheck/build commands, and architectural compliance guardrails.
- **Security:** See [SECURITY.md](SECURITY.md) for security posture and private vulnerability reporting.
- **Changelog:** See [CHANGELOG.md](CHANGELOG.md) for release history.
- **License:** [MIT](LICENSE) © 2026 Eddy Lau.
