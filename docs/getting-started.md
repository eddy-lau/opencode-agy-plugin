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

Choose **one** of the installation methods below.

### Option A: One-Line `curl` Installer — Stable Release (Recommended)

Installs the latest **[stable GitHub Release](https://github.com/eddy-lau/opencode-agy-plugin/releases/latest)** automatically (never unreleased `main`):

```bash
curl -fsSL https://github.com/eddy-lau/opencode-agy-plugin/releases/latest/download/install.sh | bash
```

To also install the companion [`opencode-file-viewer`](https://github.com/eddy-lau/opencode-file-viewer) plugin for rich `/artifact` viewing:

```bash
curl -fsSL https://github.com/eddy-lau/opencode-agy-plugin/releases/latest/download/install.sh | bash -s -- --with-file-viewer
```

The installer automatically resolves the latest stable release tag, uses `opencode plugin add github:eddy-lau/opencode-agy-plugin#<tag>` when OpenCode is available (replacing any older tag cleanly and falling back to `~/.config/opencode/plugins/opencode-agy-plugin`), checks for `agy`, and restarts the OpenCode background service. Useful flags:
- `--method <auto|opencode|dir>` — force OpenCode's native plugin manager or a direct checkout under `~/.config/opencode/plugins/`
- `--ref <tag|branch>` — pin a specific git tag or branch (default: latest stable release)
- `--edge` — install unreleased development HEAD from `main`
- `--no-restart` — skip `opencode service restart`
- `--uninstall` — cleanly remove the plugin

### Option B: Let Your AI Agent Install It

If you are already inside OpenCode, Antigravity (`agy`), Claude Code, or another terminal coding agent, paste one of the prompts below.

**Standard stable install (with companion `opencode-file-viewer`):**

```text
Install the latest stable release of opencode-agy-plugin for OpenCode by running:
curl -fsSL https://github.com/eddy-lau/opencode-agy-plugin/releases/latest/download/install.sh | bash -s -- --with-file-viewer
After running the installer, verify `agy --version` is available, check for any duplicate entries between ~/.config/opencode/plugins/ and ~/.config/opencode/opencode.json, and confirm OpenCode restarted cleanly.
```

*(Omit `--with-file-viewer` if you only want `opencode-agy-plugin` with the built-in `ArtifactPane`.)*

**Stable install with custom plugin options (e.g. `addDirs`, `sandbox`, `forwardMcpServers`):**

```text
Install the latest stable release of opencode-agy-plugin (and opencode-file-viewer) using:
curl -fsSL https://github.com/eddy-lau/opencode-agy-plugin/releases/latest/download/install.sh | bash -s -- --with-file-viewer --no-restart
Then read https://raw.githubusercontent.com/eddy-lau/opencode-agy-plugin/main/docs/configuration.md and upgrade the `github:eddy-lau/opencode-agy-plugin#<tag>` entry in ~/.config/opencode/opencode.json to `{ "package", "options" }` (preserving the installed stable tag) with the options I need. Ensure there is no conflicting directory or symlink in ~/.config/opencode/plugins/opencode-agy-plugin, verify `agy --version`, and run `opencode service restart`.
```

### Option C: OpenCode CLI (`opencode plugin add`)

Install a specific [stable release tag](https://github.com/eddy-lau/opencode-agy-plugin/releases/latest) directly via OpenCode's built-in plugin manager (this caches the Git package and adds it to `~/.config/opencode/opencode.json`):

```bash
opencode plugin add github:eddy-lau/opencode-agy-plugin#v1.0.0
```

To pass [optional plugin settings](configuration.md#plugin-options-opencodejson), upgrade the installed entry in `~/.config/opencode/opencode.json` to OpenCode V2's `{ "package", "options" }` object form:

```json
{
  "plugins": [
    {
      "package": "github:eddy-lau/opencode-agy-plugin#v1.0.0",
      "options": {
        "sandbox": false,
        "addDirs": ["/path/to/shared-lib"],
        "forwardMcpServers": false
      }
    }
  ]
}
```

> [!NOTE]
> Always run `install.sh` or `opencode plugin add` before editing `opencode.json` to add options — OpenCode V2 caches Git plugins during `opencode plugin add` and does not auto-download specs pasted manually into `opencode.json`.

### Option D: Local Clone & Symlink (Development / Local Checkout)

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

```bash
curl -fsSL https://github.com/eddy-lau/opencode-agy-plugin/releases/latest/download/install.sh | bash -s -- --with-file-viewer
```

Or via OpenCode CLI:

```bash
opencode plugin add github:eddy-lau/opencode-agy-plugin#v1.0.0
opencode plugin add github:eddy-lau/opencode-file-viewer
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

- **Stable release (recommended):** Re-run the stable one-line installer — it resolves the newest stable release tag and replaces your previous tag automatically:
  ```bash
  curl -fsSL https://github.com/eddy-lau/opencode-agy-plugin/releases/latest/download/install.sh | bash
  ```
- **Manual OpenCode CLI pin:** Remove the previous tag and add the new release tag, then restart (`opencode service restart`).
- **Local symlink:**
  ```bash
  cd /path/to/opencode-agy-plugin
  git pull
  bun install
  bun run tui
  ```
  Then run `/reload` or `opencode service restart`.
