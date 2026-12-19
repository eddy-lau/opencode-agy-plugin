import { spawnSync } from "node:child_process"

/**
 * Copy text to system clipboard using native OS binaries (never raw OSC 52 escapes).
 */
export function copyToClipboard(text: string): boolean {
  const candidates: Array<[string, string[]]> =
    process.platform === "darwin"
      ? [["pbcopy", []]]
      : process.platform === "win32"
        ? [["clip", []]]
        : [
            ["wl-copy", []],
            ["xclip", ["-selection", "clipboard"]],
            ["xsel", ["--clipboard", "--input"]],
          ]

  for (const [cmd, args] of candidates) {
    try {
      const res = spawnSync(cmd, args, {
        input: text,
        encoding: "utf8",
        stdio: ["pipe", "ignore", "ignore"],
        timeout: 1500,
      })
      if (res.status === 0) return true
    } catch {
      // try next candidate
    }
  }
  return false
}
