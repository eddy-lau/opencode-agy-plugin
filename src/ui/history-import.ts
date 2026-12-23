import type {
  RpcHistoryMessage,
  RpcHistoryPrepareResponse,
  RpcTokenUsage,
} from "../rpc.ts"

const ID_CHARS = "0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz"
const ID_LENGTH = 26

function encodeIdentifier(descending: boolean, timestamp: number, seq: number): string {
  const current = BigInt(Math.max(1, Math.trunc(timestamp))) * 0x1000n + BigInt(Math.max(1, seq))
  const value = descending ? ~current : current
  const timeHex = Array.from({ length: 6 }, (_, index) =>
    Number((value >> BigInt(40 - 8 * index)) & 0xffn)
      .toString(16)
      .padStart(2, "0"),
  ).join("")

  const randomLen = ID_LENGTH - 12
  const bytes = new Uint8Array(randomLen)
  if (typeof globalThis.crypto?.getRandomValues === "function") {
    globalThis.crypto.getRandomValues(bytes)
  } else {
    for (let i = 0; i < randomLen; i++) {
      bytes[i] = Math.floor(Math.random() * 256)
    }
  }
  const suffix = Array.from(bytes, (b) => ID_CHARS[b % 62]).join("")
  return `${timeHex}${suffix}`
}

export function createOpenCodeSessionId(nowMs = Date.now()): string {
  return `ses_${encodeIdentifier(true, nowMs, 1)}`
}

export function createOpenCodeMessageId(tsMs: number, seq: number): string {
  return `msg_${encodeIdentifier(false, tsMs, seq)}`
}

function safeParseJsonObject(raw: string): Record<string, unknown> {
  try {
    const parsed = JSON.parse(raw)
    if (parsed && typeof parsed === "object" && !Array.isArray(parsed)) {
      return parsed as Record<string, unknown>
    }
  } catch {
    // ignore malformed JSON
  }
  return {}
}

export interface OpenCodeImportPayload {
  readonly info: {
    readonly id: string
    readonly projectID: string
    readonly agent: string
    readonly model: {
      readonly id: string
      readonly providerID: string
      readonly variant?: string
    }
    readonly cost: number
    readonly tokens: RpcTokenUsage
    readonly outcome: "succeeded"
    readonly time: {
      readonly created: number
      readonly updated: number
      readonly idle: number
    }
    readonly title: string
    readonly metadata: Record<string, string>
    readonly location: {
      readonly directory: string
    }
  }
  readonly messages: ReadonlyArray<Record<string, unknown>>
  readonly location: {
    readonly directory: string
  }
}

/**
 * Converts a server-prepared Antigravity conversation history (`sessionHistoryPrepare`)
 * into a schema-valid payload for OpenCode's `context.client.experimental.session.import`.
 *
 * Pure helper with zero `src/acp/` imports so `tui.js` stays completely self-contained.
 */
