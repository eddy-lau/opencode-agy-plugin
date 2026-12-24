import fs from "node:fs/promises"
import path from "node:path"
import { fileURLToPath, pathToFileURL } from "node:url"
import type {
  JSONValue,
  LanguageModelV3,
  LanguageModelV3CallOptions,
  LanguageModelV3Content,
  LanguageModelV3FilePart,
  LanguageModelV3FinishReason,
  LanguageModelV3GenerateResult,
  LanguageModelV3Prompt,
  LanguageModelV3StreamPart,
  LanguageModelV3StreamResult,
  LanguageModelV3Usage,
} from "@ai-sdk/provider"
import {
  canonicalizePath,
  createCascadeWatcher,
  fileUriToPath,
  formatUnifiedDiff,
  isActionableInteraction,
  isRecoverableTransportError,
  type AcpPromptBlock,
  type AcpToolDiff,
  type CascadeMessage,
  type CascadeWatcher,
  type GatewayClient,
  type MessagesPayload,
  type PendingInteraction,
} from "./acp/index.js"
import type {
  HandleAgyInteractionResult,
  HandleAgyProceedResult,
  HandleAgyTransportRecoveryResult,
} from "./interactions.ts"
import type { SessionMap } from "./session-map.ts"
import type { TrafficStore } from "./traffic.ts"

export const AGY_PROVIDER_ID = "agy"
export const AGY_AISDK_PACKAGE_NAME = "opencode-agy-plugin"
export const AGY_AISDK_PACKAGE = `aisdk:${AGY_AISDK_PACKAGE_NAME}`
export const AGY_DEFAULT_MODEL_ID = "default"

export const VALID_ACP_MODES = ["default", "accept-edits", "auto", "plan"] as const
export type AcpModeId = (typeof VALID_ACP_MODES)[number]

export function normalizeAcpMode(raw: string | null | undefined): AcpModeId | undefined {
  const clean = (raw || "").trim().toLowerCase()
  if ((VALID_ACP_MODES as readonly string[]).includes(clean)) {
    return clean as AcpModeId
  }
  return undefined
}

/**
 * Maps an OpenCode agent ID onto an explicit official `agy acp` mode ID when applicable.
 * Supports OpenCode's built-in `plan` agent as well as optional user-defined primary agents
 * (`default`, `accept-edits`, `auto`, `plan`, or `agy-*` prefixed variants).
 */
export function mapOpenCodeAgentToAcpMode(agentId: string | undefined): AcpModeId | undefined {
  const clean = (agentId || "").trim().toLowerCase()
  if (!clean) return undefined
  switch (clean) {
    case "plan":
    case "agy-plan":
      return "plan"
    case "accept-edits":
    case "agy-accept-edits":
      return "accept-edits"
    case "auto":
    case "agy-auto":
      return "auto"
    case "default":
    case "agy-default":
      return "default"
    default:
      return undefined
  }
}

export interface ResolveTurnModeInput {
  opencodeAgent?: string
  lastSyncedAgent?: string
  opencodeVariant?: string
  lastSyncedVariant?: string
  explicitPendingMode?: string
  currentAcpMode?: string | null
  preferredNonPlanMode?: string
}

/**
 * Resolves which official ACP mode (`default` | `accept-edits` | `auto` | `plan`)
 * should be applied via `session/set_mode` before sending a turn.
 *
 * 1-to-1 UI mapping on `agy/*` models:
 * - `Shift+Tab` (`Build` <-> `Plan`) owns plan mode (`Plan` -> `plan`, `Build` -> execution mode).
 * - `Ctrl+T` model variants cycle execution modes (`accept-edits`, `auto`, or cleared -> `default`).
 * - `/agy-mode` sets any of the 4 official modes directly and syncs the OpenCode agent + variant.
 *
 * Precedence:
 * 1. Explicit `/agy-mode` pending since the last turn.
 * 2. Entering `plan` agent (`Shift+Tab` -> `Plan` or turn 1 in `Plan`) -> always `plan`.
 * 3. Native OpenCode `Ctrl+T` execution variant change (`accept-edits`, `auto`, or cleared -> `default`).
 * 4. OpenCode agent transition (custom primary mode agent, or leaving `plan` -> `build` restoring `nonPlanMode`).
 * 5. Otherwise preserves the session's active ACP mode without fighting explicit commands.
 */
export function resolveTurnMode(input: ResolveTurnModeInput): AcpModeId | undefined {
  const agent = (input.opencodeAgent || "").trim().toLowerCase()
  const prevAgent = (input.lastSyncedAgent || "").trim().toLowerCase()
  const variant = normalizeAcpMode(input.opencodeVariant)
  const prevVariant = normalizeAcpMode(input.lastSyncedVariant)
  const pending = normalizeAcpMode(input.explicitPendingMode)
  const current = normalizeAcpMode(input.currentAcpMode)
  const nonPlanCandidate = normalizeAcpMode(input.preferredNonPlanMode)
  const nonPlan: AcpModeId = nonPlanCandidate && nonPlanCandidate !== "plan" ? nonPlanCandidate : "default"

  if (pending) {
    return current === pending ? undefined : pending
  }

  if (agent === "plan" && agent !== prevAgent) {
    return current === "plan" ? undefined : "plan"
  }

  const variantStr = variant || ""
  const prevVariantStr = prevVariant || ""
  if (agent !== "plan" && variantStr !== prevVariantStr) {
    if (variant) {
      return current === variant ? undefined : variant
    }
    if (prevVariant) {
      return current === "default" ? undefined : "default"
    }
  }

  if (agent && agent !== prevAgent) {
    const exactMode = mapOpenCodeAgentToAcpMode(agent)
    if (exactMode) {
      return current === exactMode ? undefined : exactMode
    }
    if (prevAgent === "plan") {
      const restore = variant && variant !== "plan" ? variant : nonPlan
      return current === restore ? undefined : restore
    }
  }

  return undefined
}

export interface AgyToolDetailLike {
  name?: string
  summary?: string
  status?: string
  duration?: number
  stepIndex?: number
  kind?: string
  prefix?: string
  fileUri?: string
  fileName?: string
  startLine?: number
  endLine?: number
  output?: string
  diffs?: AcpToolDiff[]
}

export interface AgyProviderInteractionArgs {
  sessionID: string
  cascadeId: string
  trajectoryId: string
  interaction: PendingInteraction
  signal: AbortSignal
}

export interface AgyProviderProceedArgs {
  sessionID: string
  cascadeId: string
  proceedArtifactUri: string
  model?: string
  signal: AbortSignal
}

export interface AgyProviderTransportRecoveryArgs {
  sessionID: string
  cascadeId: string
  errorMessage: string
  model?: string
  signal: AbortSignal
}

export interface AgyProviderSdkOptions {
  client: GatewayClient
  sessionMap: SessionMap
  workspaceDir: string
  handleInteraction?: (args: AgyProviderInteractionArgs) => Promise<HandleAgyInteractionResult>
  handleProceed?: (args: AgyProviderProceedArgs) => Promise<HandleAgyProceedResult>
  handleTransportRecovery?: (args: AgyProviderTransportRecoveryArgs) => Promise<HandleAgyTransportRecoveryResult>
  onSessionBound?: (info: { sessionID: string; cascadeId: string; trajectoryId: string }) => void
  onTitleDiscovered?: (info: {
    sessionID: string
    cascadeId: string
    title: string
    previousAcpTitle?: string
  }) => void
  onAutoFallbackTitle?: (info: { sessionID: string; title: string }) => void
  onModeChanged?: (info: { sessionID: string; cascadeId: string; mode: string }) => void
  consumePendingMode?: (sessionID: string) => string | undefined
  onThoughtLevelChanged?: (info: { sessionID: string; cascadeId: string; thoughtLevel: string }) => void
  consumePendingThoughtLevel?: (sessionID: string) => string | undefined
  onContextMeterObserved?: (info: {
    modelId: string
    maxTokens: number
    usedTokens?: number
    cascadeId: string
    sessionID?: string
  }) => void
  onInteractionPending?: (info: {
    sessionID: string
    cascadeId: string
    interaction?: PendingInteraction
    proceedArtifactUri?: string
  }) => void
  onInteractionCleared?: (info: {
    sessionID: string
    cascadeId: string
    previousKey?: string
  }) => void
  /** Returns true when `sessionID` is an OpenCode child/subagent session (`parentID` set and not a fork). */
  isSubagentSession?: (sessionID: string) => Promise<boolean>
  /** Awaits any in-flight `session/fork` binding for `sessionID` before opening a turn. */
  awaitPendingFork?: (sessionID: string) => Promise<void>
  /** Optional shared sync state (e.g. pooled across hot reloads so in-flight turns remain steerable/abortable). */
  sharedSyncState?: SharedModeSyncState
  createWatcherFn?: typeof createCascadeWatcher
  activePollMs?: number
  idlePollMs?: number
  settleMs?: number
  emptySettleMs?: number
  startTimeoutMs?: number
  preferWs?: boolean
  traffic?: TrafficStore
  log?: (message: string) => void
}

export interface AgyProviderSdk {
  languageModel(modelId: string): LanguageModelV3
  chat(modelId: string): LanguageModelV3
  abortSessionTurn(sessionID: string): boolean
  isTurnActive(sessionID: string): boolean
}

interface TrackedAgyTool {
  key: string
  msgId?: string
  callId: string
  toolName: string
  title: string
  inputJson: string
  started: boolean
  called: boolean
  finished: boolean
  lastStatus: string
  lastResult: string
}

const TERMINAL_TOOL_STATUSES = new Set([
  "completed",
  "complete",
  "done",
  "success",
  "succeeded",
  "failed",
  "error",
  "cancelled",
  "canceled",
  "stopped",
])

const ERROR_TOOL_STATUSES = new Set(["failed", "error", "cancelled", "canceled", "stopped"])

function makeCompletionId(): string {
  return `agy-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`
}

function getHeader(headers: Record<string, string | undefined> | undefined, name: string): string {
  if (!headers) return ""
  const target = name.toLowerCase()
  for (const [k, v] of Object.entries(headers)) {
    if (k.toLowerCase() === target && typeof v === "string") {
      return v.trim()
    }
  }
  return ""
}

function safeJsonStringify(value: unknown): string {
  try {
    return JSON.stringify(value)
  } catch {
    return "{}"
  }
}

function oneLine(text: string | undefined, max = 100): string {
  const clean = String(text || "").replace(/\s+/g, " ").trim()
  if (clean.length <= max) return clean
  return `${clean.slice(0, Math.max(1, max - 1))}…`
}

function toolDetailKey(msgId: string, rawDetail: unknown, idx: number): string {
  const td = (rawDetail && typeof rawDetail === "object" ? rawDetail : {}) as AgyToolDetailLike
  return typeof td.stepIndex === "number" && Number.isFinite(td.stepIndex)
    ? `${msgId}:step:${td.stepIndex}`
    : `${msgId}:idx:${idx}`
}

function stripSystemReminders(text: string): string {
  return text.replace(/<system-reminder>[\s\S]*?<\/system-reminder>/gi, "").trim()
}

const ACP_MAX_ATTACHMENT_BYTES = 20 * 1024 * 1024 // 20 MiB per attachment (per agy acp docs)
const ACP_MAX_TOTAL_INLINE_BYTES = 30 * 1024 * 1024 // 30 MiB total inline media per prompt
const MAX_TOOL_RESULT_OUTPUT_CHARS = 6_000

const TEXT_MIME_EXACT = new Set([
  "application/json",
  "application/xml",
  "application/javascript",
  "application/typescript",
  "application/x-javascript",
  "application/x-typescript",
  "application/x-yaml",
  "application/yaml",
  "application/toml",
  "application/x-sh",
  "application/sql",
  "application/graphql",
])

function isTextMimeType(mime: string): boolean {
  const clean = mime.split(";")[0]!.trim().toLowerCase()
  if (!clean) return false
  if (clean.startsWith("text/")) return true
  if (TEXT_MIME_EXACT.has(clean)) return true
  if (clean.endsWith("+json") || clean.endsWith("+xml")) return true
  return false
}

function guessMimeFromName(nameOrPath: string): string {
  const ext = path.extname(nameOrPath).toLowerCase()
  switch (ext) {
    case ".png":
      return "image/png"
    case ".jpg":
    case ".jpeg":
      return "image/jpeg"
    case ".webp":
      return "image/webp"
    case ".gif":
      return "image/gif"
    case ".wav":
      return "audio/wav"
    case ".mp3":
      return "audio/mpeg"
    case ".ogg":
      return "audio/ogg"
    case ".m4a":
      return "audio/mp4"
    case ".flac":
      return "audio/flac"
    case ".pdf":
      return "application/pdf"
    case ".json":
      return "application/json"
    case ".md":
      return "text/markdown"
    case ".ts":
    case ".tsx":
    case ".js":
    case ".jsx":
    case ".py":
    case ".txt":
    case ".yml":
    case ".yaml":
    case ".toml":
    case ".csv":
      return "text/plain"
    default:
      return "application/octet-stream"
  }
}

