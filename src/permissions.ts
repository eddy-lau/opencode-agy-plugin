import fs from "node:fs"
import os from "node:os"
import path from "node:path"
import { truncateText, type PendingInteraction } from "./acp/index.js"

export interface PersistPermissionRule {
  rule: string
  label: string
  description: string
}

const VALID_PERMISSION_RULE_RE = /^(command|read_file|write_file|read_url|execute_url|mcp)\([^)\r\n]+\)$/

const SUBCOMMAND_CLIS = new Set([
  "git",
  "npm",
  "pnpm",
  "yarn",
  "bun",
  "cargo",
  "go",
  "docker",
  "kubectl",
  "aws",
  "gcloud",
  "gh",
  "brew",
  "agy",
  "opencode",
])

const RUN_SCRIPT_CLIS = new Set(["npm", "pnpm", "yarn", "bun"])

const EXACT_ONLY_COMMANDS = new Set([
  "sh",
  "bash",
  "zsh",
  "fish",
  "dash",
  "ksh",
  "csh",
  "python",
  "python3",
  "node",
  "deno",
  "ruby",
  "perl",
  "php",
  "env",
  "sudo",
  "su",
  "doas",
  "rm",
  "rmdir",
  "dd",
  "mkfs",
  "chmod",
  "chown",
  "kill",
  "pkill",
  "killall",
  "curl",
  "wget",
  "xargs",
  "eval",
  "exec",
  "timeout",
  "nohup",
  "nice",
])

