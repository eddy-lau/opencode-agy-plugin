import { AsyncLocalStorage } from "node:async_hooks"
import { redactText, redactUrl } from "@mgy-toolkit/gateway-client"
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

const CONNECT_RPC_PREFIX = "/api/exa.language_server_pb.LanguageServerService/"

const SENSITIVE_HEADER_RE = /^(authorization|cookie|set-cookie|x-csrf-token|x-api-key|proxy-authorization)$|(token|secret|password|csrf)/i

const ALWAYS_NOISY_TARGETS = new Set([
  "/gateway/status",
  "/api/v1/auth/ws-ticket",
  "/gateway/models",
  "/gateway/slash-commands",
  "GetAllCascadeTrajectories",
])

const WS_NOISY_TYPES = new Set(["progress", "noop", "retry"])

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
  layer?: "all" | "gateway" | "aisdk"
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

function basenameLike(uri: string | undefined): string {
  if (!uri) return ""
  const clean = uri.split("?")[0] || uri
  return clean.split("/").filter(Boolean).pop() || clean
}

export function redactHeaders(
  input: HeadersInit | Headers | Record<string, string | undefined> | undefined,
): Record<string, string> | undefined {
  if (!input) return undefined
  const out: Record<string, string> = {}
  const add = (rawKey: string, rawVal: unknown) => {
    const key = String(rawKey || "").trim()
    if (!key || rawVal === undefined || rawVal === null) return
    const val = String(rawVal)
    out[key] = SENSITIVE_HEADER_RE.test(key) ? "[REDACTED]" : redactText(val)
  }

  if (typeof Headers !== "undefined" && input instanceof Headers) {
    input.forEach((value, key) => add(key, value))
  } else if (Array.isArray(input)) {
    for (const pair of input) {
      if (Array.isArray(pair) && pair.length >= 2) add(pair[0], pair[1])
    }
  } else if (typeof input === "object") {
    for (const [k, v] of Object.entries(input)) {
      add(k, v)
    }
  }

  return Object.keys(out).length > 0 ? out : undefined
}

function sanitizeJsonValue(value: unknown, opts: { redactTicket?: boolean; depth?: number } = {}): unknown {
  const depth = opts.depth ?? 0
  if (depth > 16) return "[max-depth]"
  if (value === null || value === undefined) return value
  if (typeof value === "string") return redactText(value)
  if (typeof value !== "object") return value

  if (Array.isArray(value)) {
    return value.map((item) => sanitizeJsonValue(item, { ...opts, depth: depth + 1 }))
  }

  const out: Record<string, unknown> = {}
  for (const [key, val] of Object.entries(value as Record<string, unknown>)) {
    const lower = key.toLowerCase()
    if (lower === "accountemail") continue
    if (opts.redactTicket && lower === "ticket") {
      out[key] = "[REDACTED]"
      continue
    }
    if (key === "cascadeConfigRaw") {
      const size = typeof val === "string" ? Buffer.byteLength(val, "utf8") : Buffer.byteLength(safeJson(val), "utf8")
      out[key] = `[omitted cascadeConfigRaw: ${size} bytes]`
      continue
    }
    if (key === "cascadeConfig" && val && typeof val === "object") {
      const serialized = safeJson(val)
      const size = Buffer.byteLength(serialized, "utf8")
      if (size > 512) {
        out[key] = `[omitted cascadeConfig: ${size} bytes]`
        continue
      }
    }
    out[key] = sanitizeJsonValue(val, { ...opts, depth: depth + 1 })
  }
  return out
}

function safeJson(value: unknown): string {
  try {
    return JSON.stringify(value)
  } catch {
    return String(value)
  }
}