function parseDataUri(raw: string): { mimeType?: string; base64: string; isBase64: boolean } | null {
  const m = raw.match(/^data:([^;,]*)(;base64)?,([\s\S]*)$/i)
  if (!m) return null
  const mimeType = m[1]?.trim() || undefined
  const isBase64 = Boolean(m[2])
  const body = m[3] ?? ""
  if (isBase64) {
    return { mimeType, base64: body.replace(/\s+/g, ""), isBase64: true }
  }
  const decoded = decodeURIComponent(body)
  return { mimeType, base64: Buffer.from(decoded, "utf8").toString("base64"), isBase64: false }
}

function estimateBase64Bytes(b64: string): number {
  const len = b64.length
  const padding = b64.endsWith("==") ? 2 : b64.endsWith("=") ? 1 : 0
  return Math.max(0, Math.floor((len * 3) / 4) - padding)
}

function makeAttachmentUri(filename?: string, explicitUri?: string): string {
  if (explicitUri) return explicitUri
  const clean = (filename || "attachment").trim()
  if (!clean) return "file:///attachment"
  if (/^[a-zA-Z][a-zA-Z0-9+.-]*:/.test(clean)) return clean
  if (path.isAbsolute(clean)) return pathToFileURL(clean).href
  return `file:///${encodeURI(clean.replace(/^\/+/, ""))}`
}

async function convertFileAttachmentToAcpBlock(
  input: {
    data?: Uint8Array | string | URL
    mediaType?: string
    filename?: string
    uri?: string
  },
  budget: { remainingBytes: number },
): Promise<{ block: AcpPromptBlock | null; label: string }> {
  const filename = input.filename?.trim() || ""
  let explicitUri = input.uri?.trim() || ""
  let mimeType = (input.mediaType || "").trim()
  let base64: string | null = null
  let byteLen = 0

  const rawData = input.data
  if (rawData instanceof Uint8Array) {
    byteLen = rawData.byteLength
    if (byteLen <= ACP_MAX_ATTACHMENT_BYTES && byteLen <= budget.remainingBytes) {
      base64 = Buffer.from(rawData).toString("base64")
    }
  } else if (rawData instanceof URL) {
    explicitUri = rawData.toString()
  } else if (typeof rawData === "string") {
    const trimmed = rawData.trim()
    const parsedData = parseDataUri(trimmed)
    if (parsedData) {
      if (!mimeType && parsedData.mimeType) mimeType = parsedData.mimeType
      byteLen = estimateBase64Bytes(parsedData.base64)
      if (byteLen <= ACP_MAX_ATTACHMENT_BYTES && byteLen <= budget.remainingBytes) {
        base64 = parsedData.base64
      }
    } else if (/^(file|https?):\/\//i.test(trimmed)) {
      explicitUri = trimmed
    } else if (trimmed) {
      const compact = trimmed.replace(/\s+/g, "")
      byteLen = estimateBase64Bytes(compact)
      if (byteLen <= ACP_MAX_ATTACHMENT_BYTES && byteLen <= budget.remainingBytes) {
        base64 = compact
      }
    }
  }

  // If we only have a `file://` URI, read it inline when within ACP limits (otherwise fall back to resource_link)
  if (!base64 && explicitUri.startsWith("file://")) {
    try {
      const localPath = fileURLToPath(explicitUri)
      const stat = await fs.stat(localPath)
      byteLen = stat.size
      if (!mimeType) mimeType = guessMimeFromName(filename || localPath)
      if (stat.isFile() && byteLen <= ACP_MAX_ATTACHMENT_BYTES && byteLen <= budget.remainingBytes) {
        const buf = await fs.readFile(localPath)
        base64 = buf.toString("base64")
      }
    } catch {
      // File may not exist locally or be unreadable; fall back to resource_link below
    }
  }

  if (!mimeType) {
    mimeType = guessMimeFromName(filename || explicitUri)
  }

  const label = filename || (explicitUri ? path.basename(explicitUri) || explicitUri : mimeType || "file")
  const normMime = mimeType.split(";")[0]!.trim().toLowerCase()

  if (!base64) {
    if (explicitUri) {
      return {
        block: {
          type: "resource_link",
          uri: explicitUri,
          name: label,
          ...(normMime ? { mimeType: normMime } : {}),
          ...(byteLen > 0 ? { size: byteLen } : {}),
        },
        label,
      }
    }
    if (byteLen > ACP_MAX_ATTACHMENT_BYTES || byteLen > budget.remainingBytes) {
      return {
        block: {
          type: "text",
          text: `[Attachment omitted: ${label} exceeds ACP inline media limit]`,
        },
        label,
      }
    }
    return {
      block: {
        type: "text",
        text: `[Attached file: ${label}]`,
      },
      label,
    }
  }

  budget.remainingBytes = Math.max(0, budget.remainingBytes - byteLen)

  if (normMime.startsWith("image/")) {
    return {
      block: {
        type: "image",
        mimeType: normMime,
        data: base64,
        ...(explicitUri ? { uri: explicitUri } : {}),
      },
      label,
    }
  }

  if (normMime.startsWith("audio/")) {
    return {
      block: {
        type: "audio",
        mimeType: normMime,
        data: base64,
      },
      label,
    }
  }

  const resourceUri = makeAttachmentUri(filename, explicitUri)
  if (isTextMimeType(normMime)) {
    const text = Buffer.from(base64, "base64").toString("utf8")
    return {
      block: {
        type: "resource",
        resource: {
          uri: resourceUri,
          mimeType: normMime,
          text,
        },
      },
      label,
    }
  }

  return {
    block: {
      type: "resource",
      resource: {
        uri: resourceUri,
        mimeType: normMime || "application/octet-stream",
        blob: base64,
      },
    },
    label,
  }
}

export interface ExtractedUserPromptPayload {
  text: string
  blocks: AcpPromptBlock[]
  attachmentLabels: string[]
}

/**
 * Converts OpenCode `PromptInput` / `SessionInbox` user text + file attachments
 * directly into official ACP `ContentBlock[]` (used for mid-turn live steering).
 */
export async function buildAcpPromptBlocksFromFiles(
  rawText: string,
  files?: ReadonlyArray<{
    uri?: string
    data?: string
    mime?: string
    name?: string
    source?: { type: "inline" } | { type: "uri"; uri: string }
  }>,
): Promise<ExtractedUserPromptPayload> {
  const blocks: AcpPromptBlock[] = []
  const attachmentLabels: string[] = []
  const cleanedText = stripSystemReminders(String(rawText || ""))
  if (cleanedText) {
    blocks.push({ type: "text", text: cleanedText })
  }

  const budget = { remainingBytes: ACP_MAX_TOTAL_INLINE_BYTES }
  for (const f of Array.isArray(files) ? files : []) {
    const uri = f.uri || (f.source?.type === "uri" ? f.source.uri : undefined)
    const converted = await convertFileAttachmentToAcpBlock(
      {
        data: f.data,
        uri,
        mediaType: f.mime,
        filename: f.name,
      },
      budget,
    )
    if (converted.block) blocks.push(converted.block)
    if (converted.label) attachmentLabels.push(converted.label)
  }

  return { text: cleanedText, blocks, attachmentLabels }
}

/**
 * Extracts the latest user message text AND official ACP multimodal `ContentBlock[]`
 * (images, audio, embedded text/binary resources, resource links) from an AI SDK v3
 * prompt array, stripping injected OpenCode `<system-reminder>` tags.
 */
export async function extractUserPromptPayload(
  prompt: LanguageModelV3Prompt,
): Promise<ExtractedUserPromptPayload> {
  for (let i = prompt.length - 1; i >= 0; i--) {
    const msg = prompt[i]
    if (!msg || msg.role !== "user") continue
    const textParts: string[] = []
    const blocks: AcpPromptBlock[] = []
    const attachmentLabels: string[] = []
    const budget = { remainingBytes: ACP_MAX_TOTAL_INLINE_BYTES }

    for (const part of msg.content) {
      if (part.type === "text" && typeof part.text === "string") {
        const stripped = stripSystemReminders(part.text)
        if (stripped) {
          textParts.push(stripped)
          blocks.push({ type: "text", text: stripped })
        }
      } else if (part.type === "file") {
        const filePart = part as LanguageModelV3FilePart
        const converted = await convertFileAttachmentToAcpBlock(
          {
            data: filePart.data,
            mediaType: filePart.mediaType,
            filename: filePart.filename,
          },
          budget,
        )
        if (converted.block) blocks.push(converted.block)
        if (converted.label) attachmentLabels.push(converted.label)
      }
    }

    const primary = textParts.join("\n\n").trim()
    return { text: primary, blocks, attachmentLabels }
  }
  return { text: "", blocks: [], attachmentLabels: [] }
}

/**
 * Synchronous text-only extractor (preserved for auxiliary/title calls and existing callers).
 */
export function extractUserPrompt(prompt: LanguageModelV3Prompt): string {
  for (let i = prompt.length - 1; i >= 0; i--) {
    const msg = prompt[i]
    if (!msg || msg.role !== "user") continue
    const textParts: string[] = []
    const attachmentNotes: string[] = []

    for (const part of msg.content) {
      if (part.type === "text" && typeof part.text === "string") {
        const stripped = stripSystemReminders(part.text)
        if (stripped) textParts.push(stripped)
      } else if (part.type === "file") {
        const filename = part.filename?.trim()
        const urlHint = part.data instanceof URL ? part.data.toString() : ""
        const label = filename || urlHint || part.mediaType || "file"
        attachmentNotes.push(`[Attached file: ${label}]`)
      }
    }

    const primary = textParts.join("\n\n").trim()
    if (attachmentNotes.length > 0) {
      return primary ? `${primary}\n\n${attachmentNotes.join("\n")}` : attachmentNotes.join("\n")
    }
    return primary
  }
  return ""
}

/**
 * Formats a concise, read-only Markdown recap of prior `agy` turns for the Option A
 * attached-session replay fallback (zero LLM calls, zero ACP mutations).
 */
export function formatAttachedSessionRecap(
  snap: MessagesPayload,
  opts: { maxMessages?: number; maxChars?: number } = {},
): string {
  const maxMessages = opts.maxMessages ?? 20
  const maxChars = opts.maxChars ?? 12_000
  const all = Array.isArray(snap.messages) ? snap.messages : []
  const shortId = (snap.cascadeId || "").slice(0, 8) || "session"
  const modeNote = snap.currentModeId ? ` · mode: \`${snap.currentModeId}\`` : ""
  const omitted = Math.max(0, all.length - maxMessages)
  const slice = omitted > 0 ? all.slice(all.length - maxMessages) : all

  const lines: string[] = [
    `> Attached Antigravity session \`${shortId}\` · ${snap.totalMessages || all.length} messages${modeNote}${
      omitted > 0 ? ` (showing latest ${slice.length}, ${omitted} earlier omitted)` : ""
    }`,
  ]

  let usedChars = lines[0]!.length
  for (const m of slice) {
    let block = ""
    if (m.type === "user") {
      const body = String(m.text || m.content || "").trim()
      if (body) block = `**You:** ${body}`
    } else if (m.type === "tools") {
      const names = Array.isArray(m.toolNames) ? [...new Set(m.toolNames)].slice(0, 5).join(", ") : ""
      const count = m.toolCount ?? (Array.isArray(m.toolDetails) ? m.toolDetails.length : 1)
      const label = names || m.focusText || m.text || "tools"
      block = `_Tools (${count}): ${oneLine(label, 100)}_`
    } else if (m.type === "step_plan" && Array.isArray(m.stepPlan?.items)) {
      const done = m.stepPlan.items.filter((i) => i.status === "done" || i.status === "completed").length
      block = `_Plan checklist: ${done}/${m.stepPlan.items.length} done_`
    } else if (m.type === "error") {
      const body = String(m.text || "").trim()
      if (body) block = `**Error:** ${body}`
    } else if (m.type !== "thinking") {
      const body = String(m.text || m.content || "").trim()
      if (body) block = `**Antigravity:** ${body}`
    }

    if (!block) continue
    if (usedChars + block.length + 2 > maxChars) {
      const remaining = Math.max(120, maxChars - usedChars - 40)
      lines.push(`${block.slice(0, remaining)}…`)
      lines.push("_(history recap truncated)_")
      break
    }
    lines.push(block)
    usedChars += block.length + 2
  }

  return lines.join("\n\n")
}

const OPENCODE_DEFAULT_TITLE_RE =
  /^(?:New session|Child session)(?:\s*-\s*\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d+)?Z)?$/i
const AGY_PLACEHOLDER_TITLE_RE = /^agy [a-f0-9]{8}$/i

