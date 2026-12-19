import type { Rpc } from "@opencode/plugin/rpc"

// ---------- Typed DTO interfaces (shared by server & TUI) ----------

export type ResolvedCascadeStatus = "RUNNING" | "ACTION" | "ERROR" | "IDLE"

export interface RpcStatusSummary {
  runningCount: number
  actionCount: number
  unreadCount: number
  errorCount: number
  queuedCount: number
  totalActive: number
}

export interface RpcGatewayStatus {
  connected: boolean
  status: string
  gatewayVersion?: string
  gatewayName?: string
  upstreamHealthy: boolean
  summary: RpcStatusSummary
  unifiedCursorCascadeId?: string
  error?: string
}

export interface RpcSessionSummary {
  id: string
  cascadeId: string
  trajectoryId: string
  title: string
  resolvedStatus: ResolvedCascadeStatus
  needsInput: boolean
  actionKind?: string
  isWorking: boolean
  hasRunningTasks: boolean
  hasError: boolean
  errorMessage?: string
  isUnread: boolean
  triageBucket?: string
  workspaceName?: string
  repoName?: string
  currentBranch?: string
  environmentKind?: string
  stepCount: number
  lastModifiedTime: string
  paths: string[]
  cwdMatchRank?: number
}

export interface RpcInteractionOption {
  id: string
  text?: string
  isDeny?: boolean
  scope?: number
}

export interface RpcInteractionQuestion {
  question?: string
  options: RpcInteractionOption[]
  hasWriteIn?: boolean
  isMultiSelect?: boolean
  defaultOptionId?: string
}

export interface RpcPendingInteraction {
  key: string
  type: string
  stepIndex: number
  substepIndex: number
  trajectoryId: string
  title: string
  description: string
  target: string
  toolArguments: string
  suggestedDirectoryScope: string
  options: RpcInteractionOption[]
  hasWriteIn: boolean
  writeInLabel: string
  defaultOptionId: string
  questions: RpcInteractionQuestion[]
  isMultiSelect: boolean
  riskLevel?: string
  riskReason?: string
}

export interface RpcMessage {
  id: string
  type: string
  role: string
  stepIndex?: number
  text: string
  model?: string
  modelName?: string
  timestamp?: string
  durationMs?: number
  imageUrls?: string[]
  slashCommands?: string[]
  toolCount?: number
  toolNames?: string[]
  focusText?: string
  thinkingSummary?: string
  thinkingDuration?: number
  planDoneCount?: number
  planTotalCount?: number
  subagentLabel?: string
  workflowLabel?: string
}

export interface RpcQueuedMessage {
  id?: string
  text: string
}

export interface RpcContextMeter {
  usedTokens?: number
  maxTokens?: number
  percentage?: number
  isOverflow?: boolean
  cacheHitRate?: number
}

export interface RpcActivePlan {
  doneCount: number
  totalCount: number
  items: Array<{ text: string; status: string }>
}

export interface RpcSessionSnapshot {
  cascadeId: string
  trajectoryId: string
  title: string
  resolvedStatus: ResolvedCascadeStatus
  isBusy: boolean
  hasError: boolean
  errorMessage?: string
  totalSteps: number
  totalTools: number
  totalMessages: number
  hasMore: boolean
  historyEpoch?: string
  messages: RpcMessage[]
  queuedMessages: RpcQueuedMessage[]
  queueMode?: string
  deliveryStrategy?: string
  activeModel?: string
  activeModelName?: string
  contextMeter?: RpcContextMeter
  activePlan?: RpcActivePlan
  hasRunningSubagents: boolean
  runningTaskCount: number
  pendingInteraction?: RpcPendingInteraction
  canProceed: boolean
  proceedArtifactUri?: string
}

export interface RpcModelInfo {
  id: string
  name: string
  provider?: string
  supportsImages: boolean
  thinking: boolean
  tag?: string
  maxTokens?: number
}

export interface RpcModelsResponse {
  models: RpcModelInfo[]
  defaults: Record<string, string>
  desktopActiveModel?: string
  desktopActiveModelName?: string
}

export interface RpcSlashCommand {
  name: string
  title: string
  description: string
  kind: string
}

