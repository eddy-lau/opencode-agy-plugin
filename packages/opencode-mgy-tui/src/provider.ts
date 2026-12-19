import type {
  JSONValue,
  LanguageModelV3,
  LanguageModelV3CallOptions,
  LanguageModelV3Content,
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
  isActionableInteraction,
  type CascadeMessage,
  type CascadeWatcher,
  type GatewayClient,
  type MessagesPayload,
  type PendingInteraction,
} from "@mgy-toolkit/gateway-client"
import type { HandleMgyInteractionResult, HandleMgyProceedResult } from "./interactions.ts"
import type { SessionMap } from "./session-map.ts"
import type { TrafficStore } from "./traffic.ts"

export const MGY_PROVIDER_ID = "mgy"
export const MGY_AISDK_PACKAGE_NAME = "opencode-mgy-tui"
export const MGY_AISDK_PACKAGE = `aisdk:${MGY_AISDK_PACKAGE_NAME}`
export const MGY_DEFAULT_MODEL_ID = "default"

export interface MgyToolDetailLike {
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
}

export interface MgyProviderInteractionArgs {
  sessionID: string
  cascadeId: string
  trajectoryId: string
  interaction: PendingInteraction
  signal: AbortSignal
}

export interface MgyProviderProceedArgs {
  sessionID: string
  cascadeId: string
  proceedArtifactUri: string
  model?: string
  signal: AbortSignal
}

