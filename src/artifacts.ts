import fs from "node:fs"
import os from "node:os"
import path from "node:path"

export type AgyArtifactKind = "markdown" | "text" | "binary"

export interface AgyArtifactSummary {
  name: string
  path: string
  kind: AgyArtifactKind
  sizeBytes: number
  updatedAt: string
  summary?: string
  userFacing?: boolean
  requestFeedback?: boolean
}

export interface AgyArtifactsListResult {
  cascadeId: string
  brainDir: string
  artifacts: AgyArtifactSummary[]
}

export interface AgyArtifactReadResult {
  cascadeId: string
  artifact: AgyArtifactSummary
  content: string
  isBinary: boolean
  truncated: boolean
  lineCount: number
}

const MAX_ARTIFACT_READ_BYTES = 512 * 1024

const MARKDOWN_EXTS = new Set([".md", ".markdown", ".mdx"])
const TEXT_EXTS = new Set([
  ".txt",
  ".json",
  ".jsonl",
  ".yaml",
  ".yml",
  ".toml",
  ".xml",
  ".html",
  ".htm",
  ".css",
  ".csv",
  ".tsv",
  ".svg",
  ".diff",
  ".patch",
  ".log",
  ".sh",
  ".bash",
  ".zsh",
  ".js",
  ".mjs",
  ".cjs",
  ".ts",
  ".tsx",
  ".jsx",
  ".py",
  ".rb",
  ".go",
  ".rs",
  ".java",
  ".kt",
  ".swift",
  ".c",
  ".h",
  ".cpp",
  ".hpp",
  ".sql",
  ".graphql",
  ".proto",
  ".ini",
  ".env",
])

const IGNORED_DIRS = new Set([".system_generated", ".user_uploaded", "scratch"])

export function isValidCascadeId(cascadeId: string): boolean {
  const clean = cascadeId.trim()
  if (!clean || clean.length > 160) return false
  if (clean.includes("/") || clean.includes("\\") || clean.includes("\0") || clean.includes("..")) {
    return false
  }
  return /^[a-zA-Z0-9._-]+$/.test(clean)
}

export function resolveAgyBrainDir(
  cascadeId: string,
  opts: { brainRoot?: string; homeDir?: string; appDataDir?: string } = {},
): string {
  const clean = cascadeId.trim()
  if (!isValidCascadeId(clean)) {
    throw new Error(`Invalid cascadeId: ${cascadeId}`)
  }
  if (opts.brainRoot) {
    return path.join(path.resolve(opts.brainRoot), clean)
  }
  const appDataDir =
    opts.appDataDir ||
    process.env.AGY_APP_DATA_DIR ||
    path.join(opts.homeDir || os.homedir(), ".gemini", "antigravity-cli")
  return path.join(path.resolve(appDataDir), "brain", clean)
}

export function classifyArtifactKind(name: string): AgyArtifactKind {
  const ext = path.extname(name).toLowerCase()
  if (MARKDOWN_EXTS.has(ext)) return "markdown"
  if (TEXT_EXTS.has(ext) || !ext) return "text"
  return "binary"
}

function isIgnoredArtifactEntry(name: string): boolean {
  if (!name || name.startsWith(".")) return true
  if (IGNORED_DIRS.has(name)) return true
  if (name.endsWith(".metadata.json")) return true
  if (/\.resolved(?:\.\d+)?$/i.test(name)) return true
  return false
}

interface ArtifactSidecarMetadata {
  summary?: string
  updatedAt?: string
  userFacing?: boolean
  requestFeedback?: boolean
}

function readSidecarMetadata(filePath: string): ArtifactSidecarMetadata {
  const metaPath = `${filePath}.metadata.json`
  try {
    if (!fs.existsSync(metaPath)) return {}
    const raw = fs.readFileSync(metaPath, "utf8")
    const parsed = JSON.parse(raw) as Record<string, unknown>
    if (!parsed || typeof parsed !== "object") return {}
    const out: ArtifactSidecarMetadata = {}
    if (typeof parsed.summary === "string" && parsed.summary.trim()) {
      out.summary = parsed.summary.trim()
    }
    if (typeof parsed.updatedAt === "string" && parsed.updatedAt.trim()) {
      out.updatedAt = parsed.updatedAt.trim()
    }
    if (typeof parsed.userFacing === "boolean") {
      out.userFacing = parsed.userFacing
    }
    if (typeof parsed.requestFeedback === "boolean") {
      out.requestFeedback = parsed.requestFeedback
    }
    return out
  } catch {
    return {}
  }
}

function buildArtifactSummary(name: string, fullPath: string, stat: fs.Stats): AgyArtifactSummary {
  const meta = readSidecarMetadata(fullPath)
  const updatedAt = meta.updatedAt || stat.mtime.toISOString()
  return {
    name,
    path: fullPath,
    kind: classifyArtifactKind(name),
    sizeBytes: stat.size,
    updatedAt,
    ...(meta.summary ? { summary: meta.summary } : {}),
    ...(typeof meta.userFacing === "boolean" ? { userFacing: meta.userFacing } : {}),
    ...(typeof meta.requestFeedback === "boolean" ? { requestFeedback: meta.requestFeedback } : {}),
  }
}