export function isPlaceholderSessionTitle(title: string | undefined | null): boolean {
  const trimmed = typeof title === "string" ? title.trim() : ""
  if (!trimmed) return true
  if (trimmed === "(untitled)" || trimmed === "Untitled" || trimmed === "Antigravity session") {
    return true
  }
  return OPENCODE_DEFAULT_TITLE_RE.test(trimmed) || AGY_PLACEHOLDER_TITLE_RE.test(trimmed)
}

export function shouldApplyDiscoveredAcpTitle(args: {
  discoveredTitle: string
  currentOpenCodeTitle?: string | null
  previousAcpTitle?: string | null
  autoFallbackTitle?: string | null
  titleLocked?: boolean
}): boolean {
  const next = args.discoveredTitle.trim()
  if (!next || isPlaceholderSessionTitle(next)) return false
  if (args.titleLocked) return false

  const current = typeof args.currentOpenCodeTitle === "string" ? args.currentOpenCodeTitle.trim() : ""
  if (current === next) return false
  if (isPlaceholderSessionTitle(current)) return true
  if (args.autoFallbackTitle && current === args.autoFallbackTitle.trim()) return true
  if (args.previousAcpTitle && current === args.previousAcpTitle.trim()) return true
  return false
}

function deriveFallbackTitle(promptText: string): string {
  const firstLine = promptText.split(/\r?\n/).find((l) => l.trim()) || "Antigravity session"
  return oneLine(firstLine, 60) || "Antigravity session"
}

export interface OpenCodeTokenUsageLike {
  input: number
  output: number
  reasoning: number
  cache: {
    read: number
    write: number
  }
}

export function mapContextMeterUsage(
  contextMeter: Record<string, unknown> | null | undefined,
  promptChars: number,
  outputChars: number,
  reasoningChars: number,
): LanguageModelV3Usage {
  if (contextMeter && typeof contextMeter === "object") {
    const num = (k: string): number | undefined => {
      const v = contextMeter[k]
      return typeof v === "number" && Number.isFinite(v) ? v : undefined
    }
    const used = num("usedTokens")
    const rawInput = num("inputTokens")
    const cacheRead = num("cacheReadTokens")
    const outputTotal = num("outputTokens")
    const reasoning = num("thinkingTokens")

    // `usedTokens` is total live context window occupancy whereas `inputTokens`
    // may reflect only the last turn's uncached input (often < `cacheReadTokens`).
    let inputTotal: number | undefined
    if (used !== undefined) {
      inputTotal = used
    } else if (rawInput !== undefined && cacheRead !== undefined && rawInput < cacheRead) {
      inputTotal = rawInput + cacheRead
    } else {
      inputTotal = rawInput ?? cacheRead
    }

    if (inputTotal !== undefined || outputTotal !== undefined) {
      const effectiveCacheRead =
        cacheRead !== undefined && inputTotal !== undefined ? Math.min(cacheRead, inputTotal) : cacheRead
      const noCache =
        inputTotal !== undefined && effectiveCacheRead !== undefined
          ? Math.max(0, inputTotal - effectiveCacheRead)
          : inputTotal
      const textOut =
        outputTotal !== undefined && reasoning !== undefined ? Math.max(0, outputTotal - reasoning) : outputTotal
      return {
        inputTokens: {
          total: inputTotal,
          noCache,
          cacheRead: effectiveCacheRead,
          cacheWrite: undefined,
        },
        outputTokens: {
          total: outputTotal,
          text: textOut,
          reasoning,
        },
      }
    }
  }

  const inEst = Math.max(0, Math.ceil(promptChars / 4))
  const textEst = Math.max(0, Math.ceil(outputChars / 4))
  const reasonEst = Math.max(0, Math.ceil(reasoningChars / 4))
  return {
    inputTokens: {
      total: inEst,
      noCache: inEst,
      cacheRead: 0,
      cacheWrite: 0,
    },
    outputTokens: {
      total: textEst + reasonEst,
      text: textEst,
      reasoning: reasonEst,
    },
  }
}

export function mapContextMeterToOpenCodeTokens(
  contextMeter: Record<string, unknown> | null | undefined,
): OpenCodeTokenUsageLike | undefined {
  if (!contextMeter || typeof contextMeter !== "object") return undefined
  const num = (k: string): number | undefined => {
    const v = contextMeter[k]
    return typeof v === "number" && Number.isFinite(v) ? v : undefined
  }
  if (
    num("usedTokens") === undefined &&
    num("inputTokens") === undefined &&
    num("cacheReadTokens") === undefined &&
    num("outputTokens") === undefined
  ) {
    return undefined
  }
  const usage = mapContextMeterUsage(contextMeter, 0, 0, 0)
  return {
    input: usage.inputTokens.total ?? 0,
    output: usage.outputTokens.total ?? 0,
    reasoning: usage.outputTokens.reasoning ?? 0,
    cache: {
      read: usage.inputTokens.cacheRead ?? 0,
      write: usage.inputTokens.cacheWrite ?? 0,
    },
  }
}

function formatCompactTokens(n: number | undefined): string {
  if (typeof n !== "number" || !Number.isFinite(n)) return ""
  if (n >= 1_000_000) return `${(n / 1_000_000).toFixed(1)}M`
  if (n >= 1_000) return `${Math.round(n / 1_000)}k`
  return String(n)
}

export interface ReadOnlyCompactionOptions {
  client: GatewayClient
  sessionMap: SessionMap
  sessionID: string
  modelId?: string
  onContextMeterObserved?: AgyProviderSdkOptions["onContextMeterObserved"]
}

/**
 * Handles OpenCode's `compaction` hook without mutating `agy`: reads `agy`'s live
 * `contextMeter` (pure read-only) to keep OpenCode's display aligned while leaving
 * actual context compaction exclusively to `agy` (or explicit user `/agy:compact`).
 */
export async function buildReadOnlyCompactionResult(opts: ReadOnlyCompactionOptions): Promise<{
  summary: string
  tokens?: OpenCodeTokenUsageLike
}> {
  const bound = opts.sessionMap.getBySession(opts.sessionID)
  if (!bound?.cascadeId) {
    return { summary: "Context is managed natively by agy (no bound cascade yet)." }
  }

  const cascadeId = bound.cascadeId
  const short = cascadeId.slice(0, 8)
  const snap = await opts.client
    .getMessages(cascadeId, { limit: 1 })
    .catch(() => null)

  if (snap) {
    const cmMax =
      typeof snap.contextMeter?.maxTokens === "number" && snap.contextMeter.maxTokens > 0
        ? snap.contextMeter.maxTokens
        : undefined
    if (cmMax) {
      const cmUsed =
        typeof snap.contextMeter?.usedTokens === "number" ? snap.contextMeter.usedTokens : undefined
      opts.onContextMeterObserved?.({
        modelId: opts.modelId || AGY_DEFAULT_MODEL_ID,
        maxTokens: cmMax,
        usedTokens: cmUsed,
        cascadeId,
        sessionID: opts.sessionID,
      })
    }
  }

  const tokens = mapContextMeterToOpenCodeTokens(snap?.contextMeter)
  const usedLabel = formatCompactTokens(
    typeof snap?.contextMeter?.usedTokens === "number" ? snap.contextMeter.usedTokens : tokens?.input,
  )
  const summary = usedLabel
    ? `Context is managed natively by agy (cascade ${short}, ${usedLabel} tokens). Run /agy:compact to compact manually.`
    : `Context is managed natively by agy (cascade ${short}). Run /agy:compact to compact manually.`

  return tokens ? { summary, tokens } : { summary }
}

/**
 * Maps a Antigravity `toolDetails` entry onto OpenCode's native built-in TUI tool
 * names (`read`, `edit`, `shell`, `grep`, `webfetch`, `todowrite`, `subagent`) so
 * OpenCode renders native collapsible tool widgets with icons and file paths.
 */
export function mapAgyToolDetail(raw: unknown): {
  toolName: string
  title: string
  input: Record<string, unknown>
  status: string
  isTerminal: boolean
  isError: boolean
  resultText: string
} {
  const td = (raw && typeof raw === "object" ? raw : {}) as AgyToolDetailLike
  const rawName = String(td.name || "").trim()
  const lowerName = rawName.toLowerCase()
  const kind = String(td.kind || "").trim().toLowerCase()
  const summary = String(td.summary || "").trim()
  const prefix = String(td.prefix || "").trim()
  const status = String(td.status || "completed").trim().toLowerCase()
  const filePath = td.fileUri ? fileUriToPath(td.fileUri) : td.fileName || ""
  const durationNote =
    typeof td.duration === "number" && Number.isFinite(td.duration) && td.duration > 0
      ? ` (${td.duration >= 1000 ? `${(td.duration / 1000).toFixed(1)}s` : `${Math.round(td.duration)}ms`})`
      : ""

  let toolName = rawName || kind || "agy_tool"
  let title = summary || (prefix && filePath ? `${prefix} ${filePath}` : rawName || "Tool")
  let input: Record<string, unknown> = {}

  if (
    kind === "read" ||
    lowerName === "read_file" ||
    lowerName === "view_file" ||
    lowerName === "view_file_outline" ||
    lowerName === "view_code_item"
  ) {
    toolName = "read"
    title = summary || (filePath ? `Read ${filePath}` : "Read")
    input = {
      ...(filePath ? { path: filePath } : {}),
      ...(typeof td.startLine === "number" ? { offset: td.startLine } : {}),
      ...(typeof td.endLine === "number" && typeof td.startLine === "number"
        ? { limit: Math.max(1, td.endLine - td.startLine + 1) }
        : {}),
    }
  } else if (
    kind === "edit" ||
    kind === "write" ||
    kind === "delete" ||
    kind === "move" ||
    lowerName === "edit_file" ||
    lowerName === "write_file" ||
    lowerName === "replace_file_content" ||
    lowerName === "multi_replace_file_content" ||
    lowerName === "write_to_file"
  ) {
    toolName = "edit"
    title = summary || (filePath ? `Edit ${filePath}` : "Edit")
    input = { ...(filePath ? { path: filePath } : {}) }
  } else if (
    kind === "execute" ||
    kind === "command" ||
    kind === "terminal" ||
    lowerName === "run_command" ||
    lowerName === "command_status" ||
    lowerName === "send_command_input"
  ) {
    toolName = "shell"
    title = oneLine(summary || rawName, 90) || "shell"
    input = { command: summary || rawName || "shell" }
  } else if (
    kind === "search" ||
    lowerName === "grep_search" ||
    lowerName === "find_by_name" ||
    lowerName === "list_dir" ||
    lowerName === "grep" ||
    lowerName === "glob"
  ) {
    toolName = "grep"
    title = oneLine(summary || rawName, 90) || "Search"
    input = {
      ...(summary ? { pattern: oneLine(summary, 120) } : {}),
      ...(filePath ? { path: filePath } : {}),
    }
  } else if (
    kind === "fetch" ||
    kind === "web" ||
    lowerName === "search_web" ||
    lowerName === "read_url_content" ||
    lowerName === "webfetch"
  ) {
    toolName = "webfetch"
    const urlMatch = summary.match(/https?:\/\/\S+/)
    title = oneLine(summary || rawName, 90) || "Web"
    input = { ...(urlMatch ? { url: urlMatch[0] } : summary ? { url: oneLine(summary, 120) } : {}) }
  } else if (lowerName === "update_steps" || lowerName === "todowrite") {
    toolName = "todowrite"
    title = summary || "Update checklist"
    input = summary ? { summary } : {}
  } else if (lowerName === "invoke_subagent" || kind === "subagent") {
    toolName = "subagent"
    title = oneLine(summary || rawName, 90) || "Subagent"
    input = { description: oneLine(summary || rawName, 120) }
  } else {
    toolName = oneLine(rawName || kind || "agy_tool", 32)
    title = oneLine(summary || toolName, 90)
    input = {
      ...(summary ? { summary: oneLine(summary, 140) } : {}),
      ...(filePath ? { path: filePath } : {}),
    }
  }

  const diffs = Array.isArray(td.diffs) ? td.diffs : []
  const rawOutput = typeof td.output === "string" ? td.output.trim() : ""

  if (toolName === "edit" && diffs.length > 0) {
    const firstDiff = diffs[0]!
    if (!input.path && firstDiff.path) input.path = firstDiff.path
    if (typeof firstDiff.oldText === "string" && firstDiff.oldText.length <= 2000) {
      input.oldString = firstDiff.oldText
    }
    if (typeof firstDiff.newText === "string" && firstDiff.newText.length <= 2000) {
      input.newString = firstDiff.newText
    }
  }

  const isTerminal = TERMINAL_TOOL_STATUSES.has(status) || !status
  const isError = ERROR_TOOL_STATUSES.has(status)
  const headerLine = `${title}${durationNote}${isError ? ` [${status}]` : ""}`
  const bodyParts: string[] = []

  if (diffs.length > 0) {
    const renderedDiffs = diffs
      .map((d) => formatUnifiedDiff(d.path, d.oldText, d.newText, { contextLines: 3, maxOutputLines: 120 }))
      .filter(Boolean)
    if (renderedDiffs.length > 0) {
      bodyParts.push(renderedDiffs.join("\n\n"))
    }
  }
  if (rawOutput && bodyParts.length === 0) {
    const bounded =
      rawOutput.length > MAX_TOOL_RESULT_OUTPUT_CHARS
        ? `${rawOutput.slice(0, MAX_TOOL_RESULT_OUTPUT_CHARS)}\n… (truncated)`
        : rawOutput
    if (bounded !== title) {
      bodyParts.push(bounded)
    }
  }

  const resultText = bodyParts.length > 0 ? `${headerLine}\n\n${bodyParts.join("\n\n")}` : headerLine

  return {
    toolName,
    title,
    input,
    status: status || "completed",
    isTerminal,
    isError,
    resultText,
  }
}