export interface RpcAttachNativeResponse {
  sessionID: string
  cascadeId?: string
  created: boolean
  title?: string
  resolvedStatus?: ResolvedCascadeStatus
  stepCount?: number
}

export interface RpcAutoApproveState {
  sessionID?: string
  sessionEnabled?: boolean
  globalEnabled: boolean
  effective: boolean
  wildcardAllow?: boolean
  cascadeId?: string
}

export interface RpcWatchResponse {
  cascadeId: string
  watching: boolean
  leaseMs: number
  snapshot?: RpcSessionSnapshot
}

export interface RpcQuestionResponseInput {
  selectedOptionIds: string[]
  writeInResponse: string
  skipped: boolean
}

export type TrafficLayer = "gateway" | "aisdk"
export type TrafficDirection = "out" | "in" | "event"
export type TrafficKind =
  | "http.request"
  | "http.response"
  | "ws.open"
  | "ws.frame"
  | "ws.send"
  | "ws.close"
  | "ws.error"
  | "aisdk.prompt"
  | "aisdk.stream"
  | "aisdk.finish"

export interface RpcTrafficEntry {
  seq: number
  timestamp: string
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
  bytes: number
  truncated?: boolean
  headers?: Record<string, string>
  payload: string
}

export interface RpcTrafficListResponse {
  entries: RpcTrafficEntry[]
  boundCascadeId?: string
  totalBuffered: number
}

export interface RpcErrorShape {
  type?: string
  message?: string
  data?: {
    code?: string
    status?: number
    cascadeId?: string
  }
}

export function formatRpcError(err: unknown): string {
  if (!err) return "Unknown error"
  if (typeof err === "string") return err
  if (typeof err === "object") {
    const e = err as RpcErrorShape & { message?: string }
    if (e.message) return e.message
    if (e.type) return e.type
  }
  return String(err)
}

// ---------- JSON Schemas ----------

const ErrorDataSchema = {
  type: "object",
  properties: {
    code: { type: "string" },
    status: { type: "number" },
    cascadeId: { type: "string" },
  },
  additionalProperties: false,
} as const

const CommonErrors = {
  gateway_offline: ErrorDataSchema,
  auth_required: ErrorDataSchema,
  not_found: ErrorDataSchema,
  workspace_not_allowed: ErrorDataSchema,
  invalid_input: ErrorDataSchema,
  gateway_error: ErrorDataSchema,
} as const

const SummaryCountsSchema = {
  type: "object",
  properties: {
    runningCount: { type: "number" },
    actionCount: { type: "number" },
    unreadCount: { type: "number" },
    errorCount: { type: "number" },
    queuedCount: { type: "number" },
    totalActive: { type: "number" },
  },
  required: ["runningCount", "actionCount", "unreadCount", "errorCount", "queuedCount", "totalActive"],
  additionalProperties: false,
} as const

const InteractionOptionSchema = {
  type: "object",
  properties: {
    id: { type: "string" },
    text: { type: "string" },
    isDeny: { type: "boolean" },
    scope: { type: "number" },
  },
  required: ["id"],
  additionalProperties: false,
} as const

const InteractionQuestionSchema = {
  type: "object",
  properties: {
    question: { type: "string" },
    options: { type: "array", items: InteractionOptionSchema },
    hasWriteIn: { type: "boolean" },
    isMultiSelect: { type: "boolean" },
    defaultOptionId: { type: "string" },
  },
  required: ["options"],
  additionalProperties: false,
} as const

const PendingInteractionSchema = {
  type: "object",
  properties: {
    key: { type: "string" },
    type: { type: "string" },
    stepIndex: { type: "number" },
    substepIndex: { type: "number" },
    trajectoryId: { type: "string" },
    title: { type: "string" },
    description: { type: "string" },
    target: { type: "string" },
    toolArguments: { type: "string" },
    suggestedDirectoryScope: { type: "string" },
    options: { type: "array", items: InteractionOptionSchema },
    hasWriteIn: { type: "boolean" },
    writeInLabel: { type: "string" },
    defaultOptionId: { type: "string" },
    questions: { type: "array", items: InteractionQuestionSchema },
    isMultiSelect: { type: "boolean" },
    riskLevel: { type: "string" },
    riskReason: { type: "string" },
  },
  required: [
    "key",
    "type",
    "stepIndex",
    "substepIndex",
    "trajectoryId",
    "title",
    "description",
    "target",
    "toolArguments",
    "suggestedDirectoryScope",
    "options",
    "hasWriteIn",
    "writeInLabel",
    "defaultOptionId",
    "questions",
    "isMultiSelect",
  ],
  additionalProperties: false,
} as const