const UNSAFE_SHELL_CONSTRUCT_RE = /(\r|\n|&&|\|\||[;|<>`]|\$\(|<\(|>\(|\{\S*(?:,|\.\.)\S*\})/
const HIJACK_ENV_RE =
  /(?:^|\s)(?:PATH|HOME|LD_[A-Z0-9_]*|DYLD_[A-Z0-9_]*|BASH_ENV|ENV|GIT_CONFIG[A-Z0-9_]*|GIT_SSH_COMMAND|GIT_EXTERNAL_DIFF|NODE_OPTIONS|PYTHONPATH|LESSOPEN|PERL5OPT|RUBYOPT)=/

const PLAIN_TOKEN_RE = /^[A-Za-z0-9][A-Za-z0-9._:@/-]*$/
const PLAIN_SUBCMD_RE = /^[A-Za-z0-9][A-Za-z0-9._:-]*$/

export function isValidAgyPermissionRule(rule: string): boolean {
  const clean = String(rule || "").trim()
  if (!clean || clean.length > 512) return false
  return VALID_PERMISSION_RULE_RE.test(clean)
}

function tokenizeSimpleShell(command: string): string[] | null {
  const tokens: string[] = []
  let current = ""
  let quote: "'" | '"' | null = null
  let escaped = false

  for (let i = 0; i < command.length; i++) {
    const ch = command[i]!
    if (escaped) {
      current += ch
      escaped = false
      continue
    }
    if (quote === "'") {
      if (ch === "'") quote = null
      else current += ch
      continue
    }
    if (quote === '"') {
      if (ch === "\\") {
        escaped = true
      } else if (ch === '"') {
        quote = null
      } else {
        current += ch
      }
      continue
    }
    if (ch === "\\") {
      escaped = true
      continue
    }
    if (ch === "'" || ch === '"') {
      quote = ch
      continue
    }
    if (/\s/.test(ch)) {
      if (current) {
        tokens.push(current)
        current = ""
      }
      continue
    }
    current += ch
  }
  if (quote !== null || escaped) return null
  if (current) tokens.push(current)
  return tokens
}

function deriveCommandPersistRule(rawCommand: string): PersistPermissionRule | null {
  const cmd = String(rawCommand || "").trim()
  if (!cmd || cmd.includes("\n") || cmd.includes("\r") || cmd.includes(")")) {
    return null
  }

  const buildExact = (): PersistPermissionRule | null => {
    const rule = `command(${cmd})`
    if (!isValidAgyPermissionRule(rule)) return null
    return {
      rule,
      label: `Yes, and always allow '${truncateText(cmd, 48)}' (Persist to settings.json)`,
      description: `Saves ${truncateText(rule, 72)} to ~/.gemini/antigravity-cli/settings.json`,
    }
  }

  const buildPrefix = (prefix: string): PersistPermissionRule | null => {
    const rule = `command(${prefix})`
    if (!isValidAgyPermissionRule(rule)) return null
    return {
      rule,
      label: `Yes, and always allow for commands that start with '${prefix}' (Persist to settings.json)`,
      description: `Saves ${rule} to ~/.gemini/antigravity-cli/settings.json`,
    }
  }

  if (UNSAFE_SHELL_CONSTRUCT_RE.test(cmd) || HIJACK_ENV_RE.test(cmd)) {
    return buildExact()
  }

  const tokens = tokenizeSimpleShell(cmd)
  if (!tokens || tokens.length === 0) {
    return buildExact()
  }

  const first = tokens[0]!
  // Leading KEY=val env assignment -> never strip or broaden
  if (/^[A-Za-z_][A-Za-z0-9_]*=/.test(first) || !PLAIN_TOKEN_RE.test(first)) {
    return buildExact()
  }

  const baseCmd = path.basename(first).toLowerCase()
  if (EXACT_ONLY_COMMANDS.has(baseCmd)) {
    return buildExact()
  }

  if (SUBCOMMAND_CLIS.has(baseCmd)) {
    const second = tokens[1]
    if (!second || second.startsWith("-") || !PLAIN_SUBCMD_RE.test(second)) {
      return buildExact()
    }
    if (RUN_SCRIPT_CLIS.has(baseCmd) && second === "run") {
      const script = tokens[2]
      if (script && !script.startsWith("-") && PLAIN_SUBCMD_RE.test(script)) {
        return buildPrefix(`${first} run ${script}`)
      }
      return buildExact()
    }
    return buildPrefix(`${first} ${second}`)
  }

  return buildPrefix(first)
}

function extractMcpRuleTarget(pi: PendingInteraction): string | null {
  const candidates = [
    typeof (pi as { toolName?: unknown }).toolName === "string" ? String((pi as { toolName?: string }).toolName) : "",
    pi.target || "",
  ]
  for (const raw of candidates) {
    const clean = raw.trim()
    if (!clean || clean.includes(")") || clean.includes("\n") || clean.includes("\r")) continue
    if (/^[A-Za-z0-9._-]+\/[A-Za-z0-9._:-]+$/.test(clean)) {
      return clean
    }
    const mcpMatch = clean.match(/^mcp__([A-Za-z0-9._-]+)__([A-Za-z0-9._:-]+)$/)
    if (mcpMatch) {
      return `${mcpMatch[1]}/${mcpMatch[2]}`
    }
  }
  return null
}

/**
 * Derives an official Antigravity CLI `action(target)` allow rule that matches
 * `agy`'s `Persist to settings.json` prompt option.
 *
 * Returns `null` when `agy acp` already supplied a native `allow_always` / persistent
 * scope option, or when no safe, parseable rule can be derived.
 */
export function derivePersistRule(pi: PendingInteraction): PersistPermissionRule | null {
  const opts = Array.isArray(pi.options) ? pi.options : []
  const hasNativeAlways = opts.some((o) => {
    const kind = String((o as { kind?: unknown }).kind || "").toLowerCase()
    return kind === "allow_always" || (!o.isDeny && Number(o.scope || 0) >= 2)
  })
  if (hasNativeAlways) return null

  if (pi.type === "run_command") {
    return deriveCommandPersistRule(pi.target || "")
  }

  if (pi.type === "edit_file" || pi.type === "read_file") {
    const target = String(pi.target || "").trim()
    if (!target || target.includes(")") || target.includes("\n") || target.includes("\r")) return null
    const action = pi.type === "edit_file" ? "write_file" : "read_file"
    const rule = `${action}(${target})`
    if (!isValidAgyPermissionRule(rule)) return null
    const verb = pi.type === "edit_file" ? "editing" : "reading"
    const shortName = path.basename(target) || target
    return {
      rule,
      label: `Yes, and always allow ${verb} '${truncateText(shortName, 40)}' (Persist to settings.json)`,
      description: `Saves ${truncateText(rule, 72)} to ~/.gemini/antigravity-cli/settings.json`,
    }
  }

  if (pi.type === "fetch_url") {
    const rawTarget = String(pi.target || "").trim()
    if (!rawTarget) return null
    let host = ""
    try {
      const parsed = new URL(rawTarget.includes("://") ? rawTarget : `https://${rawTarget}`)
      host = parsed.hostname
    } catch {
      return null
    }
    if (!host || host.includes(")")) return null
    const rule = `read_url(${host})`
    if (!isValidAgyPermissionRule(rule)) return null
    return {
      rule,
      label: `Yes, and always allow '${host}' (Persist to settings.json)`,
      description: `Saves ${rule} to ~/.gemini/antigravity-cli/settings.json`,
    }
  }

  const mcpTarget = extractMcpRuleTarget(pi)
  if (mcpTarget) {
    const rule = `mcp(${mcpTarget})`
    if (!isValidAgyPermissionRule(rule)) return null
    return {
      rule,
      label: `Yes, and always allow '${mcpTarget}' (Persist to settings.json)`,
      description: `Saves ${rule} to ~/.gemini/antigravity-cli/settings.json`,
    }
  }

  return null
}

