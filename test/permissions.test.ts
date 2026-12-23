import { describe, expect, test } from "bun:test"
import fs from "node:fs"
import os from "node:os"
import path from "node:path"
import { normalizePendingInteraction } from "../src/acp/index.js"
import {
  derivePersistRule,
  isValidAgyPermissionRule,
  listAgyPermissionRules,
  persistAgyPermissionAllowRule,
  removeAgyPermissionRule,
} from "../src/permissions.ts"

function makePerm(overrides: Record<string, unknown>) {
  return normalizePendingInteraction({
    type: "run_command",
    stepIndex: 1,
    trajectoryId: "traj-1",
    title: "Allow running command?",
    target: "echo hi",
    options: [
      { id: "allow", text: "Allow", kind: "allow_once", isDeny: false, scope: 1 },
      { id: "deny", text: "Deny", kind: "reject_once", isDeny: true, scope: 0 },
    ],
    ...overrides,
  })!
}

describe("derivePersistRule", () => {
  test("extracts first-token prefix for ordinary commands", () => {
    const res = derivePersistRule(makePerm({ target: "echo AGY_TEST_1" }))
    expect(res).toEqual({
      rule: "command(echo)",
      label: "Yes, and always allow for commands that start with 'echo' (Persist to settings.json)",
      description: "Saves command(echo) to ~/.gemini/antigravity-cli/settings.json",
    })
  })

  test("extracts two-token subcommand prefix for multi-subcommand CLIs and three-token script prefix for run", () => {
    expect(derivePersistRule(makePerm({ target: "git status --short" }))?.rule).toBe("command(git status)")
    expect(derivePersistRule(makePerm({ target: "bun test test/mouse.test.ts" }))?.rule).toBe("command(bun test)")
    expect(derivePersistRule(makePerm({ target: "bun run typecheck" }))?.rule).toBe("command(bun run typecheck)")
    expect(derivePersistRule(makePerm({ target: "npm run lint --fix" }))?.rule).toBe("command(npm run lint)")
    // Leading flags before subcommand fall back to exact command (matching agy CLI)
    expect(derivePersistRule(makePerm({ target: "git -C /tmp/repo status" }))?.rule).toBe(
      "command(git -C /tmp/repo status)",
    )
  })

  test("never broadens interpreters, destructive commands, compound chains, or env-hijacking commands", () => {
    expect(derivePersistRule(makePerm({ target: "python3 scripts/verify.py" }))?.rule).toBe(
      "command(python3 scripts/verify.py)",
    )
    expect(derivePersistRule(makePerm({ target: "bash -c 'echo hi'" }))?.rule).toBe(
      "command(bash -c 'echo hi')",
    )
    expect(derivePersistRule(makePerm({ target: "rm -rf build" }))?.rule).toBe("command(rm -rf build)")
    expect(derivePersistRule(makePerm({ target: "echo hi && ls -la" }))?.rule).toBe(
      "command(echo hi && ls -la)",
    )
    expect(derivePersistRule(makePerm({ target: "PATH=/tmp echo hi" }))?.rule).toBe(
      "command(PATH=/tmp echo hi)",
    )
    // Unparseable closing paren or newline omits persist rule cleanly
    expect(derivePersistRule(makePerm({ target: "echo $(whoami)" }))).toBeNull()
    expect(derivePersistRule(makePerm({ target: "echo line1\necho line2" }))).toBeNull()
  })

  test("derives rules for edit_file, read_file, fetch_url, and MCP tools", () => {
    expect(derivePersistRule(makePerm({ type: "edit_file", target: "/tmp/demo/app.ts" }))?.rule).toBe(
      "write_file(/tmp/demo/app.ts)",
    )
    expect(derivePersistRule(makePerm({ type: "read_file", target: "/tmp/demo/notes.md" }))?.rule).toBe(
      "read_file(/tmp/demo/notes.md)",
    )
    expect(
      derivePersistRule(makePerm({ type: "fetch_url", target: "https://docs.example.com/guide?a=1" }))?.rule,
    ).toBe("read_url(docs.example.com)")
    expect(
      derivePersistRule(makePerm({ type: "permission", toolName: "mcp__github__list_issues", target: "" }))?.rule,
    ).toBe("mcp(github/list_issues)")
  })

  test("returns null if agy acp already supplied a native allow_always or scope>=2 option", () => {
    const withAlways = makePerm({
      options: [
        { id: "allow", text: "Allow once", kind: "allow_once", isDeny: false, scope: 1 },
        { id: "always", text: "Always allow", kind: "allow_always", isDeny: false, scope: 2 },
        { id: "deny", text: "Deny", kind: "reject_once", isDeny: true, scope: 0 },
      ],
    })
    expect(derivePersistRule(withAlways)).toBeNull()
  })
})

