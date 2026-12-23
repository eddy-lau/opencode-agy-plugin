[← Back to Documentation](README.md) · [README](../README.md)

# Getting Started

This guide walks through prerequisites, installing `opencode-agy-plugin`, optionally pairing it with [`opencode-file-viewer`](https://github.com/eddy-lau/opencode-file-viewer), and starting your first Antigravity session inside OpenCode.

## Prerequisites

1. **Antigravity CLI (`agy`)** installed and signed in:
   ```bash
   agy --version
   ```
   Sign in using `agy`, `agy acp --login`, or directly inside OpenCode after installation via `/agy-login`.
2. **OpenCode V2** (`opencode --version`).
3. **Bun** (`bun --version`) — required by OpenCode V2 plugins, running tests, and rebuilding `tui.js` during development.

## Installation

Choose **one** of the two installation methods below.

### Option A: Git Plugin in `opencode.json` (Recommended)

Because the repository exports `.`, `./tui`, `./rpc`, and `./acp` with a precompiled `tui.js`, OpenCode can load it directly from GitHub.

Add the plugin to your OpenCode config (`~/.config/opencode/opencode.json` or project-level `opencode.json`):

```json
{
  "plugin": [
    "github:eddy-lau/opencode-agy-plugin"
  ]
}
```

To pass [optional plugin settings](configuration.md#plugin-options-opencodejson), use OpenCode's `[spec, options]` tuple form:

```json
{
  "plugin": [
    [
      "github:eddy-lau/opencode-agy-plugin",
      {
        "sandbox": false,
        "addDirs": ["/path/to/shared-lib"],
        "forwardMcpServers": false
      }
    ]
  ]
}
```

### Option B: Local Clone & Symlink (Development / Local Checkout)

```bash
git clone https://github.com/eddy-lau/opencode-agy-plugin.git
cd opencode-agy-plugin
bun install
mkdir -p ~/.config/opencode/plugins
ln -sfn "$PWD" ~/.config/opencode/plugins/opencode-agy-plugin
```

> [!WARNING]
> Do **not** list the plugin in `opencode.json` if you also symlink it into `~/.config/opencode/plugins/` — loading the same plugin twice causes duplicate registrations.

### Activate the Plugin

Restart OpenCode's background service or reload inside the TUI:

```bash
opencode service restart
```

Or run `/reload` inside an active OpenCode session.

---

## Recommended Companion: `opencode-file-viewer`

Installing **[`opencode-file-viewer`](https://github.com/eddy-lau/opencode-file-viewer)** alongside `opencode-agy-plugin` upgrades `/artifact` automatically with **zero configuration and zero hard dependency**:

```json
{
  "plugin": [
    "github:eddy-lau/opencode-agy-plugin",
    "github:eddy-lau/opencode-file-viewer"
  ]
}
```

When both plugins are loaded:
- `/artifact` detects `fileviewer.view` at runtime and opens Antigravity plans, walkthroughs, screenshots, PDFs, and spreadsheets in `opencode-file-viewer` (native OpenTUI Markdown, Tree-sitter syntax highlighting, and inline PNG/PDF/DOCX/PPTX/XLSX rendering).
- You can still open the built-in zero-dependency `ArtifactPane` anytime via `/artifact builtin` or `ctrl+a` inside the artifact picker, or press `v` inside `ArtifactPane` to hand off to `opencode-file-viewer`.

---

## First Session Walkthrough

1. **Select an Antigravity model:** Run `/models` and choose `agy/default` (or any canonical `agy/<model>` available on your plan).
2. **Confirm connection in the sidebar:** When an `agy/*` session is active, the OpenCode sidebar displays:
   - `agy: …` connection summary
   - `mode: default (/agy-mode)` and `effort: … (/agy-effort)`
   - `/agy-traffic · /artifact` quick links
   - `Usage ↻ · <plan tier>` with live 5-hour and 7-day quota bars
3. **Send your first prompt:** Chat normally inside OpenCode's native session view. Antigravity streams reasoning, executes its own native tools (rendered with inline unified diffs and command outputs), and routes any permission prompts or questions into OpenCode's native interactive `question` modal.
4. **Attach an existing `agy` conversation:** Run `/agy` to browse saved Antigravity CLI conversations in `~/.gemini/antigravity-cli`, pick one to import its prior turns into OpenCode, or create a new session with `/agy new`.
5. **Review plans & walkthroughs:** When `agy` writes artifacts in `/agy:plan` or `/plan` workflows, run `/artifact` (or click `/artifact` in the sidebar) to view them directly in the TUI.

---

## Updating

- **Git install (`opencode.json`):** Update cached plugins via OpenCode's plugin refresh/restart workflow (`opencode service restart`).
- **Local symlink:**
  ```bash
  cd /path/to/opencode-agy-plugin
  git pull
  bun install
  bun run tui
  ```
  Then run `/reload` or `opencode service restart`.
