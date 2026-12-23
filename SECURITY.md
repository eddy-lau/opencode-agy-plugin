# Security Policy

## Security & Compliance Architecture

`opencode-agy-plugin` is intentionally designed with a minimal security footprint:

- **Zero credential handling:** All Google authentication and token storage remain strictly inside the official Antigravity CLI (`agy`). The plugin never reads, extracts, caches, or transmits OAuth tokens or API keys outside `agy`.
- **Zero client-side auto-approval:** Every tool permission and elicitation prompt is presented interactively to the user. Permission policy remains inside `agy` (`settings.json` allow rules or explicit opt-in `--dangerously-skip-permissions`).
- **Automatic traffic redaction:** The `/agy-traffic` inspector automatically redacts base64 attachment payloads as well as sensitive MCP server environment variables and HTTP headers.
- **Strictly opt-in elevated capabilities:** Both `--dangerously-skip-permissions` (`dangerouslySkipPermissions: true`) and MCP server forwarding (`forwardMcpServers: true`) are disabled by default and require explicit user opt-in.
- **Read-only artifact scanning:** `/artifact` reads only files within `~/.gemini/antigravity-cli/brain/<cascadeId>/` for the bound session and validates paths against directory traversal.

## Reporting a Vulnerability

If you discover a security issue (such as path traversal, secret leakage in traffic logs, command injection, or unintended permission bypass):

1. **Do not** open a public GitHub issue with exploit details.
2. Report it privately using **[GitHub Security Advisories](https://github.com/eddy-lau/opencode-agy-plugin/security/advisories/new)**.
3. Include a clear description of the issue, reproduction steps, affected version/commit, and any suggested mitigation.

We aim to acknowledge reports within 72 hours and coordinate a fix before public disclosure.