describe("persistAgyPermissionAllowRule", () => {
  test("creates settings.json, preserves existing keys, deduplicates, and rejects invalid JSON/rules", () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), "agy-perm-settings-"))
    const settingsPath = path.join(dir, "settings.json")
    try {
      expect(isValidAgyPermissionRule("command(echo)")).toBe(true)
      expect(isValidAgyPermissionRule("command(echo))")).toBe(false)
      expect(isValidAgyPermissionRule("invalid(echo)")).toBe(false)

      // Creates new file cleanly
      const r1 = persistAgyPermissionAllowRule("command(echo)", { settingsPath })
      expect(r1).toEqual({ added: true, rule: "command(echo)", path: settingsPath })
      expect(JSON.parse(fs.readFileSync(settingsPath, "utf8"))).toEqual({
        permissions: { allow: ["command(echo)"] },
      })

      // Preserves unrelated keys and existing deny/ask lists
      fs.writeFileSync(
        settingsPath,
        JSON.stringify(
          {
            model: "gemini-4-neon-high",
            trustedWorkspaces: ["/tmp/repo"],
            permissions: { allow: ["command(echo)"], deny: ["command(rm -rf)"] },
          },
          null,
          2,
        ),
        "utf8",
      )

      // Deduplicates existing rule without rewriting
      const dup = persistAgyPermissionAllowRule("command(echo)", { settingsPath })
      expect(dup.added).toBe(false)

      // Appends new rule while keeping all unrelated fields intact
      const r2 = persistAgyPermissionAllowRule("command(git status)", { settingsPath })
      expect(r2.added).toBe(true)
      expect(JSON.parse(fs.readFileSync(settingsPath, "utf8"))).toEqual({
        model: "gemini-4-neon-high",
        trustedWorkspaces: ["/tmp/repo"],
        permissions: {
          allow: ["command(echo)", "command(git status)"],
          deny: ["command(rm -rf)"],
        },
      })

      // Refuses malformed rule
      expect(() => persistAgyPermissionAllowRule("command(bad\nline)", { settingsPath })).toThrow(/Invalid/)

      // Refuses to clobber corrupted JSON
      const badPath = path.join(dir, "corrupt.json")
      fs.writeFileSync(badPath, "{not valid json", "utf8")
      expect(() => persistAgyPermissionAllowRule("command(echo)", { settingsPath: badPath })).toThrow(/not valid JSON/)
      expect(fs.readFileSync(badPath, "utf8")).toBe("{not valid json")
    } finally {
      fs.rmSync(dir, { recursive: true, force: true })
    }
  })

  test("listAgyPermissionRules and removeAgyPermissionRule read and remove rules atomically", () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), "agy-perms-mgr-"))
    const settingsPath = path.join(dir, "settings.json")
    try {
      // Missing file returns empty buckets
      expect(listAgyPermissionRules({ settingsPath })).toEqual({
        path: settingsPath,
        allow: [],
        deny: [],
        ask: [],
      })

      fs.writeFileSync(
        settingsPath,
        JSON.stringify(
          {
            theme: "dark",
            permissions: {
              allow: ["command(git status)", "command(echo)"],
              deny: ["command(rm -rf /)"],
              ask: ["read_url(example.com)"],
            },
          },
          null,
          2,
        ),
        "utf8",
      )

      expect(listAgyPermissionRules({ settingsPath })).toEqual({
        path: settingsPath,
        allow: ["command(git status)", "command(echo)"],
        deny: ["command(rm -rf /)"],
        ask: ["read_url(example.com)"],
      })

      // Remove one rule from allow -> preserves all other keys & buckets
      const removed = removeAgyPermissionRule("allow", "command(echo)", { settingsPath })
      expect(removed).toEqual({ removed: true, bucket: "allow", rule: "command(echo)", path: settingsPath })
      const after = JSON.parse(fs.readFileSync(settingsPath, "utf8"))
      expect(after.theme).toBe("dark")
      expect(after.permissions).toEqual({
        allow: ["command(git status)"],
        deny: ["command(rm -rf /)"],
        ask: ["read_url(example.com)"],
      })

      // Removing a missing rule is a safe no-op
      expect(removeAgyPermissionRule("allow", "command(missing)", { settingsPath }).removed).toBe(false)
    } finally {
      fs.rmSync(dir, { recursive: true, force: true })
    }
  })
})