export interface MgyProviderSdkOptions {
  client: GatewayClient
  sessionMap: SessionMap
  workspaceDir: string
  handleInteraction?: (args: MgyProviderInteractionArgs) => Promise<HandleMgyInteractionResult>
  handleProceed?: (args: MgyProviderProceedArgs) => Promise<HandleMgyProceedResult>
  onSessionBound?: (info: { sessionID: string; cascadeId: string; trajectoryId: string }) => void
  onTitleDiscovered?: (info: { sessionID: string; cascadeId: string; title: string }) => void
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

export interface MgyProviderSdk {
  languageModel(modelId: string): LanguageModelV3
  chat(modelId: string): LanguageModelV3
}

interface TrackedMgyTool {
  key: string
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
  return `mgy-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`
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

function stripSystemReminders(text: string): string {
  return text.replace(/<system-reminder>[\s\S]*?<\/system-reminder>/gi, "").trim()
}

/**
 * Extracts the latest user message text from an AI SDK v3 prompt array,
 * stripping injected OpenCode `<system-reminder>` tags while preserving file
 * attachment hints.
 */
export function extractUserPrompt(prompt: LanguageModelV3Prompt): string {
  for (let i = prompt.length - 1; i >= 0; i--) {
    const msg = prompt[i]
    if (!msg || msg.role !== "user") continue
    const textParts: string[] = []
    const rawParts: string[] = []
    const attachmentNotes: string[] = []

    for (const part of msg.content) {
      if (part.type === "text" && typeof part.text === "string") {
        const raw = part.text.trim()
        if (raw) rawParts.push(raw)
        const stripped = stripSystemReminders(part.text)
        if (stripped) textParts.push(stripped)
      } else if (part.type === "file") {
        const filename = part.filename?.trim()
        const urlHint = part.data instanceof URL ? part.data.toString() : ""
        const label = filename || urlHint || part.mediaType || "file"
        attachmentNotes.push(`[Attached file: ${label}]`)
      }
    }

    const primary = textParts.join("\n\n").trim() || rawParts.join("\n\n").trim()
    if (attachmentNotes.length > 0) {
      return primary ? `${primary}\n\n${attachmentNotes.join("\n")}` : attachmentNotes.join("\n")
    }
    return primary
  }
  return ""
}

function deriveFallbackTitle(promptText: string): string {
  const firstLine = promptText.split(/\r?\n/).find((l) => l.trim()) || "Multigravity session"
  return oneLine(firstLine, 60) || "Multigravity session"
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
    const inputTotal = num("inputTokens") ?? num("usedTokens")
    const cacheRead = num("cacheReadTokens")
    const outputTotal = num("outputTokens")
    const reasoning = num("thinkingTokens")
    if (inputTotal !== undefined || outputTotal !== undefined) {
      const noCache =
        inputTotal !== undefined && cacheRead !== undefined ? Math.max(0, inputTotal - cacheRead) : inputTotal
      const textOut =
        outputTotal !== undefined && reasoning !== undefined ? Math.max(0, outputTotal - reasoning) : outputTotal
      return {
        inputTokens: {
          total: inputTotal,
          noCache,
          cacheRead,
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

/**
 * Maps a Multigravity `toolDetails` entry onto OpenCode's native built-in TUI tool
 * names (`read`, `edit`, `shell`, `grep`, `webfetch`, `todowrite`, `subagent`) so
 * OpenCode renders native collapsible tool widgets with icons and file paths.
 */
export function mapMgyToolDetail(raw: unknown): {
  toolName: string
  title: string
  input: Record<string, unknown>
  status: string
  isTerminal: boolean
  isError: boolean
  resultText: string
} {
  const td = (raw && typeof raw === "object" ? raw : {}) as MgyToolDetailLike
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

  let toolName = rawName || kind || "mgy_tool"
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
    toolName = oneLine(rawName || kind || "mgy_tool", 32)
    title = oneLine(summary || toolName, 90)
    input = {
      ...(summary ? { summary: oneLine(summary, 140) } : {}),
      ...(filePath ? { path: filePath } : {}),
    }
  }

  const isTerminal = TERMINAL_TOOL_STATUSES.has(status) || !status
  const isError = ERROR_TOOL_STATUSES.has(status)
  const resultText = `${title}${durationNote}${isError ? ` [${status}]` : ""}`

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

export function createMgyProviderSdk(options: MgyProviderSdkOptions): MgyProviderSdk {
  const makeModel = (modelId: string): LanguageModelV3 => new MgyLanguageModel(modelId, options)
  return {
    languageModel: makeModel,
    chat: makeModel,
  }
}

/**
 * In-process AI SDK v3 LanguageModel delegating OpenCode's native built-in
 * session loop directly to Multigravity (`mgy`) / Antigravity CLI cascades.
 */
export class MgyLanguageModel implements LanguageModelV3 {
  readonly specificationVersion = "v3" as const
  readonly provider = MGY_PROVIDER_ID
  readonly modelId: string
  readonly supportedUrls: Record<string, RegExp[]> = {}

  private readonly opts: MgyProviderSdkOptions

  constructor(modelId: string, opts: MgyProviderSdkOptions) {
    this.modelId = modelId
    this.opts = opts
  }

  private resolveExplicitModel(): string | undefined {
    const id = this.modelId.trim()
    if (!id || id === MGY_DEFAULT_MODEL_ID) return undefined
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
      const title =
        bound?.title && bound.title !== "(untitled)" ? bound.title : deriveFallbackTitle(promptText)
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
    const sessionID = getHeader(options.headers, "x-mgy-session")
    const kind = getHeader(options.headers, "x-mgy-kind") || "primary"
    const headerWorkspace = getHeader(options.headers, "x-mgy-workspace")
    const workspaceDir = canonicalizePath(headerWorkspace || this.opts.workspaceDir)
    const iosSync = getHeader(options.headers, "x-mgy-ios-sync") === "1"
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

    const promptText = extractUserPrompt(options.prompt)
    const opts = this.opts
    const initialBinding = sessionID ? opts.sessionMap.getBySession(sessionID) : undefined
    const promptTrafficEntry = opts.traffic?.recordAiSdkPrompt({
      modelId,
      kind,
      sessionID: sessionID || undefined,
      cascadeId: initialBinding?.cascadeId,
      workspaceDir,
      iosSync,
      extractedPrompt: promptText,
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
    let watcher: CascadeWatcher | null = null
    let activeCascadeId = ""
    let settleTimer: ReturnType<typeof setTimeout> | null = null
    let startTimer: ReturnType<typeof setTimeout> | null = null
    let activeInteraction: { key: string; abort: AbortController } | null = null
    let activeProceed: { uri: string; abort: AbortController } | null = null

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
        try {
          activeInteraction.abort.abort()
        } catch {}
        activeInteraction = null
      }
      if (activeProceed) {
        try {
          activeProceed.abort.abort()
        } catch {}
        activeProceed = null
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
          const callId = `mgy-note-${++partSeq}`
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

        const trackedTools = new Map<string, TrackedMgyTool>()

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
          stopEverything()
          if (onAbort) {
            options.abortSignal?.removeEventListener("abort", onAbort)
            onAbort = null
          }
          closeRemainingTools()
          closeContentBlocks()

          if (sessionID && activeCascadeId && snap) {
            const patch: {
              trajectoryId?: string
              title?: string
              lastStepCount?: number
              lastMessageCount?: number
            } = {
              lastStepCount: snap.totalSteps,
              lastMessageCount: snap.totalMessages,
            }
            if (snap.trajectoryId) patch.trajectoryId = snap.trajectoryId
            if (snap.title && snap.title !== "(untitled)") patch.title = snap.title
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

        const runTurn = async () => {
          if (options.abortSignal?.aborted) {
            finalize("aborted", null)
            return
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
                  const stepIdx = (td as MgyToolDetailLike)?.stepIndex ?? idx
                  baselineToolKeys.add(`${m.id}:${stepIdx}:${idx}`)
                })
              }
              if (m.type === "step_plan" && m.stepPlan?.items) {
                baselinePlanSigs.add(`${m.id}:${safeJsonStringify(m.stepPlan.items)}`)
              }
            }
          }

          try {
            const existingBinding = sessionID ? opts.sessionMap.getBySession(sessionID) : undefined
            let boundCascadeId = existingBinding?.cascadeId || ""

            if (boundCascadeId) {
              try {
                const preSnap = await opts.client.getMessages(boundCascadeId, {
                  limit: 50,
                  fallbackTrajectoryId: existingBinding?.trajectoryId || "",
                })
                if (!iosSync) {
                  captureBaseline(preSnap)
                } else {
                  // For iOS sync, skip messages already accounted for in previous turn count.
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
                } else {
                  throw err
                }
              }
            }

            if (boundCascadeId) {
              activeCascadeId = boundCascadeId
              if (!iosSync) {
                if (!promptText) {
                  finalize("empty_prompt", null)
                  return
                }
                await opts.client.sendMessage({
                  cascadeId: boundCascadeId,
                  text: promptText,
                  ...(explicitModel ? { model: explicitModel } : {}),
                  queueIfBusy: "auto",
                })
              }
            } else {
              if (iosSync || !promptText) {
                finalize("empty_prompt", null)
                return
              }
              const created = await opts.client.createSession({
                workspaceDir,
                prompt: promptText,
                ...(explicitModel ? { model: explicitModel } : {}),
              })
              activeCascadeId = created.cascadeId
              if (promptTrafficEntry) {
                opts.traffic?.backfillCascadeId(promptTrafficEntry.seq, activeCascadeId)
              }
              if (sessionID) {
                opts.sessionMap.bind(sessionID, {
                  cascadeId: activeCascadeId,
                  trajectoryId: "",
                  workspaceDir,
                  lastStepCount: 0,
                  lastMessageCount: 0,
                })
                opts.onSessionBound?.({
                  sessionID,
                  cascadeId: activeCascadeId,
                  trajectoryId: "",
                })
              }
            }
          } catch (err) {
            const msg = err instanceof Error ? err.message : String(err)
            emitText(`[mgy error] ${msg}`)
            finalize("error", null)
            return
          }

          if (options.abortSignal?.aborted || closed) {
            if (activeCascadeId) void opts.client.stopCascade(activeCascadeId).catch(() => {})
            finalize("aborted", null)
            return
          }

          onAbort = () => {
            if (finished || closed) return
            if (activeCascadeId) {
              const stopCall = () => void opts.client.stopCascade(activeCascadeId).catch(() => {})
              if (opts.traffic && sessionID) opts.traffic.runWithSession(sessionID, stopCall)
              else stopCall()
            }
            finalize("aborted", lastSnapshot)
          }
          options.abortSignal?.addEventListener("abort", onAbort, { once: true })

          const emittedTextLen = new Map<string, number>()
          const emittedThinkingLen = new Map<string, number>()
          const emittedPlanSigs = new Set<string>()
          const emittedErrorIds = new Set<string>()
          const emittedToolMsgFallback = new Set<string>()
          const handledInteractionKeys = new Set<string>()
          const promptedProceedUris = new Set<string>()
          let lastNotifiedTitle = ""
          let lastSnapshot: MessagesPayload | null = null
          let sawActivity = iosSync
          let emittedAssistantOutput = false
          let lastAgentMsgId = ""

          const armStartTimer = () => {
            if (startTimer) clearTimeout(startTimer)
            startTimer = setTimeout(() => {
              startTimer = null
              if (finished || closed) return
              if (!sawActivity && !lastSnapshot?.isBusy && !lastSnapshot?.pendingInteraction && !activeInteraction) {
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
              if (!snap || snap.isBusy || snap.pendingInteraction || activeInteraction || activeProceed) {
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
                    if (activeProceed?.uri === uri) activeProceed = null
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
                  .catch(() => {
                    if (activeProceed?.uri === uri) activeProceed = null
                    finalize("plan_waiting", lastSnapshot)
                  })
                return
              }

              if (snap.hasError && snap.errorMessage && !emittedAssistantOutput) {
                emitText(`[mgy error] ${snap.errorMessage}`)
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
                emitReasoning(delta)
              }
            }
            if (m.type === "thinking") return

            // Tool calls (`toolDetails` array or fallback `toolNames`)
            if (m.type === "tools") {
              if (Array.isArray(m.toolDetails) && m.toolDetails.length > 0) {
                m.toolDetails.forEach((rawDetail, idx) => {
                  const stepIdx = (rawDetail as MgyToolDetailLike)?.stepIndex ?? idx
                  const key = `${m.id}:${stepIdx}:${idx}`
                  if (baselineToolKeys.has(key)) return

                  const mapped = mapMgyToolDetail(rawDetail)
                  let tracked = trackedTools.get(key)
                  if (!tracked) {
                    tracked = {
                      key,
                      callId: `mgy-tool-${++partSeq}`,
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
                return
              }

              if (!baselineMsgIds.has(m.id) && !emittedToolMsgFallback.has(m.id)) {
                emittedToolMsgFallback.add(m.id)
                const names = Array.isArray(m.toolNames) ? m.toolNames.join(", ") : ""
                const summary = m.focusText || m.text || names || `${m.toolCount ?? 1} tool(s)`
                sawActivity = true
                emittedAssistantOutput = true
                emitInlineNoticeTool("mgy_tools", oneLine(summary, 80), { tools: m.toolNames ?? [] }, summary)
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
                  callId: `mgy-sub-${++partSeq}`,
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

            if (snap.isBusy || snap.totalSteps > baselineTotalSteps || snap.totalMessages > baselineTotalMessages) {
              sawActivity = true
            }

            if (
              sessionID &&
              snap.title &&
              snap.title !== "(untitled)" &&
              snap.title !== lastNotifiedTitle
            ) {
              lastNotifiedTitle = snap.title
              opts.sessionMap.update(sessionID, { title: snap.title, trajectoryId: lastTrajectoryId })
              opts.onTitleDiscovered?.({ sessionID, cascadeId: activeCascadeId, title: snap.title })
            }

            for (const msg of snap.messages || []) {
              processMessage(msg)
            }
            flushStreamTraffic()

            // If a proceed prompt is open and iOS proceeded remotely, abort the local modal.
            if (activeProceed && (!snap.canProceed || snap.isBusy)) {
              try {
                activeProceed.abort.abort()
              } catch {}
              activeProceed = null
            }

            // Pending interaction lifecycle (auto-approve or native OpenCode question UI).
            const pi = snap.pendingInteraction
            if (pi && isActionableInteraction(pi)) {
              sawActivity = true
              if (settleTimer) {
                clearTimeout(settleTimer)
                settleTimer = null
              }
              if (activeInteraction && activeInteraction.key !== pi.key) {
                try {
                  activeInteraction.abort.abort()
                } catch {}
                activeInteraction = null
              }
              if (!handledInteractionKeys.has(pi.key) && !activeInteraction && opts.handleInteraction && sessionID) {
                const abort = new AbortController()
                activeInteraction = { key: pi.key, abort }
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
                    if (activeInteraction?.key === pi.key) activeInteraction = null
                    if (finished || closed) return
                    if (res.handled) {
                      handledInteractionKeys.add(pi.key)
                      if (res.autoApproved || res.enabledAutoApprove) {
                        emitInlineNoticeTool(
                          "mgy_permission",
                          oneLine(res.summary, 80),
                          { type: pi.type, autoApproved: res.autoApproved },
                          res.summary,
                        )
                        flushStreamTraffic()
                      }
                      void watcher?.refresh({ forceFull: true }).catch(() => {})
                    }
                  })
                  .catch((err) => {
                    if (activeInteraction?.key === pi.key) activeInteraction = null
                    opts.log?.(
                      `interaction handler failed for ${activeCascadeId}: ${err instanceof Error ? err.message : String(err)}`,
                    )
                  })
              }
              return
            }

            // No pending interaction: if an older modal was open, iOS resolved it remotely — cancel modal!
            if (activeInteraction) {
              try {
                activeInteraction.abort.abort()
              } catch {}
              activeInteraction = null
            }

            if (snap.isBusy) {
              if (settleTimer) {
                clearTimeout(settleTimer)
                settleTimer = null
              }
              return
            }

            if (sawActivity) {
              scheduleSettle()
            }
          }

          watcher = createWatcher(opts.client, activeCascadeId, {
            limit: 50,
            activePollMs,
            idlePollMs,
            preferWs,
            fallbackTrajectoryId: lastTrajectoryId,
            onUpdate: handleSnapshot,
            onDeleted: () => {
              if (!finished && !closed) {
                emitText("\n\n[mgy] Cascade was deleted.")
                finalize("deleted", lastSnapshot)
              }
            },
            onError: (err) => {
              opts.log?.(`watcher error for ${activeCascadeId}: ${err.message}`)
            },
          })

          armStartTimer()
          watcher.start()
          // Trigger an immediate refresh so fast replies don't wait for the first poll interval.
          void watcher.refresh({ forceFull: true }).catch(() => {})
        }

        void (opts.traffic && sessionID ? opts.traffic.runWithSession(sessionID, runTurn) : runTurn())
      },
      cancel() {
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