export function buildOpenCodeImportPayload(
  prepared: RpcHistoryPrepareResponse,
  opts: {
    projectID?: string
    nowMs?: number
    sessionID?: string
  } = {},
): OpenCodeImportPayload {
  const nowMs = typeof opts.nowMs === "number" && Number.isFinite(opts.nowMs) ? opts.nowMs : Date.now()
  const projectID = opts.projectID?.trim() || "global"
  const sessionID = opts.sessionID?.trim() || createOpenCodeSessionId(nowMs)
  const mode = (prepared.mode || "default").trim().toLowerCase()
  const agent = mode === "plan" ? "plan" : "build"
  const variant = mode === "accept-edits" || mode === "auto" ? mode : undefined
  const model = {
    providerID: "agy",
    id: prepared.modelId?.trim() || "default",
    ...(variant ? { variant } : {}),
  }
  const tokens: RpcTokenUsage = prepared.tokens ?? {
    input: 0,
    output: 0,
    reasoning: 0,
    cache: { read: 0, write: 0 },
  }

  const rawMsgs = Array.isArray(prepared.messages) ? prepared.messages : []
  const baseTs = Math.max(1000, nowMs - Math.max(1, rawMsgs.length + 2) * 1000)
  let seq = 0
  let planToolSeq = 0
  const nextTs = () => baseTs + ++seq * 1000

  const outMessages: Array<Record<string, unknown>> = []
  let pendingAssistantParts: Array<Record<string, unknown>> = []
  let pendingAssistantStartTs = 0

  const flushAssistant = () => {
    if (pendingAssistantParts.length === 0) return
    const createdTs = pendingAssistantStartTs || nextTs()
    const completedTs = nextTs()
    outMessages.push({
      id: createOpenCodeMessageId(createdTs, seq),
      type: "assistant",
      agent,
      model,
      content: pendingAssistantParts,
      finish: "stop",
      time: {
        created: createdTs,
        completed: completedTs,
      },
    })
    pendingAssistantParts = []
    pendingAssistantStartTs = 0
  }

  const ensureAssistantStart = () => {
    if (!pendingAssistantStartTs) {
      pendingAssistantStartTs = nextTs()
    }
  }

  for (const m of rawMsgs as ReadonlyArray<RpcHistoryMessage>) {
    if (m.type === "user") {
      flushAssistant()
      const text = (m.text || "").trim()
      if (!text) continue
      const ts = nextTs()
      outMessages.push({
        id: createOpenCodeMessageId(ts, seq),
        type: "user",
        text,
        time: { created: ts },
      })
      continue
    }

    if (m.type === "thinking") {
      const thinking = (m.thinking || m.text || "").trim()
      if (!thinking) continue
      ensureAssistantStart()
      const ts = nextTs()
      pendingAssistantParts.push({
        type: "reasoning",
        text: thinking,
        time: { created: ts, completed: ts },
      })
      continue
    }

    if (m.type === "tools") {
      const tools = Array.isArray(m.tools) ? m.tools : []
      if (tools.length === 0) continue
      ensureAssistantStart()
      for (const tool of tools) {
        const ts = nextTs()
        const resultText = (tool.resultText || tool.title || tool.toolName || "done").trim() || "done"
        pendingAssistantParts.push({
          type: "tool",
          id: tool.callId || `agy-hist-tool-${seq}`,
          name: tool.toolName || "agy_tool",
          executed: true,
          state: {
            status: "completed",
            input: safeParseJsonObject(tool.inputJson || "{}"),
            content: [{ type: "text", text: resultText }],
          },
          time: {
            created: ts,
            completed: ts,
          },
        })
      }
      continue
    }

    if (m.type === "step_plan") {
      const summary = (m.planSummary || "").trim()
      if (!summary) continue
      ensureAssistantStart()
      const ts = nextTs()
      pendingAssistantParts.push({
        type: "tool",
        id: `agy-hist-plan-${++planToolSeq}`,
        name: "todowrite",
        executed: true,
        state: {
          status: "completed",
          input: { summary },
          content: [{ type: "text", text: summary }],
        },
        time: {
          created: ts,
          completed: ts,
        },
      })
      continue
    }

    if (m.type === "error") {
      const text = (m.text || "").trim()
      if (!text) continue
      ensureAssistantStart()
      pendingAssistantParts.push({
        type: "text",
        text: `**Error:** ${text}`,
      })
      continue
    }

    // Default: agent reply (may also carry attached `thinking`)
    const thinking = (m.thinking || "").trim()
    const text = (m.text || "").trim()
    if (!thinking && !text) continue
    ensureAssistantStart()
    if (thinking) {
      const ts = nextTs()
      pendingAssistantParts.push({
        type: "reasoning",
        text: thinking,
        time: { created: ts, completed: ts },
      })
    }
    if (text) {
      pendingAssistantParts.push({
        type: "text",
        text,
      })
    }
  }

  flushAssistant()

  // Attach token usage onto the last assistant message so OpenCode's Context meter reflects live usage
  for (let i = outMessages.length - 1; i >= 0; i--) {
    const msg = outMessages[i]!
    if (msg.type === "assistant") {
      msg.tokens = tokens
      break
    }
  }

  const idleTs = nextTs()
  outMessages.push({
    id: createOpenCodeMessageId(idleTs, seq),
    type: "idle",
    outcome: "succeeded",
    time: { created: idleTs },
  })

  return {
    info: {
      id: sessionID,
      projectID,
      agent,
      model,
      cost: 0,
      tokens,
      outcome: "succeeded",
      time: {
        created: baseTs,
        updated: idleTs,
        idle: idleTs,
      },
      title: prepared.title || `agy ${prepared.cascadeId.slice(0, 8)}`,
      metadata: {
        agySessionId: prepared.cascadeId,
      },
      location: {
        directory: prepared.workspaceDir,
      },
    },
    messages: outMessages,
    location: {
      directory: prepared.workspaceDir,
    },
  }
}
