import { AsyncLocalStorage } from "node:async_hooks"
import { redactText, type AcpWireEvent } from "./acp/index.js"
import type {
  RpcTrafficEntry,
  TrafficDirection,
  TrafficKind,
  TrafficLayer,
} from "./rpc.ts"

export const TRAFFIC_MAX_ENTRIES = 300
export const TRAFFIC_MAX_PAYLOAD_CHARS = 32_768
export const TRAFFIC_LEASE_TTL_MS = 60_000
export const TRAFFIC_REAPER_INTERVAL_MS = 10_000

const SENSITIVE_KEY_RE = /^(authorization|cookie|set-cookie|x-csrf-token|x-api-key|api_key|apikey|token|secret|password|csrf|ticket)$/i
const SENSITIVE_ENV_NAME_RE = /(authorization|cookie|api[_-]?key|token|secret|password|passwd|credential|bearer|private[_-]?key)/i

const NOISY_ACP_METHODS = new Set(["initialize", "session/list"])
const NOISY_ACP_UPDATES = new Set([
  "available_commands_update",
  "agent_message_chunk",
  "agent_thought_chunk",
  "user_message_chunk",
])

export interface TrafficStoreOptions {
  maxEntries?: number
  maxPayloadChars?: number
  leaseTtlMs?: number
  reaperIntervalMs?: number
  nowFn?: () => number
  resolveSessionId?: (cascadeId: string) => string | undefined
  onEntry?: (entry: RpcTrafficEntry) => void
}

export interface TrafficListQuery {
  sessionID?: string
  cascadeId?: string
  sinceSeq?: number
  limit?: number
  includeNoise?: boolean
  layer?: "all" | "acp" | "aisdk"
}

function compactOptional<T extends Record<string, unknown>>(obj: T): T {
  const out: Record<string, unknown> = {}
  for (const [k, v] of Object.entries(obj)) {
    if (v !== undefined && v !== null) out[k] = v
  }
  return out as T
}

function oneLine(text: string | undefined, max = 64): string {
  const clean = String(text || "").replace(/\s+/g, " ").trim()
  if (clean.length <= max) return clean
  return `${clean.slice(0, Math.max(1, max - 1))}…`
}

function safeJson(value: unknown): string {
  try {
    return JSON.stringify(value)
  } catch {
    return String(value)
  }
}

function formatBinaryPlaceholder(kind: string, byteLen: number): string {
  const kb = Math.max(1, Math.round(byteLen / 1024))
  return `[base64 ${kind} · ~${kb} KB]`
}

function sanitizeJsonValue(value: unknown, depth = 0): unknown {
  if (depth > 16) return "[max-depth]"
  if (value === null || value === undefined) return value
  if (value instanceof Uint8Array) {
    return formatBinaryPlaceholder("bytes", value.byteLength)
  }
  if (typeof value === "string") return redactText(value)
  if (typeof value !== "object") return value

  if (Array.isArray(value)) {
    return value.map((item) => sanitizeJsonValue(item, depth + 1))
  }

  const rec = value as Record<string, unknown>
  // Redact ACP EnvVariable / HttpHeader `{ name, value }` pairs when `name` looks sensitive (e.g. Authorization, *_API_KEY)
  if (
    typeof rec.name === "string" &&
    typeof rec.value === "string" &&
    Object.keys(rec).length === 2 &&
    SENSITIVE_ENV_NAME_RE.test(rec.name)
  ) {
    return { name: rec.name, value: "[REDACTED]" }
  }
  const recType = typeof rec.type === "string" ? rec.type : ""
  const recMime = typeof rec.mimeType === "string" ? rec.mimeType : typeof rec.mediaType === "string" ? rec.mediaType : ""
  const out: Record<string, unknown> = {}
  for (const [key, val] of Object.entries(rec)) {
    const lower = key.toLowerCase()
    if (lower === "accountemail") continue
    if (SENSITIVE_KEY_RE.test(key)) {
      out[key] = "[REDACTED]"
      continue
    }
    if ((lower === "data" || lower === "blob") && typeof val === "string" && val.length > 512) {
      const approxBytes = Math.floor((val.length * 3) / 4)
      out[key] = formatBinaryPlaceholder(recMime || recType || lower, approxBytes)
      continue
    }
    if (lower === "data" && val instanceof Uint8Array) {
      out[key] = formatBinaryPlaceholder(recMime || recType || "bytes", val.byteLength)
      continue
    }
    out[key] = sanitizeJsonValue(val, depth + 1)
  }
  return out
}