function mapPlanStatus(raw: string | undefined): "pending" | "in_progress" | "completed" {
  const s = String(raw || "").toLowerCase()
  if (s === "done" || s === "completed") return "completed"
  if (s === "in_progress" || s === "running" || s === "active") return "in_progress"
  return "pending"
}

export function createAgyProviderSdk(options: AgyProviderSdkOptions): AgyProviderSdk {
  const sharedSyncState: SharedModeSyncState = options.sharedSyncState ?? {
    lastAgentBySession: new Map(),
    lastVariantBySession: new Map(),
    activeAbortBySession: new Map(),
  }
  const makeModel = (modelId: string): LanguageModelV3 => new AgyLanguageModel(modelId, options, sharedSyncState)
  return {
    languageModel: makeModel,
    chat: makeModel,
    abortSessionTurn(sessionID: string): boolean {
      const fn = sharedSyncState.activeAbortBySession.get(sessionID)
      if (!fn) return false
      fn()
      return true
    },
    isTurnActive(sessionID: string): boolean {
      return sharedSyncState.activeAbortBySession.has(sessionID)
    },
  }
}

export interface SharedModeSyncState {
  lastAgentBySession: Map<string, string>
  lastVariantBySession: Map<string, string>
  activeAbortBySession: Map<string, () => void>
}

/**
 * In-process AI SDK v3 LanguageModel delegating OpenCode's native built-in
 * session loop directly to official Antigravity CLI (`agy acp`) sessions.
 */
export class AgyLanguageModel implements LanguageModelV3 {
  readonly specificationVersion = "v3" as const
  readonly provider = AGY_PROVIDER_ID
  readonly modelId: string
  readonly supportedUrls: Record<string, RegExp[]> = {}

  private readonly opts: AgyProviderSdkOptions
  private readonly modeSync: SharedModeSyncState

  constructor(modelId: string, opts: AgyProviderSdkOptions, modeSync?: SharedModeSyncState) {
    this.modelId = modelId
    this.opts = opts
    this.modeSync = modeSync ?? {
      lastAgentBySession: new Map(),
      lastVariantBySession: new Map(),
      activeAbortBySession: new Map(),
    }
  }

  private resolveExplicitModel(): string | undefined {
    const id = this.modelId.trim()
    if (!id || id === AGY_DEFAULT_MODEL_ID) return undefined
    return id
  }

  private handleAuxiliary(
    options: LanguageModelV3CallOptions,
    kind: string,
    sessionID: string,
  ): { text: string; usage: LanguageModelV3Usage } {
    const promptText = extractUserPrompt(options.prompt)
    if (kind === "title") {
      const bound = sessionID ? this.opts.sessionMap.getBySession(sessionID) : undefined
      const hasBoundTitle = Boolean(
        bound?.title && (bound.titleLocked || !isPlaceholderSessionTitle(bound.title)),
      )
      const title = hasBoundTitle ? bound!.title! : deriveFallbackTitle(promptText)
      if (!hasBoundTitle && sessionID) {
        this.opts.onAutoFallbackTitle?.({ sessionID, title })
      }
      return {
        text: title,
        usage: mapContextMeterUsage(null, promptText.length, title.length, 0),
      }
    }
    const text = "OK"
    return {
      text,
      usage: mapContextMeterUsage(null, promptText.length, text.length, 0),
    }
  }

  async doGenerate(options: LanguageModelV3CallOptions): Promise<LanguageModelV3GenerateResult> {
    const kind = getHeader(options.headers, "x-agy-kind")
    // Strict UI-only boundary: only local auxiliary lookups (e.g. `title`) may use doGenerate;
    // primary / raw inference calls without a streaming UI session are explicitly refused.
    if (!kind || kind === "primary") {
      throw new Error(
        "agy/* models only operate as a display/input UI for interactive OpenCode sessions and cannot be used for raw text generation or external agent loops.",
      )
    }
    const { stream } = await this.doStream(options)
    const reader = stream.getReader()
    const content: LanguageModelV3Content[] = []
    let currentText = ""
    let currentReasoning = ""
    let finishReason: LanguageModelV3FinishReason = { unified: "stop", raw: "stop" }
    let usage: LanguageModelV3Usage = mapContextMeterUsage(null, 0, 0, 0)
    let responseId = makeCompletionId()
    let timestamp = new Date()

    const flushText = () => {
      if (currentText) {
        content.push({ type: "text", text: currentText })
        currentText = ""
      }
    }
    const flushReasoning = () => {
      if (currentReasoning) {
        content.push({ type: "reasoning", text: currentReasoning })
        currentReasoning = ""
      }
    }

    while (true) {
      const { value, done } = await reader.read()
      if (done) break
      if (!value) continue
      switch (value.type) {
        case "response-metadata":
          if (value.id) responseId = value.id
          if (value.timestamp) timestamp = value.timestamp
          break
        case "reasoning-delta":
          flushText()
          currentReasoning += value.delta
          break
        case "reasoning-end":
          flushReasoning()
          break
        case "text-delta":
          flushReasoning()
          currentText += value.delta
          break
        case "text-end":
          flushText()
          break
        case "tool-call":
          flushReasoning()
          flushText()
          content.push({
            type: "tool-call",
            toolCallId: value.toolCallId,
            toolName: value.toolName,
            input: value.input,
            providerExecuted: value.providerExecuted,
            dynamic: value.dynamic,
          })
          break
        case "tool-result":
          flushReasoning()
          flushText()
          content.push({
            type: "tool-result",
            toolCallId: value.toolCallId,
            toolName: value.toolName,
            result: value.result,
            ...(value.isError ? { isError: true } : {}),
            dynamic: value.dynamic,
          })
          break
        case "finish":
          flushReasoning()
          flushText()
          finishReason = value.finishReason
          usage = value.usage
          break
      }
    }

    flushReasoning()
    flushText()

    return {
      content,
      finishReason,
      usage,
      warnings: [],
      response: {
        id: responseId,
        timestamp,
        modelId: this.modelId,
      },
    }
  }