export function getDefaultAgySettingsPath(): string {
  return path.join(os.homedir(), ".gemini", "antigravity-cli", "settings.json")
}

/**
 * Atomically appends an official Antigravity CLI `permissions.allow` rule to
 * `~/.gemini/antigravity-cli/settings.json` while preserving all existing keys.
 * Refuses to overwrite invalid/corrupted JSON files.
 */
export function persistAgyPermissionAllowRule(
  rule: string,
  opts: { settingsPath?: string } = {},
): { added: boolean; rule: string; path: string } {
  const cleanRule = String(rule || "").trim()
  if (!isValidAgyPermissionRule(cleanRule)) {
    throw new Error(`Invalid Antigravity permission rule: "${cleanRule}"`)
  }

  const settingsPath = opts.settingsPath?.trim() || getDefaultAgySettingsPath()
  let root: Record<string, unknown> = {}
  let fileMode: number | undefined

  if (fs.existsSync(settingsPath)) {
    try {
      fileMode = fs.statSync(settingsPath).mode & 0o777
    } catch {}
    const raw = fs.readFileSync(settingsPath, "utf8")
    const trimmed = raw.trim()
    if (trimmed) {
      let parsed: unknown
      try {
        parsed = JSON.parse(trimmed)
      } catch (err) {
        throw new Error(
          `Cannot update ${settingsPath}: existing file is not valid JSON (${err instanceof Error ? err.message : String(err)})`,
        )
      }
      if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
        throw new Error(`Cannot update ${settingsPath}: root JSON value must be an object`)
      }
      root = { ...(parsed as Record<string, unknown>) }
    }
  }

  const existingPerms =
    root.permissions && typeof root.permissions === "object" && !Array.isArray(root.permissions)
      ? { ...(root.permissions as Record<string, unknown>) }
      : {}

  const existingAllow = Array.isArray(existingPerms.allow)
    ? existingPerms.allow.filter((item): item is string => typeof item === "string")
    : []

  if (existingAllow.includes(cleanRule)) {
    return { added: false, rule: cleanRule, path: settingsPath }
  }

  existingPerms.allow = [...existingAllow, cleanRule]
  root.permissions = existingPerms

  fs.mkdirSync(path.dirname(settingsPath), { recursive: true })
  const tmpPath = `${settingsPath}.tmp-${process.pid}-${Math.random().toString(36).slice(2, 8)}`
  fs.writeFileSync(tmpPath, `${JSON.stringify(root, null, 2)}\n`, {
    encoding: "utf8",
    mode: fileMode ?? 0o600,
  })
  try {
    fs.renameSync(tmpPath, settingsPath)
  } catch (err) {
    try {
      fs.unlinkSync(tmpPath)
    } catch {}
    throw err
  }

  return { added: true, rule: cleanRule, path: settingsPath }
}

export type AgyPermissionBucket = "allow" | "deny" | "ask"

export interface AgyPermissionRulesSnapshot {
  path: string
  allow: string[]
  deny: string[]
  ask: string[]
}

/**
 * Reads `permissions.{allow,deny,ask}` rules from `~/.gemini/antigravity-cli/settings.json`.
 * Returns empty lists when the file does not exist yet; throws on invalid JSON.
 */