export function prepareTrafficPayload(
  raw: unknown,
  opts: { maxChars?: number } = {},
): { payload: string; bytes: number; truncated: boolean } {
  const maxChars = opts.maxChars ?? TRAFFIC_MAX_PAYLOAD_CHARS
  if (raw === undefined || raw === null || raw === "") {
    return { payload: "", bytes: 0, truncated: false }
  }

  let parsed: unknown = undefined
  let isJson = false
  let rawStr = ""
  if (typeof raw === "string") {
    rawStr = raw
    const trimmed = raw.trim()
    if ((trimmed.startsWith("{") && trimmed.endsWith("}")) || (trimmed.startsWith("[") && trimmed.endsWith("]"))) {
      try {
        parsed = JSON.parse(trimmed)
        isJson = true
      } catch {
        isJson = false
      }
    }
  } else {
    parsed = raw
    isJson = true
  }

  if (isJson) {
    const sanitized = sanitizeJsonValue(parsed)
    const compact = safeJson(sanitized)
    const bytes = rawStr ? Buffer.byteLength(rawStr, "utf8") : Buffer.byteLength(compact, "utf8")
    if (compact.length <= maxChars) {
      return { payload: compact, bytes, truncated: false }
    }
    let pretty: string
    try {
      pretty = JSON.stringify(sanitized, null, 2)
    } catch {
      pretty = compact
    }
    return {
      payload: pretty.slice(0, maxChars),
      bytes,
      truncated: true,
    }
  }

  const bytes = Buffer.byteLength(rawStr, "utf8")
  const redacted = redactText(rawStr)
  if (redacted.length <= maxChars) {
    return { payload: redacted, bytes, truncated: false }
  }
  return {
    payload: redacted.slice(0, maxChars),
    bytes,
    truncated: true,
  }
}

function extractPromptPreview(params: unknown): string {
  if (!params || typeof params !== "object") return ""
  const prompt = (params as Record<string, unknown>).prompt
  if (!Array.isArray(prompt)) return ""
  const texts: string[] = []
  let images = 0
  let audios = 0
  let files = 0
  for (const item of prompt) {
    if (!item || typeof item !== "object") continue
    const rec = item as Record<string, unknown>
    if (rec.type === "text" && typeof rec.text === "string") {
      texts.push(rec.text)
    } else if (rec.type === "image") {
      images += 1
    } else if (rec.type === "audio") {
      audios += 1
    } else if (rec.type === "resource" || rec.type === "resource_link") {
      files += 1
    } else if (typeof rec.text === "string") {
      texts.push(rec.text)
    }
  }
  const text = texts.join(" ").trim()
  const tags: string[] = []
  if (images > 0) tags.push(`+${images} img`)
  if (audios > 0) tags.push(`+${audios} audio`)
  if (files > 0) tags.push(`+${files} file${files === 1 ? "" : "s"}`)
  if (text && tags.length > 0) return `${oneLine(text, 38)} (${tags.join(", ")})`
  if (text) return oneLine(text, 48)
  if (tags.length > 0) return tags.join(", ")
  return ""
}