const MessageSchema = {
  type: "object",
  properties: {
    id: { type: "string" },
    type: { type: "string" },
    role: { type: "string" },
    stepIndex: { type: "number" },
    text: { type: "string" },
    model: { type: "string" },
    modelName: { type: "string" },
    timestamp: { type: "string" },
    durationMs: { type: "number" },
    imageUrls: { type: "array", items: { type: "string" } },
    slashCommands: { type: "array", items: { type: "string" } },
    toolCount: { type: "number" },
    toolNames: { type: "array", items: { type: "string" } },
    focusText: { type: "string" },
    thinkingSummary: { type: "string" },
    thinkingDuration: { type: "number" },
    planDoneCount: { type: "number" },
    planTotalCount: { type: "number" },
    subagentLabel: { type: "string" },
    workflowLabel: { type: "string" },
  },
  required: ["id", "type", "role", "text"],
  additionalProperties: false,
} as const

const SessionSnapshotSchema = {
  type: "object",
  properties: {
    cascadeId: { type: "string" },
    trajectoryId: { type: "string" },
    title: { type: "string" },
    resolvedStatus: { type: "string", enum: ["RUNNING", "ACTION", "ERROR", "IDLE"] },
    isBusy: { type: "boolean" },
    hasError: { type: "boolean" },
    errorMessage: { type: "string" },
    totalSteps: { type: "number" },
    totalTools: { type: "number" },
    totalMessages: { type: "number" },
    hasMore: { type: "boolean" },
    historyEpoch: { type: "string" },
    messages: { type: "array", items: MessageSchema },
    queuedMessages: {
      type: "array",
      items: {
        type: "object",
        properties: {
          id: { type: "string" },
          text: { type: "string" },
        },
        required: ["text"],
        additionalProperties: false,
      },
    },
    queueMode: { type: "string" },
    deliveryStrategy: { type: "string" },
    activeModel: { type: "string" },
    activeModelName: { type: "string" },
    contextMeter: {
      type: "object",
      properties: {
        usedTokens: { type: "number" },
        maxTokens: { type: "number" },
        percentage: { type: "number" },
        isOverflow: { type: "boolean" },
        cacheHitRate: { type: "number" },
      },
      additionalProperties: false,
    },
    activePlan: {
      type: "object",
      properties: {
        doneCount: { type: "number" },
        totalCount: { type: "number" },
        items: {
          type: "array",
          items: {
            type: "object",
            properties: {
              text: { type: "string" },
              status: { type: "string" },
            },
            required: ["text", "status"],
            additionalProperties: false,
          },
        },
      },
      required: ["doneCount", "totalCount", "items"],
      additionalProperties: false,
    },
    hasRunningSubagents: { type: "boolean" },
    runningTaskCount: { type: "number" },
    pendingInteraction: PendingInteractionSchema,
    canProceed: { type: "boolean" },
    proceedArtifactUri: { type: "string" },
  },
  required: [
    "cascadeId",
    "trajectoryId",
    "title",
    "resolvedStatus",
    "isBusy",
    "hasError",
    "totalSteps",
    "totalTools",
    "totalMessages",
    "hasMore",
    "messages",
    "queuedMessages",
    "hasRunningSubagents",
    "runningTaskCount",
    "canProceed",
  ],
  additionalProperties: false,
} as const

const SessionSummarySchema = {
  type: "object",
  properties: {
    id: { type: "string" },
    cascadeId: { type: "string" },
    trajectoryId: { type: "string" },
    title: { type: "string" },
    resolvedStatus: { type: "string", enum: ["RUNNING", "ACTION", "ERROR", "IDLE"] },
    needsInput: { type: "boolean" },
    actionKind: { type: "string" },
    isWorking: { type: "boolean" },
    hasRunningTasks: { type: "boolean" },
    hasError: { type: "boolean" },
    errorMessage: { type: "string" },
    isUnread: { type: "boolean" },
    triageBucket: { type: "string" },
    workspaceName: { type: "string" },
    repoName: { type: "string" },
    currentBranch: { type: "string" },
    environmentKind: { type: "string" },
    stepCount: { type: "number" },
    lastModifiedTime: { type: "string" },
    paths: { type: "array", items: { type: "string" } },
    cwdMatchRank: { type: "number" },
  },
  required: [
    "id",
    "cascadeId",
    "trajectoryId",
    "title",
    "resolvedStatus",
    "needsInput",
    "isWorking",
    "hasRunningTasks",
    "hasError",
    "isUnread",
    "stepCount",
    "lastModifiedTime",
    "paths",
  ],
  additionalProperties: false,
} as const

