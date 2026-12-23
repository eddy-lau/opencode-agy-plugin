# Contributing to `opencode-agy-plugin`

Thank you for your interest in contributing! `opencode-agy-plugin` is a strictly compliant, thin-ACP-UI OpenCode V2 plugin for Google Antigravity CLI (`agy acp`).

## Local Development Setup

### Prerequisites
- **Bun** (`bun --version`)
- **Node.js 20+** (for verifying pure-ESM compatibility of `src/acp/`)
- **OpenCode V2** (`opencode --version`)
- **Antigravity CLI (`agy`)** installed and signed in (`agy --version`)

### Clone & Link

```bash
git clone https://github.com/eddy-lau/opencode-agy-plugin.git
cd opencode-agy-plugin
bun install
mkdir -p ~/.config/opencode/plugins
ln -sfn "$PWD" ~/.config/opencode/plugins/opencode-agy-plugin
```

*(Ensure `opencode-agy-plugin` is not also listed in `opencode.json` while symlinked locally.)*

Restart OpenCode (`opencode service restart`) or run `/reload` inside OpenCode to load your changes.

## Validation Commands

Run all checks before opening a pull request:

```bash
bun test              # unit test suite (ACP client, provider, server, artifacts, traffic, permissions, mouse, usage)
bun run typecheck     # TypeScript strict type-checking
bun run tui           # rebuild Solid-precompiled tui.js (required whenever src/tui.tsx or src/ui/* changes)
```

Also verify pure-ESM Node 20+ compatibility of the standalone ACP client when modifying `src/acp/`:

```bash
node --input-type=module -e "import { createAcpClient } from './src/acp/index.js'; if (typeof createAcpClient !== 'function') process.exit(1); console.log('ok')"
```

## Architectural & Compliance Guardrails

All contributions **must** preserve the following invariants (see [Ecosystem & Compliance Analysis](docs/ecosystem-and-compliance.md)):

1. **Strict thin-ACP-UI boundary:**
   - Never add client-side auto-approval or fabricate `session/request_permission` responses.
   - Keep `agy acp` strictly interactive by default; official `--dangerously-skip-permissions` and `forwardMcpServers` must remain strictly opt-in.
   - Never advertise `fs` or `terminal` in `clientCapabilities` (only `elicitation.form`).
   - Never inject OpenCode system prompts or tool schemas into `agy`, never strip `agy`'s native tools, and never expose raw non-session inference or external agent loops.
   - Never extract, store, or reuse Google OAuth credentials outside `agy`.
2. **Pure-ESM zero-dependency `src/acp/`:**
   - Keep `src/acp/` loadable directly by both Node 20+ and Bun — **no `Bun.*` APIs** and **no external dependencies**.
3. **Self-contained Solid-compiled `tui.js`:**
   - Always rebuild `tui.js` via `bun run tui` when modifying `src/tui.tsx` or `src/ui/*`.
   - `tui.js` must contain zero `jsxDEV` / `jsx-runtime` transforms and zero runtime imports from `src/acp/`.
   - Pass explicit `{ location: context.location ?? context.data.location.default() }` on all TUI RPC calls for multi-workspace shared-server isolation.
4. **Package scripts:**
   - Never add `build`, `prepare`, `install`, or `prepack` script names to `package.json` (OpenCode's plugin loader relies on precompiled `tui.js` directly).
5. **Privacy & secrets:**
   - Never commit tokens, credentials, local logs, runtime state, or personal machine paths.

## Re-Recording Demo GIFs

The landing page demos (`docs/assets/demo.gif` and `docs/assets/herdr-demo.gif`) are recorded against a clean temporary workspace (`/tmp/opencode-agy-demo`) using [VHS](https://github.com/charmbracelet/vhs) and the reproducible tapes in `scripts/`. Always inspect rendered frames to ensure no personal paths, workspaces, or secrets appear before committing updated assets.

## Submitting Pull Requests

1. Fork the repository and create a topic branch from `main`.
2. Keep changes focused and add unit tests under `test/` for new behavior or bug fixes.
3. Update `docs/` and `CHANGELOG.md` when adding user-facing features or options.
4. Run `bun test`, `bun run typecheck`, and `bun run tui`, then open a PR using the repository template.