function summarizeAcpEvent(event: AcpWireEvent): { target: string; summary: string; isNoise: boolean; isError: boolean } {
  const method = event.method || event.event || "acp"
  const hasErr = Boolean(event.error)

  if (event.kind === "acp.lifecycle") {
    const ev = event.event || "lifecycle"
    const isErr = ev === "error" || hasErr
    const isNoise = ev === "stderr" && !isErr
    let summary = `acp ${ev}`
    if (ev === "spawn" && event.detail && typeof event.detail === "object") {
      const d = event.detail as { command?: string; args?: string[]; pid?: number }
      summary = `spawn ${d.command || "agy"} ${(d.args || []).join(" ")} (pid=${d.pid ?? "?"})`
    } else if (ev === "initialized" && event.detail && typeof event.detail === "object") {
      const info = (event.detail as { agentInfo?: { name?: string; version?: string } }).agentInfo
      summary = `initialized · ${info?.name || "Antigravity ACP"} ${info?.version || ""}`.trim()
    } else if (ev === "stderr" && event.detail && typeof event.detail === "object") {
      summary = `stderr · ${oneLine(String((event.detail as { message?: string }).message || ""), 52)}`
    } else if (isErr) {
      summary = `error · ${oneLine(String(event.error || "unknown"), 52)}`
    }
    return { target: `lifecycle/${ev}`, summary, isNoise, isError: isErr }
  }

  if (event.kind === "acp.request") {
    let summary = method
    const params = (event.params && typeof event.params === "object" ? event.params : {}) as Record<string, unknown>
    if (method === "session/prompt") {
      const preview = extractPromptPreview(params)
      summary = preview ? `prompt · "${preview}"` : "session/prompt"
    } else if (method === "session/new") {
      summary = `session/new · ${oneLine(String(params.cwd || ""), 42)}`
    } else if (method === "session/fork") {
      summary = `session/fork · ${String(params.sessionId || "").slice(0, 8)}`
    } else if (method === "session/load" || method === "session/resume") {
      summary = `${method} · ${String(params.sessionId || "").slice(0, 8)}`
    } else if (method === "session/set_model") {
      summary = `set_model · ${String(params.modelId || "")}`
    } else if (method === "session/set_mode") {
      summary = `set_mode · ${String(params.modeId || "")}`
    } else if (method === "session/set_config_option") {
      summary = `set_config · ${String(params.configId || "")}=${String(params.value || "")}`
    } else if (method === "authenticate") {
      summary = `authenticate · ${String(params.methodId || "")}`
    } else if (method === "logout") {
      summary = "logout"
    }
    return {
      target: method,
      summary,
      isNoise: NOISY_ACP_METHODS.has(method),
      isError: false,
    }
  }

  if (event.kind === "acp.response") {
    const dur = typeof event.durationMs === "number" ? `${Math.max(0, Math.round(event.durationMs))}ms` : ""
    if (hasErr) {
      const errObj = event.error as { code?: number; message?: string } | undefined
      const errMsg = errObj?.message || String(event.error)
      return {
        target: method,
        summary: `ERR ${errObj?.code ?? ""} ${dur} · ${oneLine(errMsg, 48)}`.trim(),
        isNoise: false,
        isError: true,
      }
    }
    const res = (event.result && typeof event.result === "object" ? event.result : {}) as Record<string, unknown>
    let detail = method
    if ((method === "session/new" || method === "session/fork") && typeof res.sessionId === "string") {
      detail = `session ${res.sessionId.slice(0, 8)}`
    } else if (method === "session/list" && Array.isArray(res.sessions)) {
      detail = `${res.sessions.length} session(s)`
    } else if (method === "session/prompt" && typeof res.stopReason === "string") {
      detail = `stop=${res.stopReason}`
    }
    return {
      target: method,
      summary: `ok ${dur} · ${detail}`.trim(),
      isNoise: NOISY_ACP_METHODS.has(method),
      isError: false,
    }
  }

  if (event.kind === "acp.server_request") {
    const params = (event.params && typeof event.params === "object" ? event.params : {}) as Record<string, unknown>
    const toolCall = (params.toolCall && typeof params.toolCall === "object"
      ? params.toolCall
      : {}) as Record<string, unknown>
    const summary =
      method === "session/request_permission"
        ? `permission · ${oneLine(String(toolCall.title || toolCall.name || "action"), 48)}`
        : `${method} · ${oneLine(String(params.message || ""), 44)}`
    return { target: method, summary, isNoise: false, isError: false }
  }

  if (event.kind === "acp.server_response") {
    const res = (event.result && typeof event.result === "object" ? event.result : {}) as Record<string, unknown>
    const outcome = (res.outcome && typeof res.outcome === "object" ? res.outcome : {}) as Record<string, unknown>
    const detail =
      outcome.outcome === "selected"
        ? `selected:${String(outcome.optionId || "")}`
        : outcome.outcome
          ? String(outcome.outcome)
          : hasErr
            ? "error"
            : "ok"
    return {
      target: method,
      summary: `reply ${method} · ${detail}`,
      isNoise: false,
      isError: hasErr,
    }
  }

  // acp.notification
  const params = (event.params && typeof event.params === "object" ? event.params : {}) as Record<string, unknown>
  if (method === "session/update") {
    const update = (params.update && typeof params.update === "object" ? params.update : {}) as Record<string, unknown>
    const kind = String(update.sessionUpdate || "update")
    if (kind === "tool_call" || kind === "tool_call_update") {
      const name = String(update.name || update.kind || "tool")
      const st = String(update.status || "")
      const title = oneLine(String(update.title || ""), 36)
      return {
        target: `update:${kind}`,
        summary: `${name} [${st}]${title ? ` · ${title}` : ""}`,
        isNoise: false,
        isError: st === "failed",
      }
    }
    if (kind === "usage_update") {
      const used = typeof update.used === "number" ? update.used : undefined
      const size = typeof update.size === "number" ? update.size : undefined
      const hasTurn = Boolean((update._meta as Record<string, any> | undefined)?.antigravity?.turnUsage)
      return {
        target: "update:usage_update",
        summary: `usage ${used ?? "?"}/${size ?? "?"}`,
        isNoise: !hasTurn,
        isError: false,
      }
    }
    if (kind === "plan") {
      const entries = Array.isArray(update.entries) ? update.entries : []
      return {
        target: "update:plan",
        summary: `plan (${entries.length} step${entries.length === 1 ? "" : "s"})`,
        isNoise: false,
        isError: false,
      }
    }
    if (kind === "session_info_update") {
      return {
        target: "update:session_info_update",
        summary: `title · "${oneLine(String(update.title || ""), 44)}"`,
        isNoise: false,
        isError: false,
      }
    }
    const content = (update.content && typeof update.content === "object" ? update.content : {}) as Record<string, unknown>
    const preview = typeof content.text === "string" ? oneLine(content.text, 40) : ""
    return {
      target: `update:${kind}`,
      summary: preview ? `${kind} · "${preview}"` : kind,
      isNoise: NOISY_ACP_UPDATES.has(kind),
      isError: false,
    }
  }

  return {
    target: method,
    summary: method,
    isNoise: false,
    isError: hasErr,
  }
}