const TrafficEntrySchema = {
  type: "object",
  properties: {
    seq: { type: "number" },
    timestamp: { type: "string" },
    layer: { type: "string", enum: ["gateway", "aisdk"] },
    direction: { type: "string", enum: ["out", "in", "event"] },
    kind: {
      type: "string",
      enum: [
        "http.request",
        "http.response",
        "ws.open",
        "ws.frame",
        "ws.send",
        "ws.close",
        "ws.error",
        "aisdk.prompt",
        "aisdk.stream",
        "aisdk.finish",
      ],
    },
    method: { type: "string" },
    target: { type: "string" },
    summary: { type: "string" },
    sessionID: { type: "string" },
    cascadeId: { type: "string" },
    status: { type: "number" },
    durationMs: { type: "number" },
    isError: { type: "boolean" },
    isNoise: { type: "boolean" },
    bytes: { type: "number" },
    truncated: { type: "boolean" },
    headers: { type: "object", additionalProperties: { type: "string" } },
    payload: { type: "string" },
  },
  required: ["seq", "timestamp", "layer", "direction", "kind", "target", "summary", "isNoise", "bytes", "payload"],
  additionalProperties: false,
} as const

/**
 * Server <-> TUI RPC contract for the Multigravity (`mgy`) plugin.
 */