/**
 * Lists read-only Antigravity artifacts inside `~/.gemini/antigravity-cli/brain/<cascadeId>/`,
 * sorted newest-first by sidecar `updatedAt` (falling back to file mtime).
 */
export function listSessionArtifacts(
  cascadeId: string,
  opts: { brainRoot?: string; homeDir?: string; appDataDir?: string } = {},
): AgyArtifactsListResult {
  const cleanId = cascadeId.trim()
  const brainDir = resolveAgyBrainDir(cleanId, opts)
  if (!fs.existsSync(brainDir)) {
    return { cascadeId: cleanId, brainDir, artifacts: [] }
  }

  let dirStat: fs.Stats
  try {
    dirStat = fs.statSync(brainDir)
  } catch {
    return { cascadeId: cleanId, brainDir, artifacts: [] }
  }
  if (!dirStat.isDirectory()) {
    return { cascadeId: cleanId, brainDir, artifacts: [] }
  }

  const entries = fs.readdirSync(brainDir, { withFileTypes: true })
  const artifacts: AgyArtifactSummary[] = []

  for (const entry of entries) {
    if (isIgnoredArtifactEntry(entry.name)) continue
    if (!entry.isFile() && !entry.isSymbolicLink()) continue
    const fullPath = path.join(brainDir, entry.name)
    let stat: fs.Stats
    try {
      stat = fs.statSync(fullPath)
    } catch {
      continue
    }
    if (!stat.isFile()) continue
    artifacts.push(buildArtifactSummary(entry.name, fullPath, stat))
  }

  artifacts.sort((a, b) => {
    const cmp = String(b.updatedAt || "").localeCompare(String(a.updatedAt || ""))
    if (cmp !== 0) return cmp
    return a.name.localeCompare(b.name)
  })

  return { cascadeId: cleanId, brainDir, artifacts }
}

function bufferLooksBinary(buf: Buffer): boolean {
  const sampleLen = Math.min(buf.length, 4096)
  for (let i = 0; i < sampleLen; i++) {
    if (buf[i] === 0) return true
  }
  return false
}

/**
 * Safely reads a single artifact inside `~/.gemini/antigravity-cli/brain/<cascadeId>/`.
 * Rejects path traversal and symlinks escaping the session's brain directory.
 */
export function readSessionArtifact(
  cascadeId: string,
  name: string,
  opts: { brainRoot?: string; homeDir?: string; appDataDir?: string; maxBytes?: number } = {},
): AgyArtifactReadResult {
  const cleanId = cascadeId.trim()
  const cleanName = String(name || "").trim()
  if (
    !cleanName ||
    path.basename(cleanName) !== cleanName ||
    cleanName.includes("..") ||
    cleanName.includes("\0") ||
    isIgnoredArtifactEntry(cleanName)
  ) {
    throw new Error(`Invalid artifact name: ${name}`)
  }

  const brainDir = resolveAgyBrainDir(cleanId, opts)
  const fullPath = path.join(brainDir, cleanName)
  if (!fs.existsSync(fullPath)) {
    throw new Error(`Artifact not found: ${cleanName}`)
  }

  const realBrain = fs.realpathSync(brainDir)
  const realFile = fs.realpathSync(fullPath)
  const rel = path.relative(realBrain, realFile)
  if (!rel || rel.startsWith("..") || path.isAbsolute(rel)) {
    throw new Error(`Artifact path escapes session directory: ${cleanName}`)
  }

  const stat = fs.statSync(realFile)
  if (!stat.isFile()) {
    throw new Error(`Artifact is not a regular file: ${cleanName}`)
  }

  const artifact = buildArtifactSummary(cleanName, fullPath, stat)
  const maxBytes = Math.max(1024, opts.maxBytes ?? MAX_ARTIFACT_READ_BYTES)

  if (artifact.kind === "binary") {
    return {
      cascadeId: cleanId,
      artifact,
      content: "",
      isBinary: true,
      truncated: false,
      lineCount: 0,
    }
  }

  const truncated = stat.size > maxBytes
  const bytesToRead = Math.min(stat.size, maxBytes)
  const buf = Buffer.alloc(bytesToRead)
  const fd = fs.openSync(realFile, "r")
  try {
    if (bytesToRead > 0) {
      fs.readSync(fd, buf, 0, bytesToRead, 0)
    }
  } finally {
    fs.closeSync(fd)
  }

  if (bufferLooksBinary(buf)) {
    return {
      cascadeId: cleanId,
      artifact: { ...artifact, kind: "binary" },
      content: "",
      isBinary: true,
      truncated: false,
      lineCount: 0,
    }
  }

  const content = buf.toString("utf8")
  const lineCount = content.length === 0 ? 0 : content.split("\n").length
  return {
    cascadeId: cleanId,
    artifact,
    content,
    isBinary: false,
    truncated,
    lineCount,
  }
}