function summarizeStreamParts(parts: ReadonlyArray<Record<string, unknown>>): string {
  let textChars = 0
  let reasoningChars = 0
  const toolCalls: string[] = []
  let toolResults = 0
  for (const part of parts) {
    const t = String(part.type || "")
    if (t === "text-delta" && typeof part.delta === "string") textChars += part.delta.length
    else if (t === "reasoning-delta" && typeof part.delta === "string") reasoningChars += part.delta.length
    else if (t === "tool-call" && typeof part.toolName === "string") toolCalls.push(part.toolName)
    else if (t === "tool-result") toolResults += 1
  }
  const bits: string[] = []
  if (reasoningChars > 0) bits.push(`think +${reasoningChars}c`)
  if (toolCalls.length > 0) bits.push(`tools: ${toolCalls.slice(0, 4).join(", ")}`)
  if (toolResults > 0) bits.push(`${toolResults} result${toolResults === 1 ? "" : "s"}`)
  if (textChars > 0) bits.push(`text +${textChars}c`)
  if (bits.length === 0) bits.push(`${parts.length} part${parts.length === 1 ? "" : "s"}`)
  return bits.join(" · ")
}

/**
 * Bounded in-memory ring buffer capturing raw official `agy acp` JSON-RPC wire frames
 * and AI SDK v3 stream activity for the `/agy-traffic` inspector pane.
 */
