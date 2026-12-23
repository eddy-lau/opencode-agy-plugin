[← Back to README](../README.md)

# Documentation

Welcome to the **`opencode-agy-plugin`** documentation — the complete reference for running Google Antigravity (`agy`) natively inside OpenCode's built-in V2 TUI over the official Agent Client Protocol (`agy acp`).

## Guides

| Guide | What's Inside |
|---|---|
| **[Getting Started](getting-started.md)** | Prerequisites, installing via `opencode.json` or local symlink, pairing with `opencode-file-viewer`, first session walkthrough, and updating. |
| **[Commands, Shortcuts & UI](commands-and-shortcuts.md)** | Full command reference (`/agy`, `/agy-mode`, `/agy-effort`, `/artifact`, `/agy-permissions`, `/agy-login`, `/agy-traffic`, `/agy:*`), keyboard shortcuts, 1-to-1 mode matrix, and sidebar/footer anatomy. |
| **[Configuration & Permissions](configuration.md)** | All `opencode.json` plugin options, interactive approval workflow, `settings.json` rule persistence, opt-in `--dangerously-skip-permissions`, opt-in MCP forwarding, and runtime state paths. |
| **[Architecture & Troubleshooting](architecture.md)** | System diagram, strict UI-only compliance boundary, multimodal & history import mechanics, standalone Node 20+/Bun `src/acp/` usage, and troubleshooting FAQ. |
| **[Ecosystem, Compliance & Herdr](ecosystem-and-compliance.md)** | Google Antigravity ToS compliance analysis, comparison with other OpenCode plugins and Google's Dec 2026 AI Ultra pilot, and full Herdr lifecycle compatibility deep dive. |

## Quick Jump

- **Just want to install?** → [Getting Started](getting-started.md#installation)
- **Want rich Markdown, PNG, PDF & Office rendering for `/artifact`?** → [Companion Plugin: `opencode-file-viewer`](getting-started.md#recommended-companion-opencode-file-viewer)
- **Looking up a slash command or keybinding?** → [Commands, Shortcuts & UI](commands-and-shortcuts.md)
- **Using Herdr?** → [Herdr Compatibility](ecosystem-and-compliance.md#herdr-compatibility-primary-goal)
- **Configuring `addDirs`, `sandbox`, `forwardMcpServers`, or `dangerouslySkipPermissions`?** → [Configuration & Permissions](configuration.md)
- **Debugging wire frames or auth issues?** → [Troubleshooting & FAQ](architecture.md#troubleshooting--faq)
- **Want to contribute?** → [Contributing Guide](../CONTRIBUTING.md)