export function listAgyPermissionRules(
  opts: { settingsPath?: string } = {},
): AgyPermissionRulesSnapshot {
  const settingsPath = opts.settingsPath?.trim() || getDefaultAgySettingsPath()
  if (!fs.existsSync(settingsPath)) {
    return { path: settingsPath, allow: [], deny: [], ask: [] }
  }
  const raw = fs.readFileSync(settingsPath, "utf8").trim()
  if (!raw) {
    return { path: settingsPath, allow: [], deny: [], ask: [] }
  }
  let parsed: unknown
  try {
    parsed = JSON.parse(raw)
  } catch (err) {
    throw new Error(
      `Cannot read ${settingsPath}: file is not valid JSON (${err instanceof Error ? err.message : String(err)})`,
    )
  }
  if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
    throw new Error(`Cannot read ${settingsPath}: root JSON value must be an object`)
  }
  const perms = (parsed as Record<string, unknown>).permissions
  const permsObj = perms && typeof perms === "object" && !Array.isArray(perms) ? (perms as Record<string, unknown>) : {}
  const readList = (key: AgyPermissionBucket): string[] =>
    Array.isArray(permsObj[key])
      ? (permsObj[key] as unknown[]).filter((x): x is string => typeof x === "string" && x.trim().length > 0)
      : []

  return {
    path: settingsPath,
    allow: readList("allow"),
    deny: readList("deny"),
    ask: readList("ask"),
  }
}

/**
 * Atomically removes a single rule from `permissions.{allow|deny|ask}` in
 * `~/.gemini/antigravity-cli/settings.json` while preserving all other keys and permissions.
 */
export function removeAgyPermissionRule(
  bucket: AgyPermissionBucket,
  rule: string,
  opts: { settingsPath?: string } = {},
): { removed: boolean; bucket: AgyPermissionBucket; rule: string; path: string } {
  if (bucket !== "allow" && bucket !== "deny" && bucket !== "ask") {
    throw new Error(`Invalid permission bucket: "${String(bucket)}"`)
  }
  const cleanRule = String(rule || "").trim()
  const settingsPath = opts.settingsPath?.trim() || getDefaultAgySettingsPath()
  if (!cleanRule || !fs.existsSync(settingsPath)) {
    return { removed: false, bucket, rule: cleanRule, path: settingsPath }
  }

  let fileMode: number | undefined
  try {
    fileMode = fs.statSync(settingsPath).mode & 0o777
  } catch {}

  const raw = fs.readFileSync(settingsPath, "utf8").trim()
  if (!raw) {
    return { removed: false, bucket, rule: cleanRule, path: settingsPath }
  }

  let parsed: unknown
  try {
    parsed = JSON.parse(raw)
  } catch (err) {
    throw new Error(
      `Cannot update ${settingsPath}: existing file is not valid JSON (${err instanceof Error ? err.message : String(err)})`,
    )
  }
  if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
    throw new Error(`Cannot update ${settingsPath}: root JSON value must be an object`)
  }

  const root = { ...(parsed as Record<string, unknown>) }
  const permsObj =
    root.permissions && typeof root.permissions === "object" && !Array.isArray(root.permissions)
      ? { ...(root.permissions as Record<string, unknown>) }
      : null
  if (!permsObj || !Array.isArray(permsObj[bucket])) {
    return { removed: false, bucket, rule: cleanRule, path: settingsPath }
  }

  const existing = (permsObj[bucket] as unknown[]).filter((x): x is string => typeof x === "string")
  const filtered = existing.filter((item) => item !== cleanRule)
  if (filtered.length === existing.length) {
    return { removed: false, bucket, rule: cleanRule, path: settingsPath }
  }

  permsObj[bucket] = filtered
  root.permissions = permsObj

  const tmpPath = `${settingsPath}.tmp-${process.pid}-${Math.random().toString(36).slice(2, 8)}`
  fs.writeFileSync(tmpPath, `${JSON.stringify(root, null, 2)}\n`, {
    encoding: "utf8",
    mode: fileMode ?? 0o600,
  })
  try {
    fs.renameSync(tmpPath, settingsPath)
  } catch (err) {
    try {
      fs.unlinkSync(tmpPath)
    } catch {}
    throw err
  }

  return { removed: true, bucket, rule: cleanRule, path: settingsPath }
}