export class TrafficStore {
  private readonly entries: RpcTrafficEntry[] = []
  private readonly maxEntries: number
  private readonly maxPayloadChars: number
  private readonly leaseTtlMs: number
  private readonly nowFn: () => number
  private resolveSessionId?: (cascadeId: string) => string | undefined
  private onEntry?: (entry: RpcTrafficEntry) => void
  private readonly sessionContext = new AsyncLocalStorage<string>()
  private readonly subscribers = new Map<string, number>()
  private readonly pendingNewSessionSeqByRpcId = new Map<string, number>()
  private reaperTimer: ReturnType<typeof setInterval> | null = null
  private seq = 0
  private disposed = false

  constructor(options: TrafficStoreOptions = {}) {
    this.maxEntries = options.maxEntries ?? TRAFFIC_MAX_ENTRIES
    this.maxPayloadChars = options.maxPayloadChars ?? TRAFFIC_MAX_PAYLOAD_CHARS
    this.leaseTtlMs = options.leaseTtlMs ?? TRAFFIC_LEASE_TTL_MS
    this.nowFn = options.nowFn ?? Date.now
    this.resolveSessionId = options.resolveSessionId
    this.onEntry = options.onEntry

    const reaperMs = options.reaperIntervalMs ?? TRAFFIC_REAPER_INTERVAL_MS
    if (reaperMs > 0) {
      this.reaperTimer = setInterval(() => this.reapExpiredSubscribers(), reaperMs)
      this.reaperTimer.unref?.()
    }
  }

  runWithSession<T>(sessionID: string, fn: () => T): T {
    if (!sessionID) return fn()
    return this.sessionContext.run(sessionID, fn)
  }

  currentSessionId(): string | undefined {
    return this.sessionContext.getStore()
  }

  setHandlers(handlers: {
    resolveSessionId?: (cascadeId: string) => string | undefined
    onEntry?: (entry: RpcTrafficEntry) => void
  }): void {
    if ("resolveSessionId" in handlers) {
      this.resolveSessionId = handlers.resolveSessionId
    }
    if ("onEntry" in handlers) {
      this.onEntry = handlers.onEntry
    }
  }

  subscribe(clientId: string): { ok: boolean; leaseMs: number } {
    if (this.disposed) return { ok: false, leaseMs: this.leaseTtlMs }
    this.subscribers.set(clientId, this.nowFn() + this.leaseTtlMs)
    return { ok: true, leaseMs: this.leaseTtlMs }
  }

  unsubscribe(clientId: string): { ok: boolean } {
    this.subscribers.delete(clientId)
    return { ok: true }
  }

  reapExpiredSubscribers(): number {
    const now = this.nowFn()
    let removed = 0
    for (const [id, expiresAt] of [...this.subscribers.entries()]) {
      if (expiresAt <= now) {
        this.subscribers.delete(id)
        removed += 1
      }
    }
    return removed
  }

  activeSubscriberCount(): number {
    this.reapExpiredSubscribers()
    return this.subscribers.size
  }

  totalBuffered(): number {
    return this.entries.length
  }