export const MgyRpc = {
  id: "mgy",
  methods: {
    status: {
      input: {
        type: "object",
        properties: {},
        additionalProperties: false,
      },
      output: {
        type: "object",
        properties: {
          connected: { type: "boolean" },
          status: { type: "string" },
          gatewayVersion: { type: "string" },
          gatewayName: { type: "string" },
          upstreamHealthy: { type: "boolean" },
          summary: SummaryCountsSchema,
          unifiedCursorCascadeId: { type: "string" },
          error: { type: "string" },
        },
        required: ["connected", "status", "upstreamHealthy", "summary"],
        additionalProperties: false,
      },
      errors: CommonErrors,
    },
    sessionsList: {
      input: {
        type: "object",
        properties: {
          workspaceDir: { type: "string" },
          includeArchived: { type: "boolean" },
          query: { type: "string" },
          scope: { type: "string", enum: ["cwd", "all"] },
        },
        additionalProperties: false,
      },
      output: {
        type: "object",
        properties: {
          workspaceDir: { type: "string" },
          sessions: { type: "array", items: SessionSummarySchema },
        },
        required: ["workspaceDir", "sessions"],
        additionalProperties: false,
      },
      errors: CommonErrors,
    },
    sessionMessages: {
      input: {
        type: "object",
        properties: {
          cascadeId: { type: "string" },
          limit: { type: "number" },
          offset: { type: "number" },
          afterOffset: { type: "number" },
        },
        required: ["cascadeId"],
        additionalProperties: false,
      },
      output: SessionSnapshotSchema,
      errors: CommonErrors,
    },
    sessionCreate: {
      input: {
        type: "object",
        properties: {
          workspaceDir: { type: "string" },
          prompt: { type: "string" },
          model: { type: "string" },
        },
        additionalProperties: false,
      },
      output: {
        type: "object",
        properties: {
          cascadeId: { type: "string" },
          workspaceUri: { type: "string" },
          model: { type: "string" },
          isSlash: { type: "boolean" },
        },
        required: ["cascadeId", "workspaceUri", "isSlash"],
        additionalProperties: false,
      },
      errors: CommonErrors,
    },
    sendMessage: {
      input: {
        type: "object",
        properties: {
          cascadeId: { type: "string" },
          text: { type: "string" },
          model: { type: "string" },
          deliveryStrategy: { type: "number" },
          queueIfBusy: { type: "string", enum: ["auto", "queue", "immediate"] },
        },
        required: ["cascadeId", "text"],
        additionalProperties: false,
      },
      output: {
        type: "object",
        properties: {
          cascadeId: { type: "string" },
          queued: { type: "boolean" },
          deliveryStrategy: { type: "number" },
          model: { type: "string" },
          display: { type: "string" },
        },
        required: ["cascadeId", "queued", "display"],
        additionalProperties: false,
      },
      errors: CommonErrors,
    },
    submitInteraction: {
      input: {
        type: "object",
        properties: {
          cascadeId: { type: "string" },
          trajectoryId: { type: "string" },
          stepIndex: { type: "number" },
          substepIndex: { type: "number" },
          type: { type: "string" },
          optionId: { type: "string" },
          allow: { type: "boolean" },
          scope: { type: "number" },
          target: { type: "string" },
          writeInResponse: { type: "string" },
          skipped: { type: "boolean" },
          questionResponses: {
            type: "array",
            items: {
              type: "object",
              properties: {
                selectedOptionIds: { type: "array", items: { type: "string" } },
                writeInResponse: { type: "string" },
                skipped: { type: "boolean" },
              },
              required: ["selectedOptionIds", "writeInResponse", "skipped"],
              additionalProperties: false,
            },
          },
        },
        required: ["cascadeId", "stepIndex", "type"],
        additionalProperties: false,
      },
      output: {
        type: "object",
        properties: {
          ok: { type: "boolean" },
        },
        required: ["ok"],
        additionalProperties: false,
      },
      errors: CommonErrors,
    },
    proceed: {
      input: {
        type: "object",
        properties: {
          cascadeId: { type: "string" },
          proceedArtifactUri: { type: "string" },
          model: { type: "string" },
        },
        required: ["cascadeId"],
        additionalProperties: false,
      },
      output: {
        type: "object",
        properties: {
          cascadeId: { type: "string" },
          proceedArtifactUri: { type: "string" },
        },
        required: ["cascadeId", "proceedArtifactUri"],
        additionalProperties: false,
      },
      errors: CommonErrors,
    },
    stop: {
      input: {
        type: "object",
        properties: {
          cascadeId: { type: "string" },
        },
        required: ["cascadeId"],
        additionalProperties: false,
      },
      output: {
        type: "object",
        properties: {
          cascadeId: { type: "string" },
          stoppedConversationIds: { type: "array", items: { type: "string" } },
          isBusy: { type: "boolean" },
          resolvedStatus: { type: "string", enum: ["RUNNING", "ACTION", "ERROR", "IDLE"] },
        },
        required: ["cascadeId", "stoppedConversationIds", "isBusy", "resolvedStatus"],
        additionalProperties: false,
      },
      errors: CommonErrors,
    },
    sessionDelete: {
      input: {
        type: "object",
        properties: {
          cascadeId: { type: "string" },
        },
        required: ["cascadeId"],
        additionalProperties: false,
      },
      output: {
        type: "object",
        properties: {
          cascadeId: { type: "string" },
          deleted: { type: "boolean" },
        },
        required: ["cascadeId", "deleted"],
        additionalProperties: false,
      },
      errors: CommonErrors,
    },
    watch: {
      input: {
        type: "object",
        properties: {
          clientId: { type: "string" },
          cascadeId: { type: "string" },
          limit: { type: "number" },
        },
        required: ["clientId", "cascadeId"],
        additionalProperties: false,
      },
      output: {
        type: "object",
        properties: {
          cascadeId: { type: "string" },
          watching: { type: "boolean" },
          leaseMs: { type: "number" },
          snapshot: SessionSnapshotSchema,
        },
        required: ["cascadeId", "watching", "leaseMs"],
        additionalProperties: false,
      },
      errors: CommonErrors,
    },
    heartbeat: {
      input: {
        type: "object",
        properties: {
          clientId: { type: "string" },
          cascadeId: { type: "string" },
        },
        required: ["clientId", "cascadeId"],
        additionalProperties: false,
      },
      output: {
        type: "object",
        properties: {
          ok: { type: "boolean" },
          leaseMs: { type: "number" },
        },
        required: ["ok", "leaseMs"],
        additionalProperties: false,
      },
      errors: CommonErrors,
    },
    unwatch: {
      input: {
        type: "object",
        properties: {
          clientId: { type: "string" },
          cascadeId: { type: "string" },
        },
        required: ["clientId"],
        additionalProperties: false,
      },
      output: {
        type: "object",
        properties: {
          ok: { type: "boolean" },
        },
        required: ["ok"],
        additionalProperties: false,
      },
      errors: CommonErrors,
    },
    modelsList: {
      input: {
        type: "object",
        properties: {
          force: { type: "boolean" },
        },
        additionalProperties: false,
      },
      output: {
        type: "object",
        properties: {
          models: {
            type: "array",
            items: {
              type: "object",
              properties: {
                id: { type: "string" },
                name: { type: "string" },
                provider: { type: "string" },
                supportsImages: { type: "boolean" },
                thinking: { type: "boolean" },
                tag: { type: "string" },
                maxTokens: { type: "number" },
              },
              required: ["id", "name", "supportsImages", "thinking"],
              additionalProperties: false,
            },
          },
          defaults: { type: "object", additionalProperties: { type: "string" } },
          desktopActiveModel: { type: "string" },
          desktopActiveModelName: { type: "string" },
        },
        required: ["models", "defaults"],
        additionalProperties: false,
      },
      errors: CommonErrors,
    },
    slashCommandsList: {
      input: {
        type: "object",
        properties: {
          force: { type: "boolean" },
        },
        additionalProperties: false,
      },
      output: {
        type: "object",
        properties: {
          commands: {
            type: "array",
            items: {
              type: "object",
              properties: {
                name: { type: "string" },
                title: { type: "string" },
                description: { type: "string" },
                kind: { type: "string" },
              },
              required: ["name", "title", "description", "kind"],
              additionalProperties: false,
            },
          },
        },
        required: ["commands"],
        additionalProperties: false,
      },
      errors: CommonErrors,
    },
    sessionAttachNative: {
      input: {
        type: "object",
        properties: {
          cascadeId: { type: "string" },
          workspaceDir: { type: "string" },
          model: { type: "string" },
        },
        additionalProperties: false,
      },
      output: {
        type: "object",
        properties: {
          sessionID: { type: "string" },
          cascadeId: { type: "string" },
          created: { type: "boolean" },
          title: { type: "string" },
          resolvedStatus: { type: "string", enum: ["RUNNING", "ACTION", "ERROR", "IDLE"] },
          stepCount: { type: "number" },
        },
        required: ["sessionID", "created"],
        additionalProperties: false,
      },
      errors: CommonErrors,
    },
    autoApproveGet: {
      input: {
        type: "object",
        properties: {
          sessionID: { type: "string" },
        },
        additionalProperties: false,
      },
      output: {
        type: "object",
        properties: {
          sessionID: { type: "string" },
          sessionEnabled: { type: "boolean" },
          globalEnabled: { type: "boolean" },
          effective: { type: "boolean" },
          wildcardAllow: { type: "boolean" },
          cascadeId: { type: "string" },
        },
        required: ["globalEnabled", "effective"],
        additionalProperties: false,
      },
      errors: CommonErrors,
    },
    autoApproveSet: {
      input: {
        type: "object",
        properties: {
          sessionID: { type: "string" },
          enabled: { type: "boolean" },
          scope: { type: "string", enum: ["session", "global"] },
        },
        required: ["enabled", "scope"],
        additionalProperties: false,
      },
      output: {
        type: "object",
        properties: {
          sessionID: { type: "string" },
          sessionEnabled: { type: "boolean" },
          globalEnabled: { type: "boolean" },
          effective: { type: "boolean" },
          wildcardAllow: { type: "boolean" },
          cascadeId: { type: "string" },
        },
        required: ["globalEnabled", "effective"],
        additionalProperties: false,
      },
      errors: CommonErrors,
    },
    trafficList: {
      input: {
        type: "object",
        properties: {
          sessionID: { type: "string" },
          cascadeId: { type: "string" },
          sinceSeq: { type: "number" },
          limit: { type: "number" },
          includeNoise: { type: "boolean" },
          layer: { type: "string", enum: ["all", "gateway", "aisdk"] },
        },
        additionalProperties: false,
      },
      output: {
        type: "object",
        properties: {
          entries: { type: "array", items: TrafficEntrySchema },
          boundCascadeId: { type: "string" },
          totalBuffered: { type: "number" },
        },
        required: ["entries", "totalBuffered"],
        additionalProperties: false,
      },
      errors: CommonErrors,
    },
    trafficSubscribe: {
      input: {
        type: "object",
        properties: {
          clientId: { type: "string" },
        },
        required: ["clientId"],
        additionalProperties: false,
      },
      output: {
        type: "object",
        properties: {
          ok: { type: "boolean" },
          leaseMs: { type: "number" },
        },
        required: ["ok", "leaseMs"],
        additionalProperties: false,
      },
      errors: CommonErrors,
    },
    trafficUnsubscribe: {
      input: {
        type: "object",
        properties: {
          clientId: { type: "string" },
        },
        required: ["clientId"],
        additionalProperties: false,
      },
      output: {
        type: "object",
        properties: {
          ok: { type: "boolean" },
        },
        required: ["ok"],
        additionalProperties: false,
      },
      errors: CommonErrors,
    },
    trafficClear: {
      input: {
        type: "object",
        properties: {
          sessionID: { type: "string" },
          cascadeId: { type: "string" },
        },
        additionalProperties: false,
      },
      output: {
        type: "object",
        properties: {
          cleared: { type: "number" },
        },
        required: ["cleared"],
        additionalProperties: false,
      },
      errors: CommonErrors,
    },
  },
  events: {
    "session.updated": {
      schema: {
        type: "object",
        properties: {
          cascadeId: { type: "string" },
          historyEpoch: { type: "string" },
          snapshot: SessionSnapshotSchema,
        },
        required: ["cascadeId", "snapshot"],
        additionalProperties: false,
      },
    },
    "approval.pending": {
      schema: {
        type: "object",
        properties: {
          cascadeId: { type: "string" },
          historyEpoch: { type: "string" },
          interaction: PendingInteractionSchema,
        },
        required: ["cascadeId", "interaction"],
        additionalProperties: false,
      },
    },
    "approval.cleared": {
      schema: {
        type: "object",
        properties: {
          cascadeId: { type: "string" },
          historyEpoch: { type: "string" },
          previousKey: { type: "string" },
        },
        required: ["cascadeId"],
        additionalProperties: false,
      },
    },
    "session.deleted": {
      schema: {
        type: "object",
        properties: {
          cascadeId: { type: "string" },
          reason: { type: "string" },
        },
        required: ["cascadeId"],
        additionalProperties: false,
      },
    },
    "gateway.status": {
      schema: {
        type: "object",
        properties: {
          connected: { type: "boolean" },
          status: { type: "string" },
          gatewayVersion: { type: "string" },
          gatewayName: { type: "string" },
          upstreamHealthy: { type: "boolean" },
          summary: SummaryCountsSchema,
          unifiedCursorCascadeId: { type: "string" },
          error: { type: "string" },
        },
        required: ["connected", "status", "upstreamHealthy", "summary"],
        additionalProperties: false,
      },
    },
    "session.error": {
      schema: {
        type: "object",
        properties: {
          cascadeId: { type: "string" },
          historyEpoch: { type: "string" },
          message: { type: "string" },
          code: { type: "string" },
        },
        required: ["cascadeId", "message"],
        additionalProperties: false,
      },
    },
    "autoApprove.updated": {
      schema: {
        type: "object",
        properties: {
          sessionID: { type: "string" },
          sessionEnabled: { type: "boolean" },
          globalEnabled: { type: "boolean" },
          effective: { type: "boolean" },
          wildcardAllow: { type: "boolean" },
          cascadeId: { type: "string" },
        },
        required: ["globalEnabled", "effective"],
        additionalProperties: false,
      },
    },
    "traffic.entry": {
      schema: {
        type: "object",
        properties: {
          entry: TrafficEntrySchema,
        },
        required: ["entry"],
        additionalProperties: false,
      },
    },
    "traffic.cleared": {
      schema: {
        type: "object",
        properties: {
          sessionID: { type: "string" },
          cascadeId: { type: "string" },
        },
        additionalProperties: false,
      },
    },
  },
} as const satisfies Rpc.PortableDefinition