export function prepareTrafficPayload(
  raw: unknown,
  opts: { redactTicket?: boolean; maxChars?: number } = {},
): { payload: string; bytes: number; truncated: boolean } {
  const maxChars = opts.maxChars ?? TRAFFIC_MAX_PAYLOAD_CHARS
  const rawStr = typeof raw === "string" ? raw : safeJson(raw)
  const bytes = Buffer.byteLength(rawStr, "utf8")

  if (!rawStr) {
    return { payload: "", bytes: 0, truncated: false }
  }

  let parsed: unknown = undefined
  let isJson = false
  if (typeof raw === "string") {
    const trimmed = raw.trim()
    if ((trimmed.startsWith("{") && trimmed.endsWith("}")) || (trimmed.startsWith("[") && trimmed.endsWith("]"))) {
      try {
        parsed = JSON.parse(trimmed)
        isJson = true
      } catch {
        isJson = false
      }
    }
  } else if (raw !== undefined) {
    parsed = raw
    isJson = true
  }

  if (isJson) {
    const sanitized = sanitizeJsonValue(parsed, { redactTicket: opts.redactTicket })
    const compact = safeJson(sanitized)
    if (compact.length <= maxChars) {
      return { payload: compact, bytes, truncated: false }
    }
    // Truncated JSON is pretty-printed before slicing so the visible prefix remains readable.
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

export function parseGatewayTarget(rawUrl: string): {
  redactedUrl: string
  pathname: string
  target: string
  cascadeId?: string
} {
  const redactedUrl = redactUrl(rawUrl)
  try {
    const u = new URL(rawUrl)
    const pathname = u.pathname || "/"
    const cascadeId = u.searchParams.get("cascadeId")?.trim() || undefined
    const target = pathname.startsWith(CONNECT_RPC_PREFIX)
      ? pathname.slice(CONNECT_RPC_PREFIX.length)
      : pathname
    return { redactedUrl, pathname, target, cascadeId }
  } catch {
    return { redactedUrl, pathname: rawUrl, target: rawUrl }
  }
}

function tryParseJsonObject(raw: unknown): Record<string, unknown> | null {
  if (!raw) return null
  if (typeof raw === "object" && !Array.isArray(raw)) return raw as Record<string, unknown>
  if (typeof raw !== "string") return null
  const trimmed = raw.trim()
  if (!trimmed.startsWith("{")) return null
  try {
    const parsed = JSON.parse(trimmed)
    return parsed && typeof parsed === "object" && !Array.isArray(parsed)
      ? (parsed as Record<string, unknown>)
      : null
  } catch {
    return null
  }
}

function extractCascadeIdFromBody(obj: Record<string, unknown> | null): string | undefined {
  if (!obj) return undefined
  for (const key of ["cascadeId", "conversationId"]) {
    const v = obj[key]
    if (typeof v === "string" && v.trim()) return v.trim()
  }
  return undefined
}

/**
 * Computes a compact change fingerprint for `/gateway/cascade/messages` HTTP responses
 * and `/gateway/cascade/stream` WS frames so identical repeated polls are flagged as noise
 * while any text/thinking/tool/status/interaction delta is always surfaced.
 */
export function computeMessagesFingerprint(obj: Record<string, unknown> | null): string | null {
  if (!obj) return null
  const pi = obj.pendingInteraction && typeof obj.pendingInteraction === "object"
    ? (obj.pendingInteraction as Record<string, unknown>)
    : null
  const piSig = pi
    ? `${pi.type ?? ""}:${pi.stepIndex ?? ""}:${pi.substepIndex ?? 0}:${pi.trajectoryId ?? ""}:${Boolean(pi.dismissed)}`
    : ""
  const msgs = Array.isArray(obj.messages) ? obj.messages : []
  const msgSigs = msgs.slice(-8).map((raw) => {
    const m = (raw && typeof raw === "object" ? raw : {}) as Record<string, unknown>
    const textLen = typeof m.text === "string" ? m.text.length : typeof m.content === "string" ? m.content.length : 0
    const thinkLen = typeof m.thinking === "string" ? m.thinking.length : 0
    const tools = Array.isArray(m.toolDetails)
      ? m.toolDetails.map((t) => {
          const td = (t && typeof t === "object" ? t : {}) as Record<string, unknown>
          return `${td.stepIndex ?? ""}:${td.status ?? ""}:${String(td.summary ?? "").length}`
        }).join(",")
      : ""
    const planItems =
      m.stepPlan && typeof m.stepPlan === "object" && Array.isArray((m.stepPlan as Record<string, unknown>).items)
        ? ((m.stepPlan as Record<string, unknown>).items as Array<Record<string, unknown>>)
            .map((it) => `${it?.status ?? ""}`)
            .join(",")
        : ""
    return `${m.id ?? ""}:${m.type ?? ""}:${textLen}:${thinkLen}:${tools}:${planItems}`
  })
  const queuedLen = Array.isArray(obj.queuedMessages) ? obj.queuedMessages.length : 0
  return [
    String(obj.status ?? ""),
    String(obj.resolvedStatus ?? ""),
    String(Boolean(obj.isBusy ?? obj.isWorking)),
    String(obj.totalSteps ?? ""),
    String(obj.totalMessages ?? msgs.length),
    String(obj.totalTools ?? ""),
    String(obj.historyEpoch ?? ""),
    String(Boolean(obj.hasError)),
    String(obj.errorMessage ?? ""),
    String(Boolean(obj.canProceed)),
    String(obj.proceedArtifactUri ?? ""),
    String(Boolean(obj.interactionDismissed)),
    String(Boolean(obj.proceedDismissed)),
    piSig,
    String(queuedLen),
    msgSigs.join("|"),
  ].join("#")
}

function summarizeSendItems(body: Record<string, unknown>): string {
  const artifactComments = Array.isArray(body.artifactComments) ? body.artifactComments : []
  if (artifactComments.length > 0) {
    const first = artifactComments[0] as Record<string, unknown> | undefined
    const name = basenameLike(typeof first?.artifactUri === "string" ? first.artifactUri : "")
    return name ? `proceed plan · ${name}` : "proceed plan"
  }
  const items = Array.isArray(body.items) ? body.items : []
  const parts: string[] = []
  for (const item of items) {
    if (!item || typeof item !== "object") continue
    const rec = item as Record<string, unknown>
    if (typeof rec.text === "string" && rec.text.trim()) {
      parts.push(rec.text.trim())
    } else if (rec.item && typeof rec.item === "object") {
      const slash = (rec.item as Record<string, unknown>).slashCommand as Record<string, unknown> | undefined
      const info = slash?.info as Record<string, unknown> | undefined
      if (typeof info?.name === "string" && info.name.trim()) {
        parts.push(`/${info.name.trim()}`)
      }
    }
  }
  const joined = parts.join(" ").trim()
  const queued = body.deliveryStrategy === 2 ? " [queued]" : ""
  const modelTag = typeof body.model === "string" && body.model ? ` (${body.model})` : ""
  if (joined) return `prompt "${oneLine(joined, 48)}"${queued}${modelTag}`
  return `send message (${items.length} item${items.length === 1 ? "" : "s"})${queued}${modelTag}`
}

function summarizeMessagesPayload(obj: Record<string, unknown> | null, prefix: string): string {
  if (!obj) return prefix
  const status = String(obj.resolvedStatus || obj.status || "").replace(/^CASCADE_RUN_STATUS_/, "") || "IDLE"
  const msgs = Array.isArray(obj.messages) ? obj.messages : []
  const totalMsgs = typeof obj.totalMessages === "number" ? obj.totalMessages : msgs.length
  const totalSteps = typeof obj.totalSteps === "number" ? obj.totalSteps : undefined
  const bits: string[] = [prefix, status]
  if (totalSteps !== undefined) bits.push(`${totalSteps}st`)
  bits.push(`${totalMsgs}msg`)
  const pi = obj.pendingInteraction && typeof obj.pendingInteraction === "object"
    ? (obj.pendingInteraction as Record<string, unknown>)
    : null
  if (pi && !pi.dismissed) {
    bits.push(`[ACTION:${String(pi.type || "approval")}]`)
  } else if (obj.canProceed && !obj.proceedDismissed) {
    bits.push("[PROCEED]")
  } else if (obj.hasError && obj.errorMessage) {
    bits.push(`ERR:${oneLine(String(obj.errorMessage), 32)}`)
  } else if (msgs.length > 0) {
    const last = msgs[msgs.length - 1] as Record<string, unknown> | undefined
    const preview =
      typeof last?.text === "string" && last.text.trim()
        ? last.text
        : typeof last?.thinking === "string" && last.thinking.trim()
          ? `think: ${last.thinking}`
          : typeof last?.focusText === "string" && last.focusText.trim()
            ? last.focusText
            : ""
    if (preview) bits.push(`"${oneLine(preview, 36)}"`)
  }
  return bits.join(" · ")
}

function summarizeHttpRequest(method: string, target: string, bodyObj: Record<string, unknown> | null): string {
  if (target === "/gateway/cascade/new" && bodyObj) {
    const prompt = typeof bodyObj.prompt === "string" ? bodyObj.prompt.trim() : ""
    const model = typeof bodyObj.model === "string" && bodyObj.model ? ` (${bodyObj.model})` : ""
    return prompt ? `new cascade · "${oneLine(prompt, 46)}"${model}` : `new cascade (empty prompt)${model}`
  }
  if (target === "SendUserCascadeMessage" && bodyObj) {
    return summarizeSendItems(bodyObj)
  }
  if (target === "/gateway/cascade/interaction" && bodyObj) {
    const type = String(bodyObj.type || "interaction")
    const action = bodyObj.skipped
      ? "skip"
      : Array.isArray(bodyObj.questionResponses)
        ? `${bodyObj.questionResponses.length} answer(s)`
        : bodyObj.writeInResponse
          ? `"${oneLine(String(bodyObj.writeInResponse), 32)}"`
          : bodyObj.allow
            ? `allow (${String(bodyObj.optionId || "1")})`
            : `deny (${String(bodyObj.optionId || "")})`
    return `interaction ${type} · ${action}`
  }
  if (target === "ForceStopCascadeTree" && bodyObj) {
    const cid = String(bodyObj.conversationId || "")
    return `stop cascade ${cid.slice(0, 8)}`
  }
  if (target === "DeleteCascadeTrajectory" && bodyObj) {
    const cid = String(bodyObj.cascadeId || "")
    return `delete cascade ${cid.slice(0, 8)}`
  }
  if (target === "/gateway/cascade/proceed/dismiss") return "dismiss plan proceed"
  if (target === "/gateway/cascade/task/stop") return "stop task"
  return `${method} ${target}`
}

function summarizeHttpResponse(
  target: string,
  status: number | undefined,
  durationMs: number,
  bodyObj: Record<string, unknown> | null,
  errorText?: string,
): string {
  const statusStr = typeof status === "number" ? `${status}` : "ERR"
  if (errorText) {
    return `${statusStr} ${durationMs}ms · ${oneLine(errorText, 48)}`
  }
  if (target === "/gateway/cascade/new" && typeof bodyObj?.cascadeId === "string") {
    return `${statusStr} ${durationMs}ms · cascade ${bodyObj.cascadeId.slice(0, 8)}`
  }
  if (target === "/gateway/cascade/messages") {
    return summarizeMessagesPayload(bodyObj, `${statusStr} ${durationMs}ms`)
  }
  if (bodyObj && typeof bodyObj.error === "string" && bodyObj.error) {
    return `${statusStr} ${durationMs}ms · ${oneLine(bodyObj.error, 48)}`
  }
  return `${statusStr} ${durationMs}ms · ${target}`
}

function summarizeStreamParts(parts: ReadonlyArray<Record<string, unknown>>): string {
  let textChars = 0
  let reasoningChars = 0
  const toolCalls: string[] = []
  let toolResults = 0
  const other: string[] = []

  for (const part of parts) {
    const type = String(part.type || "")
    if (type === "text-delta") {
      textChars += typeof part.delta === "string" ? part.delta.length : 0
    } else if (type === "reasoning-delta") {
      reasoningChars += typeof part.delta === "string" ? part.delta.length : 0
    } else if (type === "tool-call") {
      toolCalls.push(String(part.toolName || "tool"))
    } else if (type === "tool-result") {
      toolResults += 1
    } else if (
      type &&
      type !== "text-start" &&
      type !== "text-end" &&
      type !== "reasoning-start" &&
      type !== "reasoning-end" &&
      type !== "tool-input-start" &&
      type !== "tool-input-end"
    ) {
      other.push(type)
    }
  }

  const bits: string[] = []
  if (reasoningChars > 0) bits.push(`reasoning(+${reasoningChars})`)
  if (toolCalls.length > 0) bits.push(`tool(${toolCalls.slice(0, 3).join(",")}${toolCalls.length > 3 ? "…" : ""})`)
  if (toolResults > 0) bits.push(`result(${toolResults})`)
  if (textChars > 0) bits.push(`text(+${textChars})`)
  if (bits.length === 0 && other.length > 0) bits.push(other.slice(0, 3).join(", "))
  if (bits.length === 0) bits.push(`${parts.length} part(s)`)
  return bits.join(" · ")
}

/**
 * Server-side in-memory ring buffer capturing raw gateway HTTP/ConnectRPC/WS traffic
 * and AI SDK v3 prompt/stream boundary traffic for the `/mgy-traffic` TUI pane.
 */
export class TrafficStore {
  private readonly maxEntries: number
  private readonly maxPayloadChars: number
  private readonly leaseTtlMs: number
  private readonly reaperIntervalMs: number
  private readonly nowFn: () => number
  private readonly resolveSessionId?: (cascadeId: string) => string | undefined
  private readonly onEntry?: (entry: RpcTrafficEntry) => void

  private readonly sessionStorage = new AsyncLocalStorage<string>()
  private readonly entries: RpcTrafficEntry[] = []
  private readonly subscribers = new Map<string, number>() // clientId -> expiresAtMs
  private readonly lastFingerprintByCascade = new Map<string, string>()

  private seq = 0
  private reaperTimer: ReturnType<typeof setInterval> | null = null
  private disposed = false

  constructor(options: TrafficStoreOptions = {}) {
    this.maxEntries = Math.max(10, options.maxEntries ?? TRAFFIC_MAX_ENTRIES)
    this.maxPayloadChars = Math.max(512, options.maxPayloadChars ?? TRAFFIC_MAX_PAYLOAD_CHARS)
    this.leaseTtlMs = Math.max(1_000, options.leaseTtlMs ?? TRAFFIC_LEASE_TTL_MS)
    this.reaperIntervalMs = Math.max(1_000, options.reaperIntervalMs ?? TRAFFIC_REAPER_INTERVAL_MS)
    this.nowFn = options.nowFn ?? Date.now
    this.resolveSessionId = options.resolveSessionId
    this.onEntry = options.onEntry
  }

  runWithSession<T>(sessionID: string | undefined, fn: () => T): T {
    const clean = typeof sessionID === "string" ? sessionID.trim() : ""
    if (!clean) return fn()
    return this.sessionStorage.run(clean, fn)
  }

  currentSessionId(): string | undefined {
    return this.sessionStorage.getStore()
  }

  private ensureReaper() {
    if (this.disposed || this.reaperTimer || this.subscribers.size === 0) return
    this.reaperTimer = setInterval(() => {
      this.reapExpired()
    }, this.reaperIntervalMs)
    this.reaperTimer.unref?.()
  }

  private stopReaperIfEmpty() {
    if (this.subscribers.size === 0 && this.reaperTimer) {
      clearInterval(this.reaperTimer)
      this.reaperTimer = null
    }
  }

  reapExpired(): number {
    const now = this.nowFn()
    let removed = 0
    for (const [clientId, expiresAt] of [...this.subscribers.entries()]) {
      if (expiresAt <= now) {
        this.subscribers.delete(clientId)
        removed += 1
      }
    }
    this.stopReaperIfEmpty()
    return removed
  }

  subscribe(clientId: string): { ok: boolean; leaseMs: number } {
    if (this.disposed || !clientId.trim()) {
      return { ok: false, leaseMs: this.leaseTtlMs }
    }
    this.subscribers.set(clientId, this.nowFn() + this.leaseTtlMs)
    this.ensureReaper()
    return { ok: true, leaseMs: this.leaseTtlMs }
  }

  unsubscribe(clientId: string): { ok: boolean } {
    this.subscribers.delete(clientId)
    this.stopReaperIfEmpty()
    return { ok: true }
  }

  activeSubscriberCount(): number {
    this.reapExpired()
    return this.subscribers.size
  }

  hasActiveSubscribers(): boolean {
    if (this.disposed || this.subscribers.size === 0) return false
    this.reapExpired()
    return this.subscribers.size > 0
  }

  totalBuffered(): number {
    return this.entries.length
  }

  private resolveEffectiveSessionId(explicit?: string, cascadeId?: string): string | undefined {
    if (explicit && explicit.trim()) return explicit.trim()
    const asyncSid = this.currentSessionId()
    if (asyncSid) return asyncSid
    if (cascadeId && this.resolveSessionId) {
      return this.resolveSessionId(cascadeId)
    }
    return undefined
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
    redactTicket?: boolean
    headers?: Record<string, string>
  }): RpcTrafficEntry {
    const prepared = prepareTrafficPayload(input.rawPayload, {
      redactTicket: input.redactTicket,
      maxChars: this.maxPayloadChars,
    })

    const cascadeId = input.cascadeId?.trim() || undefined
    const sessionID = this.resolveEffectiveSessionId(input.sessionID, cascadeId)

    const entry = compactOptional({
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
      isNoise: Boolean(input.isNoise),
      bytes: prepared.bytes,
      truncated: prepared.truncated ? true : undefined,
      headers: input.headers && Object.keys(input.headers).length > 0 ? input.headers : undefined,
      payload: prepared.payload,
    }) as RpcTrafficEntry

    this.entries.push(entry)
    if (this.entries.length > this.maxEntries) {
      this.entries.splice(0, this.entries.length - this.maxEntries)
    }

    if (this.hasActiveSubscribers() && this.onEntry) {
      try {
        this.onEntry(entry)
      } catch {}
    }

    return entry
  }

  backfillCascadeId(seq: number, cascadeId: string): void {
    const clean = cascadeId.trim()
    if (!clean) return
    const existing = this.entries.find((e) => e.seq === seq)
    if (!existing) return
    if (!existing.cascadeId) existing.cascadeId = clean
    if (!existing.sessionID && this.resolveSessionId) {
      const sid = this.resolveSessionId(clean)
      if (sid) existing.sessionID = sid
    }
  }

  recordHttpRequest(input: {
    url: string
    method?: string
    headers?: HeadersInit | Headers | Record<string, string | undefined>
    body?: string
    sessionID?: string
  }): { entry: RpcTrafficEntry; target: string; pathname: string; cascadeId?: string } {
    const method = (input.method || "GET").toUpperCase()
    const parsed = parseGatewayTarget(input.url)
    const bodyObj = tryParseJsonObject(input.body)
    const cascadeId = parsed.cascadeId || extractCascadeIdFromBody(bodyObj)
    const isMessagesGet = parsed.target === "/gateway/cascade/messages" && method === "GET"
    const isNoise = ALWAYS_NOISY_TARGETS.has(parsed.target) || isMessagesGet
    const headers = redactHeaders(input.headers)
    const summary = summarizeHttpRequest(method, parsed.target, bodyObj)
    const rawPayload = input.body !== undefined && input.body !== ""
      ? input.body
      : { url: parsed.redactedUrl, method }

    const entry = this.pushEntry({
      layer: "gateway",
      direction: "out",
      kind: "http.request",
      method,
      target: parsed.target,
      summary,
      sessionID: input.sessionID,
      cascadeId,
      isNoise,
      rawPayload,
      headers,
    })

    return { entry, target: parsed.target, pathname: parsed.pathname, cascadeId }
  }

  recordHttpResponse(input: {
    requestSeq?: number
    url: string
    method?: string
    status?: number
    durationMs: number
    headers?: HeadersInit | Headers | Record<string, string | undefined>
    bodyText?: string
    error?: string
    cascadeId?: string
    sessionID?: string
  }): RpcTrafficEntry {
    const method = (input.method || "GET").toUpperCase()
    const parsed = parseGatewayTarget(input.url)
    const bodyObj = tryParseJsonObject(input.bodyText)
    const cascadeId =
      input.cascadeId ||
      parsed.cascadeId ||
      extractCascadeIdFromBody(bodyObj)

    if (cascadeId && input.requestSeq) {
      this.backfillCascadeId(input.requestSeq, cascadeId)
    }

    const isError = Boolean(input.error) || (typeof input.status === "number" && input.status >= 400)
    let isNoise = false
    if (!isError) {
      if (ALWAYS_NOISY_TARGETS.has(parsed.target)) {
        isNoise = true
      } else if (parsed.target === "/gateway/cascade/messages" && cascadeId) {
        const fp = computeMessagesFingerprint(bodyObj)
        if (fp) {
          const prev = this.lastFingerprintByCascade.get(cascadeId)
          if (prev === fp) {
            isNoise = true
          } else {
            this.lastFingerprintByCascade.set(cascadeId, fp)
          }
        }
      }
    }

    const summary = summarizeHttpResponse(
      parsed.target,
      input.status,
      Math.max(0, Math.round(input.durationMs)),
      bodyObj,
      input.error,
    )
    const rawPayload = input.error
      ? { error: redactText(input.error), url: parsed.redactedUrl }
      : input.bodyText !== undefined && input.bodyText !== ""
        ? input.bodyText
        : { status: input.status ?? 0, url: parsed.redactedUrl }

    return this.pushEntry({
      layer: "gateway",
      direction: "in",
      kind: "http.response",
      method,
      target: parsed.target,
      summary,
      sessionID: input.sessionID,
      cascadeId,
      status: input.status,
      durationMs: Math.max(0, Math.round(input.durationMs)),
      isError,
      isNoise,
      rawPayload,
      redactTicket: parsed.target === "/api/v1/auth/ws-ticket",
      headers: redactHeaders(input.headers),
    })
  }

  recordWsEvent(input: {
    url: string
    kind: "ws.open" | "ws.frame" | "ws.send" | "ws.close" | "ws.error"
    raw?: string | Buffer
    error?: string
    cascadeId?: string
    sessionID?: string
  }): RpcTrafficEntry {
    const parsed = parseGatewayTarget(input.url)
    const rawStr =
      typeof input.raw === "string"
        ? input.raw
        : Buffer.isBuffer(input.raw)
          ? input.raw.toString("utf8")
          : ""
    const bodyObj = input.kind === "ws.frame" || input.kind === "ws.send" ? tryParseJsonObject(rawStr) : null
    const cascadeId = input.cascadeId || parsed.cascadeId || extractCascadeIdFromBody(bodyObj)

    let direction: TrafficDirection = "event"
    let isNoise = false
    let isError = false
    let summary = ""
    let rawPayload: unknown = { url: parsed.redactedUrl }

    if (input.kind === "ws.open") {
      direction = "event"
      isNoise = true
      summary = `ws connected · ${(cascadeId || "").slice(0, 8)}`
      rawPayload = { event: "open", url: parsed.redactedUrl, ...(cascadeId ? { cascadeId } : {}) }
    } else if (input.kind === "ws.close") {
      direction = "event"
      isNoise = true
      summary = `ws closed · ${(cascadeId || "").slice(0, 8)}`
      rawPayload = { event: "close", url: parsed.redactedUrl, ...(cascadeId ? { cascadeId } : {}) }
    } else if (input.kind === "ws.error") {
      direction = "event"
      isNoise = false
      isError = true
      summary = `ws error · ${oneLine(input.error || "unknown error", 48)}`
      rawPayload = { event: "error", error: redactText(input.error || "unknown error"), url: parsed.redactedUrl }
    } else if (input.kind === "ws.send") {
      direction = "out"
      isNoise = false
      summary = `ws send · ${oneLine(rawStr, 48)}`
      rawPayload = rawStr
    } else {
      direction = "in"
      const frameType = typeof bodyObj?.type === "string" ? bodyObj.type : ""
      if (WS_NOISY_TYPES.has(frameType)) {
        isNoise = true
        summary = `ws ${frameType}`
      } else {
        if (cascadeId) {
          const fp = computeMessagesFingerprint(bodyObj)
          if (fp) {
            const prev = this.lastFingerprintByCascade.get(cascadeId)
            if (prev === fp) {
              isNoise = true
            } else {
              this.lastFingerprintByCascade.set(cascadeId, fp)
            }
          }
        }
        summary = summarizeMessagesPayload(bodyObj, "ws")
      }
      rawPayload = rawStr
    }

    return this.pushEntry({
      layer: "gateway",
      direction,
      kind: input.kind,
      method: "WS",
      target: parsed.target || "/gateway/cascade/stream",
      summary,
      sessionID: input.sessionID,
      cascadeId,
      isError,
      isNoise,
      rawPayload,
    })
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
    const label = isAux ? `aux:${input.kind}` : input.iosSync ? "ios-sync" : "prompt"
    const preview = input.extractedPrompt ? ` · "${oneLine(input.extractedPrompt, 48)}"` : ""
    return this.pushEntry({
      layer: "aisdk",
      direction: "in",
      kind: "aisdk.prompt",
      method: "doStream",
      target: `mgy/${input.modelId}`,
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
        ...(input.iosSync ? { iosSync: true } : {}),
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
      target: `mgy/${input.modelId}`,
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
      target: `mgy/${input.modelId}`,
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
      this.lastFingerprintByCascade.clear()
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
    if (cascadeId) {
      this.lastFingerprintByCascade.delete(cascadeId)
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
    this.lastFingerprintByCascade.clear()
  }
}