  private pushEntry(input: {
    layer: TrafficLayer
    direction: TrafficDirection
    kind: TrafficKind
    method?: string
    target: string
    summary: string
    sessionID?: string
    cascadeId?: string
    status?: number
    durationMs?: number
    isError?: boolean
    isNoise: boolean
    rawPayload: unknown
  }): RpcTrafficEntry {
    const cascadeId = input.cascadeId?.trim() || undefined
    const sessionID =
      input.sessionID?.trim() ||
      this.currentSessionId() ||
      (cascadeId && this.resolveSessionId ? this.resolveSessionId(cascadeId) : undefined)

    const prepared = prepareTrafficPayload(input.rawPayload, { maxChars: this.maxPayloadChars })
    const entry: RpcTrafficEntry = compactOptional({
      seq: ++this.seq,
      timestamp: new Date(this.nowFn()).toISOString(),
      layer: input.layer,
      direction: input.direction,
      kind: input.kind,
      method: input.method,
      target: input.target,
      summary: input.summary,
      sessionID,
      cascadeId,
      status: input.status,
      durationMs: input.durationMs,
      isError: input.isError ? true : undefined,
      isNoise: input.isNoise,
      bytes: prepared.bytes,
      truncated: prepared.truncated ? true : undefined,
      payload: prepared.payload,
    })

    this.entries.push(entry)
    while (this.entries.length > this.maxEntries) {
      // Preserve real (non-noise) prompts, tool calls, permissions, and replies over noisy streaming chunks.
      const noiseIdx = this.entries.findIndex((e) => e.isNoise)
      if (noiseIdx >= 0) {
        this.entries.splice(noiseIdx, 1)
      } else {
        this.entries.shift()
      }
    }

    if (!this.disposed && this.onEntry && this.activeSubscriberCount() > 0) {
      try {
        this.onEntry(entry)
      } catch {
        // never break provider/client operations due to UI subscribers
      }
    }

    return entry
  }

  backfillCascadeId(entrySeq: number, cascadeId: string): void {
    const clean = cascadeId.trim()
    if (!clean) return
    const target = this.entries.find((e) => e.seq === entrySeq)
    if (target && !target.cascadeId) {
      target.cascadeId = clean
    }
  }

  recordAcpWireEvent(event: AcpWireEvent, opts: { sessionID?: string } = {}): RpcTrafficEntry {
    const { target, summary, isNoise, isError } = summarizeAcpEvent(event)
    const cascadeId = event.sessionId?.trim() || undefined

    const rawPayload = compactOptional({
      ...(event.id !== undefined ? { id: event.id } : {}),
      ...(event.method ? { method: event.method } : {}),
      ...(event.event ? { event: event.event } : {}),
      ...(event.params !== undefined ? { params: event.params } : {}),
      ...(event.result !== undefined ? { result: event.result } : {}),
      ...(event.error !== undefined ? { error: event.error } : {}),
      ...(event.detail !== undefined ? { detail: event.detail } : {}),
    })

    const entry = this.pushEntry({
      layer: "acp",
      direction: event.direction,
      kind: event.kind,
      method: event.method || event.event,
      target,
      summary,
      sessionID: opts.sessionID,
      cascadeId,
      durationMs: typeof event.durationMs === "number" ? Math.max(0, Math.round(event.durationMs)) : undefined,
      isError,
      isNoise,
      rawPayload,
    })

    // Correlate `session/new` request with its newly assigned sessionId from the response!
    if (event.kind === "acp.request" && event.method === "session/new" && event.id !== undefined && event.id !== null) {
      this.pendingNewSessionSeqByRpcId.set(String(event.id), entry.seq)
    } else if (event.kind === "acp.response" && event.id !== undefined && event.id !== null) {
      const reqSeq = this.pendingNewSessionSeqByRpcId.get(String(event.id))
      if (reqSeq !== undefined) {
        this.pendingNewSessionSeqByRpcId.delete(String(event.id))
        if (cascadeId) {
          this.backfillCascadeId(reqSeq, cascadeId)
        }
      }
    }

    return entry
  }

