## Summary

<!-- Describe what this PR changes and why. -->

## Related Issues

<!-- Closes #... -->

## Verification

- [ ] `bun test` passes
- [ ] `bun run typecheck` passes
- [ ] `bun run tui` succeeds (and updated `tui.js` is committed if `src/tui.tsx` or `src/ui/*` changed)
- [ ] `src/acp/` remains pure-ESM, zero-dependency, and Node 20+ compatible (no `Bun.*` APIs)

## Compliance & Hygiene Checklist

- [ ] Preserves strict thin-ACP-UI boundary (zero client-side auto-approval, no `fs`/`terminal` clientCapabilities, no prompt/tool hijacking)
- [ ] TUI RPC calls pass explicit `{ location }`
- [ ] No secrets, tokens, logs, or personal machine paths committed
- [ ] Documentation (`README.md`, `docs/`, `CHANGELOG.md`) updated if user-facing behavior changed
