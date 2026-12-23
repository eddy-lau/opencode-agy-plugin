import type { AcpMcpServer } from "./acp/index.js"

interface OpenCodeMcpConfigLike {
  type?: string
  command?: ReadonlyArray<string>
  environment?: Record<string, string>
  url?: string
  headers?: Record<string, string>
  disabled?: boolean
}

/**
 * Converts OpenCode MCP server configurations (`ctx.mcp.transform` `editor.list()`)
 * into official ACP `mcpServers` entries (`stdio` or Streamable `http`).
 *
 * Disabled or malformed entries are skipped cleanly. Strictly opt-in via plugin
 * config `forwardMcpServers: true` so servers already configured in `agy`'s
 * `mcp_config.json` are never duplicated unexpectedly.
 */
export function convertOpenCodeMcpConfigsToAcp(
  entries: ReadonlyArray<readonly [string, unknown]>,
): AcpMcpServer[] {
  const out: AcpMcpServer[] = []
  const seen = new Set<string>()

  for (const [rawName, rawCfg] of entries) {
    const name = String(rawName || "").trim()
    if (!name || seen.has(name) || !rawCfg || typeof rawCfg !== "object") continue
    const cfg = rawCfg as OpenCodeMcpConfigLike
    if (cfg.disabled === true) continue

    if (cfg.type === "local" && Array.isArray(cfg.command) && cfg.command.length > 0) {
      const cmd = String(cfg.command[0] || "").trim()
      if (!cmd) continue
      const args = cfg.command.slice(1).map((a) => String(a))
      const env =
        cfg.environment && typeof cfg.environment === "object"
          ? Object.entries(cfg.environment).map(([k, v]) => ({
              name: String(k),
              value: String(v ?? ""),
            }))
          : []
      seen.add(name)
      out.push({ name, command: cmd, args, env })
      continue
    }

    if (cfg.type === "remote" && typeof cfg.url === "string" && cfg.url.trim()) {
      const url = cfg.url.trim()
      if (!/^https?:\/\//i.test(url)) continue
      const headers =
        cfg.headers && typeof cfg.headers === "object"
          ? Object.entries(cfg.headers).map(([k, v]) => ({
              name: String(k),
              value: String(v ?? ""),
            }))
          : []
      seen.add(name)
      out.push({ type: "http", name, url, headers })
    }
  }

  return out
}