  recordAiSdkPrompt(input: {
    modelId: string
    kind: string
    sessionID?: string
    cascadeId?: string
    workspaceDir: string
    iosSync?: boolean
    extractedPrompt: string
    rawPrompt: unknown
  }): RpcTrafficEntry {
    const isAux = input.kind !== "primary"
    const label = isAux ? `aux:${input.kind}` : input.iosSync ? "sync" : "prompt"
    const preview = input.extractedPrompt ? ` · "${oneLine(input.extractedPrompt, 48)}"` : ""
    return this.pushEntry({
      layer: "aisdk",
      direction: "in",
      kind: "aisdk.prompt",
      method: "doStream",
      target: `agy/${input.modelId}`,
      summary: `${label} (${input.modelId})${preview}`,
      sessionID: input.sessionID,
      cascadeId: input.cascadeId,
      isNoise: isAux,
      rawPayload: {
        modelId: input.modelId,
        kind: input.kind,
        ...(input.sessionID ? { sessionID: input.sessionID } : {}),
        ...(input.cascadeId ? { cascadeId: input.cascadeId } : {}),
        workspaceDir: input.workspaceDir,
        extractedPrompt: input.extractedPrompt,
        rawPrompt: input.rawPrompt,
      },
    })
  }

  recordAiSdkStream(input: {
    modelId: string
    sessionID?: string
    cascadeId?: string
    parts: ReadonlyArray<Record<string, unknown>>
    isAux?: boolean
  }): RpcTrafficEntry | null {
    if (input.parts.length === 0) return null
    return this.pushEntry({
      layer: "aisdk",
      direction: "out",
      kind: "aisdk.stream",
      method: "stream",
      target: `agy/${input.modelId}`,
      summary: summarizeStreamParts(input.parts),
      sessionID: input.sessionID,
      cascadeId: input.cascadeId,
      isNoise: Boolean(input.isAux),
      rawPayload: {
        modelId: input.modelId,
        ...(input.cascadeId ? { cascadeId: input.cascadeId } : {}),
        count: input.parts.length,
        parts: input.parts,
      },
    })
  }

  recordAiSdkInteraction(input: {
    modelId: string
    sessionID?: string
    cascadeId?: string
    phase: "waiting" | "resolved" | "cancelled" | "error"
    interactionType: string
    title: string
    target?: string
    summary?: string
    detail?: Record<string, unknown>
    isError?: boolean
  }): RpcTrafficEntry {
    const label = input.summary
      ? input.summary
      : `${input.phase} (${input.interactionType}) · ${oneLine(input.title, 44)}${input.target ? ` — ${oneLine(input.target, 32)}` : ""}`
    return this.pushEntry({
      layer: "aisdk",
      direction: input.phase === "waiting" ? "event" : "out",
      kind: "aisdk.interaction",
      method: input.phase,
      target: `agy/${input.modelId}`,
      summary: label,
      sessionID: input.sessionID,
      cascadeId: input.cascadeId,
      isError: Boolean(input.isError || input.phase === "error"),
      isNoise: false,
      rawPayload: {
        phase: input.phase,
        interactionType: input.interactionType,
        title: input.title,
        ...(input.target ? { target: input.target } : {}),
        ...(input.cascadeId ? { cascadeId: input.cascadeId } : {}),
        ...(input.sessionID ? { sessionID: input.sessionID } : {}),
        ...(input.detail ? { detail: input.detail } : {}),
      },
    })
  }