  async doStream(options: LanguageModelV3CallOptions): Promise<LanguageModelV3StreamResult> {
    const completionId = makeCompletionId()
    const timestamp = new Date()
    const modelId = this.modelId
    const explicitModel = this.resolveExplicitModel()
    const sessionID = getHeader(options.headers, "x-agy-session")
    const kind = getHeader(options.headers, "x-agy-kind") || "primary"
    const headerWorkspace = getHeader(options.headers, "x-agy-workspace")
    const workspaceDir = canonicalizePath(headerWorkspace || this.opts.workspaceDir)
    const iosSync = getHeader(options.headers, "x-agy-sync") === "1"
    const historyReplay = getHeader(options.headers, "x-agy-replay") === "1"
    const alreadySteered = getHeader(options.headers, "x-agy-steered") === "1"
    const opencodeAgent = getHeader(options.headers, "x-agy-agent")
    const opencodeVariant = getHeader(options.headers, "x-agy-mode-variant")
    const turnStartedAt = Date.now()

    // Auxiliary requests (`title`, `generate`, etc.) never create a cascade or call upstream agy.
    if (kind !== "primary") {
      const auxPromptText = extractUserPrompt(options.prompt)
      const auxBound = sessionID ? this.opts.sessionMap.getBySession(sessionID) : undefined
      this.opts.traffic?.recordAiSdkPrompt({
        modelId,
        kind,
        sessionID: sessionID || undefined,
        cascadeId: auxBound?.cascadeId,
        workspaceDir,
        extractedPrompt: auxPromptText,
        rawPrompt: options.prompt,
      })
      const aux = this.handleAuxiliary(options, kind, sessionID)
      const finishReason: LanguageModelV3FinishReason = { unified: "stop", raw: kind }
      this.opts.traffic?.recordAiSdkFinish({
        modelId,
        sessionID: sessionID || undefined,
        cascadeId: auxBound?.cascadeId,
        finishReason,
        usage: aux.usage,
        durationMs: Date.now() - turnStartedAt,
        isAux: true,
      })
      const stream = new ReadableStream<LanguageModelV3StreamPart>({
        start(controller) {
          controller.enqueue({ type: "stream-start", warnings: [] })
          controller.enqueue({ type: "response-metadata", id: completionId, timestamp, modelId })
          if (aux.text) {
            controller.enqueue({ type: "text-start", id: "text-1" })
            controller.enqueue({ type: "text-delta", id: "text-1", delta: aux.text })
            controller.enqueue({ type: "text-end", id: "text-1" })
          }
          controller.enqueue({
            type: "finish",
            finishReason,
            usage: aux.usage,
          })
          controller.close()
        },
      })
      return { stream }
    }

    // Strict UI-only boundary: refuse direct/non-session calls lacking `x-agy-session`
    // (prevents using `agy` as a raw model proxy or inference backend outside OpenCode's UI).
    if (!sessionID) {
      throw new Error(
        "agy/* models require an interactive OpenCode UI session (missing x-agy-session) and cannot be used as a raw model backend.",
      )
    }

    const extracted = await extractUserPromptPayload(options.prompt)
    const promptText = extracted.text
    const promptBlocks = extracted.blocks
    const promptDisplay =
      promptText ||
      (extracted.attachmentLabels.length > 0
        ? extracted.attachmentLabels.map((l) => `[Attached: ${l}]`).join(" ")
        : "")
    const opts = this.opts
    const modeSync = this.modeSync
    const initialBinding = sessionID ? opts.sessionMap.getBySession(sessionID) : undefined
    const promptTrafficEntry = opts.traffic?.recordAiSdkPrompt({
      modelId,
      kind,
      sessionID: sessionID || undefined,
      cascadeId: initialBinding?.cascadeId,
      workspaceDir,
      iosSync: iosSync || historyReplay || alreadySteered,
      extractedPrompt: promptDisplay,
      rawPrompt: options.prompt,
    })
    const createWatcher = opts.createWatcherFn ?? createCascadeWatcher
    const settleMs = opts.settleMs ?? 250
    const emptySettleMs = opts.emptySettleMs ?? 1200
    const startTimeoutMs = opts.startTimeoutMs ?? 30_000
    const activePollMs = opts.activePollMs ?? 450
    const idlePollMs = opts.idlePollMs ?? 2_000
    const preferWs = opts.preferWs ?? true

    let closed = false
    let finished = false
    let abortedExternally = false
    let watcher: CascadeWatcher | null = null
    let activeCascadeId = ""
    let settleTimer: ReturnType<typeof setTimeout> | null = null
    let startTimer: ReturnType<typeof setTimeout> | null = null
    let activeInteraction: { key: string; abort: AbortController } | null = null
    let activeProceed: { uri: string; abort: AbortController } | null = null
    let activeTransportRecovery: { abort: AbortController } | null = null
    let registeredAbortHandler: (() => void) | null = null

    const unregisterSessionAbort = () => {
      if (
        sessionID &&
        registeredAbortHandler &&
        modeSync.activeAbortBySession.get(sessionID) === registeredAbortHandler
      ) {
        modeSync.activeAbortBySession.delete(sessionID)
      }
      registeredAbortHandler = null
    }

    const clearTimers = () => {
      if (settleTimer) {
        clearTimeout(settleTimer)
        settleTimer = null
      }
      if (startTimer) {
        clearTimeout(startTimer)
        startTimer = null
      }
    }

    const stopEverything = () => {
      clearTimers()
      if (activeInteraction) {
        const prevKey = activeInteraction.key
        try {
          activeInteraction.abort.abort()
        } catch {}
        activeInteraction = null
        if (sessionID && activeCascadeId) {
          opts.onInteractionCleared?.({ sessionID, cascadeId: activeCascadeId, previousKey: prevKey })
        }
      }
      if (activeProceed) {
        const prevUri = activeProceed.uri
        try {
          activeProceed.abort.abort()
        } catch {}
        activeProceed = null
        if (sessionID && activeCascadeId) {
          opts.onInteractionCleared?.({ sessionID, cascadeId: activeCascadeId, previousKey: `proceed:${prevUri}` })
        }
      }
      if (activeTransportRecovery) {
        try {
          activeTransportRecovery.abort.abort()
        } catch {}
        activeTransportRecovery = null
      }
      if (watcher) {
        try {
          watcher.stop()
        } catch {}
        watcher = null
      }
    }

    let onAbort: (() => void) | null = null

    const stream = new ReadableStream<LanguageModelV3StreamPart>({
      start(streamController) {
        const pendingStreamParts: Array<Record<string, unknown>> = []

        const emit = (part: LanguageModelV3StreamPart) => {
          if (closed) return
          if (
            opts.traffic &&
            part.type !== "stream-start" &&
            part.type !== "response-metadata" &&
            part.type !== "finish"
          ) {
            pendingStreamParts.push(part as unknown as Record<string, unknown>)
          }
          try {
            streamController.enqueue(part)
          } catch {
            closed = true
          }
        }

        const flushStreamTraffic = () => {
          if (!opts.traffic || pendingStreamParts.length === 0) return
          const batch = pendingStreamParts.splice(0, pendingStreamParts.length)
          opts.traffic.recordAiSdkStream({
            modelId,
            sessionID: sessionID || undefined,
            cascadeId: activeCascadeId || undefined,
            parts: batch,
          })
        }

        let partSeq = 0
        let activeTextId: string | undefined
        let activeReasoningId: string | undefined
        let totalOutputChars = 0
        let totalReasoningChars = 0
        let emittedFinish = false

        const closeText = () => {
          if (!activeTextId) return
          emit({ type: "text-end", id: activeTextId })
          activeTextId = undefined
        }

        const closeReasoning = () => {
          if (!activeReasoningId) return
          emit({ type: "reasoning-end", id: activeReasoningId })
          activeReasoningId = undefined
        }

        const closeContentBlocks = () => {
          closeReasoning()
          closeText()
        }

        const emitText = (delta: string) => {
          if (!delta) return
          closeReasoning()
          if (!activeTextId) {
            activeTextId = `text-${++partSeq}`
            emit({ type: "text-start", id: activeTextId })
          }
          totalOutputChars += delta.length
          emit({ type: "text-delta", id: activeTextId, delta })
        }

        const emitReasoning = (delta: string) => {
          if (!delta) return
          closeText()
          if (!activeReasoningId) {
            activeReasoningId = `reasoning-${++partSeq}`
            emit({ type: "reasoning-start", id: activeReasoningId })
          }
          totalReasoningChars += delta.length
          emit({ type: "reasoning-delta", id: activeReasoningId, delta })
        }

        const emitInlineNoticeTool = (
          toolName: string,
          title: string,
          inputObj: Record<string, unknown>,
          result: NonNullable<JSONValue>,
        ) => {
          closeContentBlocks()
          const callId = `agy-note-${++partSeq}`
          emit({
            type: "tool-input-start",
            id: callId,
            toolName,
            title,
            providerExecuted: true,
            dynamic: true,
          })
          emit({ type: "tool-input-end", id: callId })
          emit({
            type: "tool-call",
            toolCallId: callId,
            toolName,
            input: safeJsonStringify(inputObj),
            providerExecuted: true,
            dynamic: true,
          })
          emit({
            type: "tool-result",
            toolCallId: callId,
            toolName,
            result,
            dynamic: true,
          })
        }

        const trackedTools = new Map<string, TrackedAgyTool>()

        const closeRemainingTools = () => {
          for (const t of trackedTools.values()) {
            if (!t.finished) {
              t.finished = true
              emit({
                type: "tool-result",
                toolCallId: t.callId,
                toolName: t.toolName,
                result: t.lastResult || t.title,
                ...(ERROR_TOOL_STATUSES.has(t.lastStatus) ? { isError: true } : {}),
                dynamic: true,
              })
            }
          }
        }

        const finalize = (rawReason: string, snap?: MessagesPayload | null) => {
          if (finished || closed) return
          finished = true
          unregisterSessionAbort()
          stopEverything()
          if (onAbort) {
            options.abortSignal?.removeEventListener("abort", onAbort)
            onAbort = null
          }
          closeRemainingTools()
          closeContentBlocks()

          if (sessionID && activeCascadeId && snap) {
            const currentBinding = opts.sessionMap.getBySession(sessionID)
            const patch: {
              trajectoryId?: string
              title?: string
              acpTitle?: string
              lastStepCount?: number
              lastMessageCount?: number
            } = {
              lastStepCount: snap.totalSteps,
              lastMessageCount: snap.totalMessages,
            }
            if (snap.trajectoryId) patch.trajectoryId = snap.trajectoryId
            if (snap.title && snap.title !== "(untitled)" && snap.title !== "Untitled") {
              patch.acpTitle = snap.title
              if (
                !currentBinding?.titleLocked &&
                (!currentBinding?.title || isPlaceholderSessionTitle(currentBinding.title))
              ) {
                patch.title = snap.title
              }
            }
            opts.sessionMap.update(sessionID, patch)
          }

          if (!emittedFinish) {
            emittedFinish = true
            flushStreamTraffic()
            const finishReason: LanguageModelV3FinishReason = { unified: "stop", raw: rawReason }
            const usage = mapContextMeterUsage(
              snap?.contextMeter,
              promptText.length,
              totalOutputChars,
              totalReasoningChars,
            )
            opts.traffic?.recordAiSdkFinish({
              modelId,
              sessionID: sessionID || undefined,
              cascadeId: activeCascadeId || undefined,
              finishReason,
              usage,
              durationMs: Date.now() - turnStartedAt,
              isError: rawReason === "error" || Boolean(snap?.hasError),
            })
            emit({
              type: "finish",
              finishReason,
              usage,
            })
          }
          closed = true
          try {
            streamController.close()
          } catch {}
        }

        emit({ type: "stream-start", warnings: [] })
        emit({ type: "response-metadata", id: completionId, timestamp, modelId })

        let lastSnapshot: MessagesPayload | null = null

        const triggerTurnAbort = () => {
          abortedExternally = true
          if (finished || closed) return
          const targetCascade =
            activeCascadeId || (sessionID ? opts.sessionMap.getBySession(sessionID)?.cascadeId || "" : "")
          if (targetCascade) {
            const stopCall = () => void opts.client.stopCascade(targetCascade).catch(() => {})
            if (opts.traffic && sessionID) opts.traffic.runWithSession(sessionID, stopCall)
            else stopCall()
          }
          finalize("aborted", lastSnapshot)
        }

        if (sessionID) {
          registeredAbortHandler = triggerTurnAbort
          modeSync.activeAbortBySession.set(sessionID, triggerTurnAbort)
        }

        const runTurn = async () => {
          if (options.abortSignal?.aborted || abortedExternally) {
            finalize("aborted", null)
            return
          }

          if (opts.awaitPendingFork && sessionID) {
            await opts.awaitPendingFork(sessionID).catch(() => {})
          }

          if (opts.isSubagentSession) {
            const isChild = await opts.isSubagentSession(sessionID).catch(() => false)
            if (isChild) {
              emitText(
                "[agy] agy/* models are UI-only for top-level interactive sessions and cannot be driven by OpenCode subagent loops.",
              )
              finalize("subagent_rejected", null)
              return
            }
          }

          // Zero-LLM read-only history recap replay (Option A fallback for attached idle agy sessions)
          if (historyReplay) {
            try {
              const bound = sessionID ? opts.sessionMap.getBySession(sessionID) : undefined
              if (!bound?.cascadeId) {
                finalize("history_replay", null)
                return
              }
              activeCascadeId = bound.cascadeId
              const snap =
                opts.client.getCachedSnapshot(bound.cascadeId, { limit: 40 }) ??
                (await opts.client.getMessages(bound.cascadeId, { limit: 40, cwd: workspaceDir }))
              const cmMax =
                typeof snap.contextMeter?.maxTokens === "number" && snap.contextMeter.maxTokens > 0
                  ? snap.contextMeter.maxTokens
                  : 0
              if (cmMax > 0) {
                opts.onContextMeterObserved?.({
                  modelId,
                  maxTokens: cmMax,
                  usedTokens:
                    typeof snap.contextMeter?.usedTokens === "number" ? snap.contextMeter.usedTokens : undefined,
                  cascadeId: bound.cascadeId,
                  sessionID,
                })
              }
              const recap = formatAttachedSessionRecap(snap)
              if (recap) emitText(recap)
              finalize("history_replay", snap)
              return
            } catch (err) {
              opts.log?.(`history replay failed: ${err instanceof Error ? err.message : String(err)}`)
              finalize("history_replay", null)
              return
            }
          }

          // Prompt was already forwarded live mid-turn via `steerSession`; settle cleanly with a
          // brief non-empty note so OpenCode's runner does not trigger an empty-response retry.
          if (alreadySteered) {
            const bound = sessionID ? opts.sessionMap.getBySession(sessionID) : undefined
            const cached = bound?.cascadeId ? opts.client.getCachedSnapshot(bound.cascadeId) : null
            if (!bound?.cascadeId || !cached || (!cached.isBusy && !cached.pendingInteraction)) {
              if (bound?.cascadeId) activeCascadeId = bound.cascadeId
              emitText("_(Steered into the active Antigravity turn above.)_")
              finalize("steered_complete", cached)
              return
            }
          }

          // Baseline state from before this turn so we emit only deltas from this turn.
          const baselineMsgIds = new Set<string>()
          const baselineTextLen = new Map<string, number>()
          const baselineThinkingLen = new Map<string, number>()
          const baselineToolKeys = new Set<string>()
          const baselinePlanSigs = new Set<string>()
          let baselineTotalSteps = 0
          let baselineTotalMessages = 0
          let lastTrajectoryId = ""

          const captureBaseline = (snap: MessagesPayload) => {
            baselineTotalSteps = snap.totalSteps
            baselineTotalMessages = snap.totalMessages
            if (snap.trajectoryId) lastTrajectoryId = snap.trajectoryId
            for (const m of snap.messages || []) {
              baselineMsgIds.add(m.id)
              baselineTextLen.set(m.id, (m.text || "").length)
              baselineThinkingLen.set(m.id, (m.thinking || "").length)
              if (m.type === "tools" && Array.isArray(m.toolDetails)) {
                m.toolDetails.forEach((td, idx) => {
                  baselineToolKeys.add(toolDetailKey(m.id, td, idx))
                })
              }
              if (m.type === "step_plan" && m.stepPlan?.items) {
                baselinePlanSigs.add(`${m.id}:${safeJsonStringify(m.stepPlan.items)}`)
              }
            }
          }

          let lastNotifiedMode = ""
          let lastNotifiedThoughtLevel = ""
          let lastNotifiedTitle = ""
          const effectiveSync = iosSync || alreadySteered
          const explicitPendingMode = !effectiveSync && sessionID ? opts.consumePendingMode?.(sessionID) : undefined
          const explicitPendingThought =
            !effectiveSync && sessionID ? opts.consumePendingThoughtLevel?.(sessionID) : undefined
          const prevSyncedAgent = sessionID ? modeSync.lastAgentBySession.get(sessionID) : undefined
          const prevSyncedVariant = sessionID ? modeSync.lastVariantBySession.get(sessionID) : undefined
          let resolvedTurnMode: AcpModeId | undefined
          let resolvedTurnThought: string | undefined = explicitPendingThought

          const resetBaseline = () => {
            baselineMsgIds.clear()
            baselineTextLen.clear()
            baselineThinkingLen.clear()
            baselineToolKeys.clear()
            baselinePlanSigs.clear()
            baselineTotalSteps = 0
            baselineTotalMessages = 0
          }

          const startOrResumeTurn = async (): Promise<boolean> => {
            resetBaseline()
            const existingBinding = sessionID ? opts.sessionMap.getBySession(sessionID) : undefined
            let boundCascadeId = existingBinding?.cascadeId || ""
            let preCurrentMode: string | null | undefined = existingBinding?.mode
            lastNotifiedMode = normalizeAcpMode(existingBinding?.mode) || ""
            lastNotifiedThoughtLevel = existingBinding?.thoughtLevel || ""
            lastNotifiedTitle = existingBinding?.acpTitle || existingBinding?.title || ""

            if (boundCascadeId) {
              try {
                const preSnap = await opts.client.getMessages(boundCascadeId, {
                  limit: 50,
                  cwd: workspaceDir,
                })
                if (preSnap.currentModeId) preCurrentMode = preSnap.currentModeId
                if (!effectiveSync) {
                  captureBaseline(preSnap)
                } else {
                  // For sync turns, skip messages already accounted for in previous turn count.
                  const alreadySeen = Math.max(0, existingBinding?.lastMessageCount ?? 0)
                  const msgs = preSnap.messages || []
                  const skipCount = Math.min(alreadySeen, msgs.length)
                  for (let i = 0; i < skipCount; i++) {
                    const m = msgs[i]!
                    baselineMsgIds.add(m.id)
                    baselineTextLen.set(m.id, (m.text || "").length)
                    baselineThinkingLen.set(m.id, (m.thinking || "").length)
                  }
                  if (preSnap.trajectoryId) lastTrajectoryId = preSnap.trajectoryId
                }
              } catch (err) {
                const code = (err as { code?: string })?.code
                const status = (err as { status?: number })?.status
                if (code === "not_found" || status === 404) {
                  if (sessionID) opts.sessionMap.unbind(sessionID)
                  boundCascadeId = ""
                  preCurrentMode = undefined
                } else {
                  throw err
                }
              }
            }

            const desiredMode = !effectiveSync
              ? resolveTurnMode({
                  opencodeAgent,
                  lastSyncedAgent: prevSyncedAgent,
                  opencodeVariant,
                  lastSyncedVariant: prevSyncedVariant,
                  explicitPendingMode,
                  currentAcpMode: preCurrentMode,
                  preferredNonPlanMode: existingBinding?.nonPlanMode,
                })
              : undefined
            resolvedTurnMode = desiredMode

            if (boundCascadeId) {
              activeCascadeId = boundCascadeId
              if (!effectiveSync) {
                if (promptBlocks.length === 0) {
                  finalize("empty_prompt", null)
                  return false
                }
                await opts.client.sendMessage({
                  cascadeId: boundCascadeId,
                  text: promptText,
                  promptBlocks,
                  ...(explicitModel ? { model: explicitModel } : {}),
                  ...(desiredMode ? { mode: desiredMode } : {}),
                  ...(explicitPendingThought ? { thoughtLevel: explicitPendingThought } : {}),
                  queueIfBusy: "auto",
                })
                if (sessionID) {
                  if (opencodeAgent) modeSync.lastAgentBySession.set(sessionID, opencodeAgent.toLowerCase())
                  const normVar = normalizeAcpMode(opencodeVariant)
                  modeSync.lastVariantBySession.set(sessionID, normVar || "")
                }
                if (explicitPendingThought && sessionID) {
                  lastNotifiedThoughtLevel = explicitPendingThought
                  opts.sessionMap.update(sessionID, { thoughtLevel: explicitPendingThought })
                  opts.onThoughtLevelChanged?.({
                    sessionID,
                    cascadeId: boundCascadeId,
                    thoughtLevel: explicitPendingThought,
                  })
                }
                if (desiredMode && sessionID) {
                  lastNotifiedMode = desiredMode
                  opts.sessionMap.update(sessionID, {
                    mode: desiredMode,
                    ...(desiredMode !== "plan" ? { nonPlanMode: desiredMode } : {}),
                  })
                  opts.onModeChanged?.({ sessionID, cascadeId: boundCascadeId, mode: desiredMode })
                }
              }
            } else {
              if (effectiveSync || promptBlocks.length === 0) {
                finalize("empty_prompt", null)
                return false
              }
              const created = await opts.client.createSession({
                workspaceDir,
                prompt: promptText,
                promptBlocks,
                ...(explicitModel ? { model: explicitModel } : {}),
                ...(desiredMode ? { mode: desiredMode } : {}),
                ...(explicitPendingThought ? { thoughtLevel: explicitPendingThought } : {}),
              })
              activeCascadeId = created.cascadeId
              const resolvedMode = normalizeAcpMode(created.mode) || desiredMode || "default"
              lastNotifiedMode = resolvedMode
              if (sessionID) {
                if (opencodeAgent) modeSync.lastAgentBySession.set(sessionID, opencodeAgent.toLowerCase())
                const normVar = normalizeAcpMode(opencodeVariant)
                modeSync.lastVariantBySession.set(sessionID, normVar || "")
              }
              if (explicitPendingThought) lastNotifiedThoughtLevel = explicitPendingThought
              if (promptTrafficEntry) {
                opts.traffic?.backfillCascadeId(promptTrafficEntry.seq, activeCascadeId)
              }
              if (sessionID) {
                opts.sessionMap.bind(sessionID, {
                  cascadeId: activeCascadeId,
                  trajectoryId: "",
                  workspaceDir,
                  mode: resolvedMode,
                  ...(resolvedMode !== "plan" ? { nonPlanMode: resolvedMode } : {}),
                  ...(explicitPendingThought ? { thoughtLevel: explicitPendingThought } : {}),
                  lastStepCount: 0,
                  lastMessageCount: 0,
                })
                opts.onSessionBound?.({
                  sessionID,
                  cascadeId: activeCascadeId,
                  trajectoryId: "",
                })
                opts.onModeChanged?.({ sessionID, cascadeId: activeCascadeId, mode: resolvedMode })
              }
            }
            return true
          }

          let preTurnRecovered = false
          try {
            // Layer 1: self-heal a closed/stale client automatically before starting the turn.
            if (opts.client.isClosed?.() && typeof opts.client.reconnect === "function") {
              preTurnRecovered = true
              opts.traffic?.recordAiSdkInteraction({
                modelId,
                sessionID,
                cascadeId: initialBinding?.cascadeId,
                phase: "waiting",
                interactionType: "transport_recovery",
                title: "Reopening closed ACP transport",
              })
              await opts.client.reconnect({ cwd: workspaceDir })
              opts.traffic?.recordAiSdkInteraction({
                modelId,
                sessionID,
                cascadeId: initialBinding?.cascadeId,
                phase: "resolved",
                interactionType: "transport_recovery",
                title: "Reopened ACP transport",
                summary: "reconnected closed agy acp",
              })
            }

            let started = false
            try {
              started = await startOrResumeTurn()
            } catch (firstErr) {
              // Layer 2a: safe 1x reconnect + retry if transport failed before the prompt even started.
              if (
                !preTurnRecovered &&
                !abortedExternally &&
                !options.abortSignal?.aborted &&
                typeof opts.client.reconnect === "function" &&
                isRecoverableTransportError(firstErr)
              ) {
                preTurnRecovered = true
                const errSummary = firstErr instanceof Error ? firstErr.message : String(firstErr)
                opts.log?.(`pre-turn ACP transport error (${errSummary}); reconnecting once`)
                opts.traffic?.recordAiSdkInteraction({
                  modelId,
                  sessionID,
                  cascadeId: activeCascadeId || initialBinding?.cascadeId,
                  phase: "waiting",
                  interactionType: "transport_recovery",
                  title: "Reconnecting agy acp before turn start",
                  summary: `reconnect · ${oneLine(errSummary, 48)}`,
                })
                await opts.client.reconnect({ cwd: workspaceDir })
                started = await startOrResumeTurn()
                opts.traffic?.recordAiSdkInteraction({
                  modelId,
                  sessionID,
                  cascadeId: activeCascadeId || initialBinding?.cascadeId,
                  phase: "resolved",
                  interactionType: "transport_recovery",
                  title: "Reconnected agy acp & started turn",
                  summary: "reconnected · retried prompt",
                })
              } else {
                throw firstErr
              }
            }
            if (!started) return
          } catch (err) {
            const msg = err instanceof Error ? err.message : String(err)
            emitText(`[agy error] ${msg}`)
            finalize("error", null)
            return
          }

          if (options.abortSignal?.aborted || abortedExternally || closed) {
            if (activeCascadeId) void opts.client.stopCascade(activeCascadeId).catch(() => {})
            finalize("aborted", null)
            return
          }

          onAbort = () => {
            triggerTurnAbort()
          }
          options.abortSignal?.addEventListener("abort", onAbort, { once: true })

          const emittedTextLen = new Map<string, number>()
          const emittedThinkingLen = new Map<string, number>()
          const emittedPlanSigs = new Set<string>()
          const emittedErrorIds = new Set<string>()
          const deferredTransportErrorIds = new Set<string>()
          const emittedToolMsgFallback = new Set<string>()
          const handledInteractionKeys = new Set<string>()
          const promptedProceedUris = new Set<string>()
          let lastObservedMaxTokens = 0
          let sawActivity = iosSync || alreadySteered
          let emittedAssistantOutput = false
          let emittedRealProgress = false
          let transportRecoveryAttempted = false
          let lastAgentMsgId = ""

          const armStartTimer = () => {
            if (startTimer) clearTimeout(startTimer)
            startTimer = setTimeout(() => {
              startTimer = null
              if (finished || closed) return
              if (
                !sawActivity &&
                !lastSnapshot?.isBusy &&
                !lastSnapshot?.pendingInteraction &&
                !activeInteraction &&
                !activeTransportRecovery
              ) {
                finalize("idle_timeout", lastSnapshot)
              }
            }, startTimeoutMs)
            startTimer.unref?.()
          }

          const scheduleSettle = () => {
            if (settleTimer) clearTimeout(settleTimer)
            const delay =
              emittedAssistantOutput || lastSnapshot?.hasError || lastSnapshot?.canProceed
                ? settleMs
                : emptySettleMs
            settleTimer = setTimeout(() => {
              settleTimer = null
              if (finished || closed) return
              const snap = lastSnapshot
              if (
                !snap ||
                snap.isBusy ||
                snap.pendingInteraction ||
                activeInteraction ||
                activeProceed ||
                activeTransportRecovery
              ) {
                return
              }

              // If agy paused with a reviewable plan (`canProceed`), prompt interactively once per artifact URI.
              if (
                snap.canProceed &&
                snap.proceedArtifactUri &&
                opts.handleProceed &&
                sessionID &&
                !promptedProceedUris.has(snap.proceedArtifactUri)
              ) {
                const uri = snap.proceedArtifactUri
                promptedProceedUris.add(uri)
                const abort = new AbortController()
                activeProceed = { uri, abort }
                opts.onInteractionPending?.({
                  sessionID,
                  cascadeId: activeCascadeId,
                  proceedArtifactUri: uri,
                })
                opts.traffic?.recordAiSdkInteraction({
                  modelId,
                  sessionID,
                  cascadeId: activeCascadeId,
                  phase: "waiting",
                  interactionType: "plan_proceed",
                  title: "Plan ready to proceed",
                  target: uri,
                })
                const runProceed = () =>
                  opts.handleProceed!({
                    sessionID,
                    cascadeId: activeCascadeId,
                    proceedArtifactUri: uri,
                    model: explicitModel,
                    signal: abort.signal,
                  })
                void (opts.traffic ? opts.traffic.runWithSession(sessionID, runProceed) : runProceed())
                  .then((res) => {
                    if (activeProceed?.uri === uri) {
                      activeProceed = null
                      opts.onInteractionCleared?.({
                        sessionID,
                        cascadeId: activeCascadeId,
                        previousKey: `proceed:${uri}`,
                      })
                    }
                    opts.traffic?.recordAiSdkInteraction({
                      modelId,
                      sessionID,
                      cascadeId: activeCascadeId,
                      phase: res.cancelled ? "cancelled" : "resolved",
                      interactionType: "plan_proceed",
                      title: res.proceeded ? "Proceeded with plan" : "Paused for feedback",
                      target: uri,
                    })
                    if (finished || closed) return
                    if (res.proceeded) {
                      baselineTotalSteps = snap.totalSteps
                      sawActivity = false
                      emittedAssistantOutput = false
                      armStartTimer()
                      void watcher?.refresh({ forceFull: true }).catch(() => {})
                      return
                    }
                    finalize("plan_waiting", lastSnapshot)
                  })
                  .catch((err) => {
                    if (activeProceed?.uri === uri) {
                      activeProceed = null
                      opts.onInteractionCleared?.({
                        sessionID,
                        cascadeId: activeCascadeId,
                        previousKey: `proceed:${uri}`,
                      })
                    }
                    opts.traffic?.recordAiSdkInteraction({
                      modelId,
                      sessionID,
                      cascadeId: activeCascadeId,
                      phase: "error",
                      interactionType: "plan_proceed",
                      title: err instanceof Error ? err.message : String(err),
                      target: uri,
                      isError: true,
                    })
                    finalize("plan_waiting", lastSnapshot)
                  })
                return
              }

              if (snap.hasError && snap.errorMessage && !emittedAssistantOutput) {
                emitText(`[agy error] ${snap.errorMessage}`)
              }
              finalize(snap.resolvedStatus || "IDLE", snap)
            }, delay)
            settleTimer.unref?.()
          }

          const processMessage = (m: CascadeMessage) => {
            if (m.type === "user") {
              if (!baselineMsgIds.has(m.id)) {
                sawActivity = true
              }
              return
            }

            // Thinking (either standalone `thinking` message or `m.thinking` attached to an `agent` message)
            const thinkingText = m.type === "thinking" ? m.text || m.thinking || "" : m.thinking || ""
            if (thinkingText) {
              const prevLen = emittedThinkingLen.get(m.id) ?? baselineThinkingLen.get(m.id) ?? 0
              if (thinkingText.length > prevLen) {
                const delta = thinkingText.slice(prevLen)
                emittedThinkingLen.set(m.id, thinkingText.length)
                sawActivity = true
                emittedAssistantOutput = true
                emittedRealProgress = true
                emitReasoning(delta)
              }
            }
            if (m.type === "thinking") return

            // Tool calls (`toolDetails` array or fallback `toolNames`)
            if (m.type === "tools") {
              if (Array.isArray(m.toolDetails) && m.toolDetails.length > 0) {
                const seenKeys = new Set<string>()
                m.toolDetails.forEach((rawDetail, idx) => {
                  const key = toolDetailKey(m.id, rawDetail, idx)
                  seenKeys.add(key)
                  if (baselineToolKeys.has(key)) return

                  const mapped = mapAgyToolDetail(rawDetail)
                  let tracked = trackedTools.get(key)
                  if (!tracked) {
                    tracked = {
                      key,
                      msgId: m.id,
                      callId: `agy-tool-${++partSeq}`,
                      toolName: mapped.toolName,
                      title: mapped.title,
                      inputJson: safeJsonStringify(mapped.input),
                      started: false,
                      called: false,
                      finished: false,
                      lastStatus: mapped.status,
                      lastResult: mapped.resultText,
                    }
                    trackedTools.set(key, tracked)
                  } else {
                    tracked.lastStatus = mapped.status
                    tracked.lastResult = mapped.resultText
                    tracked.title = mapped.title
                  }

                  sawActivity = true
                  emittedAssistantOutput = true
                  emittedRealProgress = true

                  if (!tracked.started) {
                    closeContentBlocks()
                    tracked.started = true
                    emit({
                      type: "tool-input-start",
                      id: tracked.callId,
                      toolName: tracked.toolName,
                      title: tracked.title,
                      providerExecuted: true,
                      dynamic: true,
                    })
                  }
                  if (!tracked.called) {
                    tracked.called = true
                    emit({ type: "tool-input-end", id: tracked.callId })
                    emit({
                      type: "tool-call",
                      toolCallId: tracked.callId,
                      toolName: tracked.toolName,
                      input: tracked.inputJson,
                      providerExecuted: true,
                      dynamic: true,
                    })
                  }
                  if (mapped.isTerminal && !tracked.finished) {
                    tracked.finished = true
                    emit({
                      type: "tool-result",
                      toolCallId: tracked.callId,
                      toolName: tracked.toolName,
                      result: mapped.resultText,
                      ...(mapped.isError ? { isError: true } : {}),
                      dynamic: true,
                    })
                  }
                })

                // Close transient placeholder entries (e.g. "Preparing ...") whose key vanished from toolDetails.
                for (const t of trackedTools.values()) {
                  if (t.msgId === m.id && !t.finished && !seenKeys.has(t.key)) {
                    t.finished = true
                    emit({
                      type: "tool-result",
                      toolCallId: t.callId,
                      toolName: t.toolName,
                      result: t.lastResult || t.title,
                      ...(ERROR_TOOL_STATUSES.has(t.lastStatus) ? { isError: true } : {}),
                      dynamic: true,
                    })
                  }
                }
                return
              }

              if (!baselineMsgIds.has(m.id) && !emittedToolMsgFallback.has(m.id)) {
                emittedToolMsgFallback.add(m.id)
                const names = Array.isArray(m.toolNames) ? m.toolNames.join(", ") : ""
                const summary = m.focusText || m.text || names || `${m.toolCount ?? 1} tool(s)`
                sawActivity = true
                emittedAssistantOutput = true
                emittedRealProgress = true
                emitInlineNoticeTool("agy_tools", oneLine(summary, 80), { tools: m.toolNames ?? [] }, summary)
              }
              return
            }

            // Step plan -> native `todowrite` widget
            if (m.type === "step_plan" && Array.isArray(m.stepPlan?.items) && m.stepPlan.items.length > 0) {
              const sig = `${m.id}:${safeJsonStringify(m.stepPlan.items)}`
              if (!baselinePlanSigs.has(sig) && !emittedPlanSigs.has(sig)) {
                emittedPlanSigs.add(sig)
                sawActivity = true
                emittedAssistantOutput = true
                emittedRealProgress = true
                const todos = m.stepPlan.items.map((item, idx) => ({
                  id: `${m.id}-${idx + 1}`,
                  content: String(item.text || item.title || `Step ${idx + 1}`),
                  status: mapPlanStatus(item.status),
                  priority: "medium",
                }))
                const doneCount = todos.filter((t) => t.status === "completed").length
                emitInlineNoticeTool(
                  "todowrite",
                  `Plan (${doneCount}/${todos.length})`,
                  { todos },
                  todos.map((t) => `[${t.status === "completed" ? "x" : t.status === "in_progress" ? "~" : " "}] ${t.content}`).join("\n"),
                )
              }
              return
            }

            // Subagent / workflow
            if ((m.type === "subagent" || m.type === "workflow") && !baselineMsgIds.has(m.id)) {
              const key = `${m.type}:${m.id}`
              const meta = (m.type === "subagent" ? m.subagent : m.workflow) || {}
              const status = String(meta.status || "running").toLowerCase()
              const label =
                String(meta.role || meta.description || meta.typeName || m.text || m.type).trim() || m.type
              let tracked = trackedTools.get(key)
              if (!tracked) {
                tracked = {
                  key,
                  callId: `agy-sub-${++partSeq}`,
                  toolName: "subagent",
                  title: oneLine(label, 80),
                  inputJson: safeJsonStringify({ description: oneLine(label, 120) }),
                  started: false,
                  called: false,
                  finished: false,
                  lastStatus: status,
                  lastResult: `${label} (${status})`,
                }
                trackedTools.set(key, tracked)
                sawActivity = true
                emittedAssistantOutput = true
                emittedRealProgress = true
                closeContentBlocks()
                tracked.started = true
                tracked.called = true
                emit({
                  type: "tool-input-start",
                  id: tracked.callId,
                  toolName: tracked.toolName,
                  title: tracked.title,
                  providerExecuted: true,
                  dynamic: true,
                })
                emit({ type: "tool-input-end", id: tracked.callId })
                emit({
                  type: "tool-call",
                  toolCallId: tracked.callId,
                  toolName: tracked.toolName,
                  input: tracked.inputJson,
                  providerExecuted: true,
                  dynamic: true,
                })
              }
              tracked.lastStatus = status
              tracked.lastResult = `${label} (${status})`
              if (TERMINAL_TOOL_STATUSES.has(status) && !tracked.finished) {
                tracked.finished = true
                emit({
                  type: "tool-result",
                  toolCallId: tracked.callId,
                  toolName: tracked.toolName,
                  result: tracked.lastResult,
                  ...(ERROR_TOOL_STATUSES.has(status) ? { isError: true } : {}),
                  dynamic: true,
                })
              }
              return
            }

            // Error message
            if (m.type === "error") {
              if (!baselineMsgIds.has(m.id) && !emittedErrorIds.has(m.id) && m.text) {
                const canAttemptTransportRecovery =
                  !transportRecoveryAttempted &&
                  !activeTransportRecovery &&
                  !abortedExternally &&
                  !options.abortSignal?.aborted &&
                  typeof opts.client.reconnect === "function" &&
                  isRecoverableTransportError(m.text)
                if (canAttemptTransportRecovery) {
                  deferredTransportErrorIds.add(m.id)
                  sawActivity = true
                  return
                }
                emittedErrorIds.add(m.id)
                sawActivity = true
                emittedAssistantOutput = true
                emitText(`\n\n**Error:** ${m.text}`)
              }
              return
            }

            // Agent markdown reply (`agent` or default)
            const text = m.text || ""
            if (text) {
              const prevLen = emittedTextLen.get(m.id) ?? baselineTextLen.get(m.id) ?? 0
              if (text.length > prevLen) {
                const delta = text.slice(prevLen)
                emittedTextLen.set(m.id, text.length)
                sawActivity = true
                emittedAssistantOutput = true
                emittedRealProgress = true
                if (activeTextId && lastAgentMsgId && lastAgentMsgId !== m.id) {
                  closeText()
                }
                lastAgentMsgId = m.id
                emitText(delta)
              }
            }
          }

          const handleSnapshot = (snap: MessagesPayload) => {
            if (finished || closed) return
            lastSnapshot = snap
            if (snap.trajectoryId) lastTrajectoryId = snap.trajectoryId

            const cmMax =
              snap.contextMeter &&
              typeof snap.contextMeter.maxTokens === "number" &&
              Number.isFinite(snap.contextMeter.maxTokens) &&
              snap.contextMeter.maxTokens > 0
                ? snap.contextMeter.maxTokens
                : 0
            if (cmMax > 0 && cmMax !== lastObservedMaxTokens) {
              lastObservedMaxTokens = cmMax
              const cmUsed =
                typeof snap.contextMeter?.usedTokens === "number" && Number.isFinite(snap.contextMeter.usedTokens)
                  ? snap.contextMeter.usedTokens
                  : undefined
              opts.onContextMeterObserved?.({
                modelId,
                maxTokens: cmMax,
                usedTokens: cmUsed,
                cascadeId: activeCascadeId,
                sessionID: sessionID || undefined,
              })
            }

            if (snap.isBusy || snap.totalSteps > baselineTotalSteps || snap.totalMessages > baselineTotalMessages) {
              sawActivity = true
            }

            if (
              sessionID &&
              snap.title &&
              snap.title !== "(untitled)" &&
              snap.title !== "Untitled" &&
              snap.title !== lastNotifiedTitle
            ) {
              const currentBinding = opts.sessionMap.getBySession(sessionID)
              const previousAcpTitle = currentBinding?.acpTitle || lastNotifiedTitle || undefined
              lastNotifiedTitle = snap.title
              if (currentBinding?.titleLocked) {
                opts.sessionMap.update(sessionID, { acpTitle: snap.title, trajectoryId: lastTrajectoryId })
              } else if (opts.onTitleDiscovered) {
                // Record ACP's title only; `onTitleDiscovered` checks OpenCode's live title before
                // writing `binding.title` or calling `ctx.session.update` so user renames are never reverted.
                opts.sessionMap.update(sessionID, { acpTitle: snap.title, trajectoryId: lastTrajectoryId })
                opts.onTitleDiscovered({
                  sessionID,
                  cascadeId: activeCascadeId,
                  title: snap.title,
                  ...(previousAcpTitle ? { previousAcpTitle } : {}),
                })
              } else {
                const patch: { title?: string; acpTitle: string; trajectoryId: string } = {
                  acpTitle: snap.title,
                  trajectoryId: lastTrajectoryId,
                }
                if (
                  !currentBinding?.title ||
                  isPlaceholderSessionTitle(currentBinding.title) ||
                  (previousAcpTitle && currentBinding.title === previousAcpTitle)
                ) {
                  patch.title = snap.title
                }
                opts.sessionMap.update(sessionID, patch)
              }
            }

            if (sessionID && snap.currentModeId && snap.currentModeId !== lastNotifiedMode) {
              const normMode = normalizeAcpMode(snap.currentModeId)
              if (normMode) {
                lastNotifiedMode = normMode
                opts.sessionMap.update(sessionID, {
                  mode: normMode,
                  ...(normMode !== "plan" ? { nonPlanMode: normMode } : {}),
                })
                opts.onModeChanged?.({ sessionID, cascadeId: activeCascadeId, mode: normMode })
              }
            }

            if (sessionID && snap.currentThoughtLevel && snap.currentThoughtLevel !== lastNotifiedThoughtLevel) {
              lastNotifiedThoughtLevel = snap.currentThoughtLevel
              opts.sessionMap.update(sessionID, { thoughtLevel: snap.currentThoughtLevel })
              opts.onThoughtLevelChanged?.({
                sessionID,
                cascadeId: activeCascadeId,
                thoughtLevel: snap.currentThoughtLevel,
              })
            }

            for (const msg of snap.messages || []) {
              processMessage(msg)
            }
            flushStreamTraffic()

            // If a proceed prompt is open and iOS proceeded remotely, abort the local modal.
            if (activeProceed && (!snap.canProceed || snap.isBusy)) {
              const prevUri = activeProceed.uri
              try {
                activeProceed.abort.abort()
              } catch {}
              activeProceed = null
              if (sessionID) {
                opts.onInteractionCleared?.({
                  sessionID,
                  cascadeId: activeCascadeId,
                  previousKey: `proceed:${prevUri}`,
                })
              }
            }

            // Pending interaction lifecycle (native OpenCode question UI — always explicit user input).
            const pi = snap.pendingInteraction
            if (pi && isActionableInteraction(pi)) {
              sawActivity = true
              if (settleTimer) {
                clearTimeout(settleTimer)
                settleTimer = null
              }
              if (activeInteraction && activeInteraction.key !== pi.key) {
                const prevKey = activeInteraction.key
                try {
                  activeInteraction.abort.abort()
                } catch {}
                activeInteraction = null
                if (sessionID) {
                  opts.onInteractionCleared?.({
                    sessionID,
                    cascadeId: activeCascadeId,
                    previousKey: prevKey,
                  })
                }
              }
              if (!handledInteractionKeys.has(pi.key) && !activeInteraction && opts.handleInteraction && sessionID) {
                const abort = new AbortController()
                activeInteraction = { key: pi.key, abort }
                opts.onInteractionPending?.({
                  sessionID,
                  cascadeId: activeCascadeId,
                  interaction: pi,
                })
                opts.traffic?.recordAiSdkInteraction({
                  modelId,
                  sessionID,
                  cascadeId: activeCascadeId,
                  phase: "waiting",
                  interactionType: pi.type,
                  title: pi.title || pi.type,
                  target: pi.target || undefined,
                  detail: {
                    stepIndex: pi.stepIndex,
                    substepIndex: pi.substepIndex,
                    ...(pi.riskLevel ? { riskLevel: pi.riskLevel } : {}),
                    ...(pi.riskReason ? { riskReason: pi.riskReason } : {}),
                    optionCount: pi.options.length,
                  },
                })
                const runInteraction = () =>
                  opts.handleInteraction!({
                    sessionID,
                    cascadeId: activeCascadeId,
                    trajectoryId: pi.trajectoryId || lastTrajectoryId,
                    interaction: pi,
                    signal: abort.signal,
                  })
                void (opts.traffic ? opts.traffic.runWithSession(sessionID, runInteraction) : runInteraction())
                  .then((res) => {
                    if (activeInteraction?.key === pi.key) {
                      activeInteraction = null
                      opts.onInteractionCleared?.({
                        sessionID,
                        cascadeId: activeCascadeId,
                        previousKey: pi.key,
                      })
                    }
                    opts.traffic?.recordAiSdkInteraction({
                      modelId,
                      sessionID,
                      cascadeId: activeCascadeId,
                      phase: res.cancelled ? "cancelled" : "resolved",
                      interactionType: pi.type,
                      title: pi.title || pi.type,
                      target: pi.target || undefined,
                      summary: res.summary,
                    })
                    if (finished || closed) return
                    if (res.handled) {
                      handledInteractionKeys.add(pi.key)
                      void watcher?.refresh({ forceFull: true }).catch(() => {})
                    }
                  })
                  .catch((err) => {
                    if (activeInteraction?.key === pi.key) {
                      activeInteraction = null
                      opts.onInteractionCleared?.({
                        sessionID,
                        cascadeId: activeCascadeId,
                        previousKey: pi.key,
                      })
                    }
                    const errMsg = err instanceof Error ? err.message : String(err)
                    opts.traffic?.recordAiSdkInteraction({
                      modelId,
                      sessionID,
                      cascadeId: activeCascadeId,
                      phase: "error",
                      interactionType: pi.type,
                      title: pi.title || pi.type,
                      target: pi.target || undefined,
                      summary: `interaction error: ${oneLine(errMsg, 48)}`,
                      isError: true,
                    })
                    opts.log?.(`interaction handler failed for ${activeCascadeId}: ${errMsg}`)
                  })
              }
              return
            }

            // No pending interaction: if an older modal was open, iOS resolved it remotely — cancel modal!
            if (activeInteraction) {
              const prevKey = activeInteraction.key
              try {
                activeInteraction.abort.abort()
              } catch {}
              activeInteraction = null
              if (sessionID) {
                opts.onInteractionCleared?.({
                  sessionID,
                  cascadeId: activeCascadeId,
                  previousKey: prevKey,
                })
              }
            }

            if (snap.isBusy) {
              if (settleTimer) {
                clearTimeout(settleTimer)
                settleTimer = null
              }
              return
            }

            // Layer 2b / Layer 3: Mid-turn recoverable ACP transport disconnect handling.
            if (
              !snap.pendingInteraction &&
              snap.hasError &&
              snap.errorMessage &&
              isRecoverableTransportError(snap.errorMessage) &&
              !transportRecoveryAttempted &&
              !activeTransportRecovery &&
              !abortedExternally &&
              !options.abortSignal?.aborted &&
              typeof opts.client.reconnect === "function"
            ) {
              transportRecoveryAttempted = true
              clearTimers()
              for (const id of deferredTransportErrorIds) emittedErrorIds.add(id)
              deferredTransportErrorIds.clear()
              const disconnectMsg = snap.errorMessage
              const hadRealProgress = emittedRealProgress || effectiveSync || promptBlocks.length === 0
              const abort = new AbortController()
              activeTransportRecovery = { abort }

              const runRecovery = async () => {
                // Close any interrupted in-flight tools cleanly before reconnecting/prompting.
                for (const t of trackedTools.values()) {
                  if (!t.finished) {
                    t.finished = true
                    emit({
                      type: "tool-result",
                      toolCallId: t.callId,
                      toolName: t.toolName,
                      result: `${t.title} [interrupted: ${disconnectMsg}]`,
                      isError: true,
                      dynamic: true,
                    })
                  }
                }
                closeContentBlocks()
                flushStreamTraffic()

                opts.traffic?.recordAiSdkInteraction({
                  modelId,
                  sessionID,
                  cascadeId: activeCascadeId,
                  phase: "waiting",
                  interactionType: "transport_recovery",
                  title: hadRealProgress
                    ? "Reconnecting agy acp after mid-turn disconnect"
                    : "Auto-reconnecting agy acp (pre-output retry)",
                  summary: `reconnect · ${oneLine(disconnectMsg, 44)}`,
                })

                try {
                  await opts.client.reconnect!({ cascadeId: activeCascadeId, cwd: workspaceDir })
                } catch (reconnectErr) {
                  if (activeTransportRecovery?.abort === abort) activeTransportRecovery = null
                  if (finished || closed || abort.signal.aborted) return
                  const recMsg = reconnectErr instanceof Error ? reconnectErr.message : String(reconnectErr)
                  opts.traffic?.recordAiSdkInteraction({
                    modelId,
                    sessionID,
                    cascadeId: activeCascadeId,
                    phase: "error",
                    interactionType: "transport_recovery",
                    title: `Reconnect failed: ${recMsg}`,
                    isError: true,
                  })
                  emitText(`\n\n**Error:** ${disconnectMsg} (auto-reconnect failed: ${recMsg})`)
                  finalize("error", lastSnapshot)
                  return
                }

                if (finished || closed || abort.signal.aborted) {
                  if (activeTransportRecovery?.abort === abort) activeTransportRecovery = null
                  return
                }

                // Refresh baseline after reconnect so neither `session/resume` nor `session/load`
                // replays prior messages or old error banners.
                const postReconnectSnap = opts.client.getCachedSnapshot(activeCascadeId)
                if (postReconnectSnap) {
                  resetBaseline()
                  emittedTextLen.clear()
                  emittedThinkingLen.clear()
                  emittedPlanSigs.clear()
                  emittedToolMsgFallback.clear()
                  captureBaseline(postReconnectSnap)
                  for (const m of postReconnectSnap.messages || []) {
                    if (m.type === "error") emittedErrorIds.add(m.id)
                  }
                }
                sawActivity = false

                // Layer 2b: Zero tools/output ran before disconnect -> safely retry user's original prompt once.
                if (!hadRealProgress) {
                  try {
                    await opts.client.sendMessage({
                      cascadeId: activeCascadeId,
                      text: promptText,
                      promptBlocks,
                      ...(explicitModel ? { model: explicitModel } : {}),
                      ...(resolvedTurnMode ? { mode: resolvedTurnMode } : {}),
                      ...(resolvedTurnThought ? { thoughtLevel: resolvedTurnThought } : {}),
                      queueIfBusy: "auto",
                    })
                    if (activeTransportRecovery?.abort === abort) activeTransportRecovery = null
                    if (finished || closed || abort.signal.aborted) return
                    opts.traffic?.recordAiSdkInteraction({
                      modelId,
                      sessionID,
                      cascadeId: activeCascadeId,
                      phase: "resolved",
                      interactionType: "transport_recovery",
                      title: "Reconnected & retried prompt",
                      summary: "reconnected · retried original prompt",
                    })
                    armStartTimer()
                    void watcher?.refresh({ forceFull: true }).catch(() => {})
                    return
                  } catch (retryErr) {
                    if (activeTransportRecovery?.abort === abort) activeTransportRecovery = null
                    if (finished || closed || abort.signal.aborted) return
                    const retryMsg = retryErr instanceof Error ? retryErr.message : String(retryErr)
                    opts.traffic?.recordAiSdkInteraction({
                      modelId,
                      sessionID,
                      cascadeId: activeCascadeId,
                      phase: "error",
                      interactionType: "transport_recovery",
                      title: `Retry failed: ${retryMsg}`,
                      isError: true,
                    })
                    emitText(`\n\n**Error:** ${disconnectMsg} (retry failed: ${retryMsg})`)
                    finalize("error", lastSnapshot)
                    return
                  }
                }

                // Layer 3: Tools or output already ran -> transport is reconnected & resumed; prompt user interactively.
                if (opts.handleTransportRecovery && sessionID) {
                  try {
                    const res = await opts.handleTransportRecovery({
                      sessionID,
                      cascadeId: activeCascadeId,
                      errorMessage: disconnectMsg,
                      model: explicitModel,
                      signal: abort.signal,
                    })
                    if (activeTransportRecovery?.abort === abort) activeTransportRecovery = null
                    opts.traffic?.recordAiSdkInteraction({
                      modelId,
                      sessionID,
                      cascadeId: activeCascadeId,
                      phase: res.cancelled ? "cancelled" : "resolved",
                      interactionType: "transport_recovery",
                      title: res.continued
                        ? res.customPrompt
                          ? "Reconnected & sent custom reply"
                          : "Reconnected & continued"
                        : "Reconnected & paused",
                    })
                    if (finished || closed || abort.signal.aborted) return
                    if (res.continued) {
                      armStartTimer()
                      void watcher?.refresh({ forceFull: true }).catch(() => {})
                      return
                    }
                    emitText(
                      `\n\n_[agy] Disconnected mid-turn (${disconnectMsg}). Reconnected and resumed session — send a message whenever you're ready to continue._`,
                    )
                    finalize("transport_reconnected", lastSnapshot)
                    return
                  } catch (promptErr) {
                    if (activeTransportRecovery?.abort === abort) activeTransportRecovery = null
                    if (finished || closed || abort.signal.aborted) return
                    const promptMsg = promptErr instanceof Error ? promptErr.message : String(promptErr)
                    opts.traffic?.recordAiSdkInteraction({
                      modelId,
                      sessionID,
                      cascadeId: activeCascadeId,
                      phase: "error",
                      interactionType: "transport_recovery",
                      title: `Recovery prompt error: ${promptMsg}`,
                      isError: true,
                    })
                    emitText(
                      `\n\n_[agy] Disconnected mid-turn (${disconnectMsg}). Reconnected and resumed session — send a message to continue._`,
                    )
                    finalize("transport_reconnected", lastSnapshot)
                    return
                  }
                }

                if (activeTransportRecovery?.abort === abort) activeTransportRecovery = null
                if (finished || closed || abort.signal.aborted) return
                opts.traffic?.recordAiSdkInteraction({
                  modelId,
                  sessionID,
                  cascadeId: activeCascadeId,
                  phase: "resolved",
                  interactionType: "transport_recovery",
                  title: "Reconnected & resumed session",
                })
                emitText(
                  `\n\n**Error:** ${disconnectMsg} _(transport reconnected and session resumed)_`,
                )
                finalize("transport_reconnected", lastSnapshot)
              }

              void (opts.traffic && sessionID ? opts.traffic.runWithSession(sessionID, runRecovery) : runRecovery())
              return
            }

            if (sawActivity) {
              scheduleSettle()
            }
          }

          watcher = createWatcher(opts.client, activeCascadeId, {
            limit: 50,
            cwd: workspaceDir,
            activePollMs,
            idlePollMs,
            preferWs,
            onUpdate: handleSnapshot,
            onDeleted: () => {
              if (!finished && !closed) {
                emitText("\n\n[agy] Session was deleted.")
                finalize("deleted", lastSnapshot)
              }
            },
            onError: (err) => {
              opts.log?.(`watcher error for ${activeCascadeId}: ${err.message}`)
            },
          })

          armStartTimer()
          watcher.start()
          // Trigger an immediate refresh to surface cached state right away.
          void watcher.refresh().catch(() => {})
        }

        void (opts.traffic && sessionID ? opts.traffic.runWithSession(sessionID, runTurn) : runTurn())
      },
      cancel() {
        unregisterSessionAbort()
        if (!finished && activeCascadeId) {
          const stopCall = () => void opts.client.stopCascade(activeCascadeId).catch(() => {})
          if (opts.traffic && sessionID) opts.traffic.runWithSession(sessionID, stopCall)
          else stopCall()
        }
        closed = true
        finished = true
        stopEverything()
        if (onAbort) {
          options.abortSignal?.removeEventListener("abort", onAbort)
          onAbort = null
        }
      },
    })

    return { stream }
  }
}