  recordAiSdkFinish(input: {
    modelId: string
    sessionID?: string
    cascadeId?: string
    finishReason: unknown
    usage: unknown
    durationMs: number
    isError?: boolean
    isAux?: boolean
  }): RpcTrafficEntry {
    const fr = (input.finishReason && typeof input.finishReason === "object"
      ? input.finishReason
      : {}) as { unified?: string; raw?: string }
    const u = (input.usage && typeof input.usage === "object" ? input.usage : {}) as {
      inputTokens?: { total?: number }
      outputTokens?: { total?: number }
    }
    const reason = fr.raw || fr.unified || "stop"
    const inTok = typeof u.inputTokens?.total === "number" ? u.inputTokens.total : undefined
    const outTok = typeof u.outputTokens?.total === "number" ? u.outputTokens.total : undefined
    const tokBits =
      inTok !== undefined || outTok !== undefined
        ? ` · in:${inTok ?? "?"} out:${outTok ?? "?"}`
        : ""
    return this.pushEntry({
      layer: "aisdk",
      direction: "out",
      kind: "aisdk.finish",
      method: "finish",
      target: `agy/${input.modelId}`,
      summary: `finish (${reason})${tokBits} · ${Math.max(0, Math.round(input.durationMs))}ms`,
      sessionID: input.sessionID,
      cascadeId: input.cascadeId,
      durationMs: Math.max(0, Math.round(input.durationMs)),
      isError: Boolean(input.isError),
      isNoise: Boolean(input.isAux),
      rawPayload: {
        modelId: input.modelId,
        ...(input.cascadeId ? { cascadeId: input.cascadeId } : {}),
        finishReason: input.finishReason,
        usage: input.usage,
        durationMs: Math.max(0, Math.round(input.durationMs)),
      },
    })
  }

  list(query: TrafficListQuery = {}): RpcTrafficEntry[] {
    const sessionID = query.sessionID?.trim() || ""
    const cascadeId = query.cascadeId?.trim() || ""
    const hasScopeFilter = Boolean(sessionID || cascadeId)
    const layer = query.layer ?? "all"
    const includeNoise = Boolean(query.includeNoise)
    const sinceSeq = typeof query.sinceSeq === "number" ? query.sinceSeq : 0
    const limit = Math.max(1, Math.min(this.maxEntries, query.limit ?? 200))

    const filtered: RpcTrafficEntry[] = []
    for (const entry of this.entries) {
      if (sinceSeq > 0 && entry.seq <= sinceSeq) continue
      if (!includeNoise && entry.isNoise) continue
      if (layer !== "all" && entry.layer !== layer) continue
      if (hasScopeFilter) {
        const matchSession = Boolean(sessionID && entry.sessionID === sessionID)
        const matchCascade = Boolean(cascadeId && entry.cascadeId === cascadeId)
        if (!matchSession && !matchCascade) continue
      }
      filtered.push(entry)
    }

    if (filtered.length > limit) {
      return filtered.slice(filtered.length - limit)
    }
    return filtered
  }

  clear(scope: { sessionID?: string; cascadeId?: string } = {}): number {
    const sessionID = scope.sessionID?.trim() || ""
    const cascadeId = scope.cascadeId?.trim() || ""
    if (!sessionID && !cascadeId) {
      const count = this.entries.length
      this.entries.length = 0
      this.pendingNewSessionSeqByRpcId.clear()
      return count
    }

    let cleared = 0
    for (let i = this.entries.length - 1; i >= 0; i--) {
      const entry = this.entries[i]!
      const matchSession = Boolean(sessionID && entry.sessionID === sessionID)
      const matchCascade = Boolean(cascadeId && entry.cascadeId === cascadeId)
      if (matchSession || matchCascade) {
        this.entries.splice(i, 1)
        cleared += 1
      }
    }
    return cleared
  }

  dispose(): void {
    if (this.disposed) return
    this.disposed = true
    if (this.reaperTimer) {
      clearInterval(this.reaperTimer)
      this.reaperTimer = null
    }
    this.subscribers.clear()
    this.entries.length = 0
    this.pendingNewSessionSeqByRpcId.clear()
  }
}
