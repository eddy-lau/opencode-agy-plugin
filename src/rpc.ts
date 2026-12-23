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

export interface RpcAuthMethod {
  id: string
  name: string
  description?: string
}

export interface RpcGatewayStatus {
  connected: boolean
  status: string
  gatewayVersion?: string
  gatewayName?: string
  upstreamHealthy: boolean
  summary: RpcStatusSummary
  skipPermissions?: boolean
  tierName?: string
  canLogout?: boolean
  authMethods?: RpcAuthMethod[]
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

export interface RpcPersistPermissionRule {
  rule: string
  label: string
  description: string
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
  persistRule?: RpcPersistPermissionRule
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

export interface RpcUsageBucket {
  id: string
  name: string
  window?: string
  remainingFraction: number
  remainingPercent: number
  resetTime?: string
  description?: string
}

export interface RpcUsageGroup {
  name: string
  description?: string
  buckets: RpcUsageBucket[]
}

export interface RpcUsageResponse {
  groups: RpcUsageGroup[]
  description?: string
  fetchedAt: string
  cached?: boolean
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

export interface RpcHistoryToolItem {
  callId: string
  toolName: string
  title: string
  inputJson: string
  resultText: string
  isError?: boolean
}

export interface RpcHistoryMessage {
  id: string
  type: "user" | "thinking" | "tools" | "step_plan" | "agent" | "error"
  text?: string
  thinking?: string
  tools?: RpcHistoryToolItem[]
  planSummary?: string
}

export interface RpcTokenUsage {
  input: number
  output: number
  reasoning: number
  cache: {
    read: number
    write: number
  }
}

export interface RpcHistoryPrepareResponse {
  cascadeId: string
  existingSessionID?: string
  workspaceDir: string
  title: string
  mode: string
  modelId: string
  resolvedStatus: ResolvedCascadeStatus
  totalSteps: number
  totalMessages: number
  isBusy: boolean
  hasPendingInteraction: boolean
  tokens?: RpcTokenUsage
  messages: RpcHistoryMessage[]
}

export interface RpcBindImportedResponse {
  sessionID: string
  cascadeId: string
  title?: string
  resolvedStatus?: ResolvedCascadeStatus
  stepCount?: number
}

export interface RpcModeInfo {
  id: string
  name: string
  description: string
}

export interface RpcModesResponse {
  modes: RpcModeInfo[]
  currentModeId: string
  cascadeId?: string
}

export interface RpcSessionBindingState {
  sessionID?: string
  cascadeId?: string
  title?: string
  mode?: string
  thoughtLevel?: string
  skipPermissions?: boolean
}

export interface RpcThoughtLevelOption {
  value: string
  name: string
  description?: string
}

export interface RpcThoughtLevelListResponse {
  available: boolean
  currentValue: string
  options: RpcThoughtLevelOption[]
  cascadeId?: string
}

export interface RpcPermissionRulesResponse {
  path: string
  allow: string[]
  deny: string[]
  ask: string[]
}

export interface RpcForkCascadeResponse {
  cascadeId: string
  sourceCascadeId: string
  title?: string
  mode: string
}

export type RpcArtifactKind = "markdown" | "text" | "binary"

export interface RpcArtifactSummary {
  name: string
  path: string
  kind: RpcArtifactKind
  sizeBytes: number
  updatedAt: string
  summary?: string
  userFacing?: boolean
  requestFeedback?: boolean
}

export interface RpcArtifactsListResponse {
  cascadeId?: string
  brainDir?: string
  artifacts: RpcArtifactSummary[]
}

export interface RpcArtifactReadResponse {
  cascadeId: string
  artifact: RpcArtifactSummary
  content: string
  isBinary: boolean
  truncated: boolean
  lineCount: number
}

export interface RpcQuestionResponseInput {
  selectedOptionIds: string[]
  writeInResponse: string
  skipped: boolean
}

export type TrafficLayer = "acp" | "aisdk"
export type TrafficDirection = "out" | "in" | "event"
export type TrafficKind =
  | "acp.request"
  | "acp.response"
  | "acp.notification"
  | "acp.server_request"
  | "acp.server_response"
  | "acp.lifecycle"
  | "aisdk.prompt"
  | "aisdk.stream"
  | "aisdk.interaction"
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

export interface RpcPendingInteractionState {
  sessionID: string
  cascadeId?: string
  interaction?: RpcPendingInteraction
  proceedArtifactUri?: string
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
    persistRule: {
      type: "object",
      properties: {
        rule: { type: "string" },
        label: { type: "string" },
        description: { type: "string" },
      },
      required: ["rule", "label", "description"],
      additionalProperties: false,
    },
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
    layer: { type: "string", enum: ["acp", "aisdk"] },
    direction: { type: "string", enum: ["out", "in", "event"] },
    kind: {
      type: "string",
      enum: [
        "acp.request",
        "acp.response",
        "acp.notification",
        "acp.server_request",
        "acp.server_response",
        "acp.lifecycle",
        "aisdk.prompt",
        "aisdk.stream",
        "aisdk.interaction",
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

const UsageBucketSchema = {
  type: "object",
  properties: {
    id: { type: "string" },
    name: { type: "string" },
    window: { type: "string" },
    remainingFraction: { type: "number" },
    remainingPercent: { type: "number" },
    resetTime: { type: "string" },
    description: { type: "string" },
  },
  required: ["id", "name", "remainingFraction", "remainingPercent"],
  additionalProperties: false,
} as const

const UsageGroupSchema = {
  type: "object",
  properties: {
    name: { type: "string" },
    description: { type: "string" },
    buckets: { type: "array", items: UsageBucketSchema },
  },
  required: ["name", "buckets"],
  additionalProperties: false,
} as const

const UsageResponseSchema = {
  type: "object",
  properties: {
    groups: { type: "array", items: UsageGroupSchema },
    description: { type: "string" },
    fetchedAt: { type: "string" },
    cached: { type: "boolean" },
  },
  required: ["groups", "fetchedAt"],
  additionalProperties: false,
} as const

const AuthMethodSchema = {
  type: "object",
  properties: {
    id: { type: "string" },
    name: { type: "string" },
    description: { type: "string" },
  },
  required: ["id", "name"],
  additionalProperties: false,
} as const

/**
 * Server <-> TUI RPC contract for `opencode-agy-plugin`.
 */
export const AgyRpc = {
  id: "agy",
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
          skipPermissions: { type: "boolean" },
          tierName: { type: "string" },
          canLogout: { type: "boolean" },
          authMethods: { type: "array", items: AuthMethodSchema },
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
          persistAllowRule: { type: "string" },
          dangerouslySkipPermissions: { type: "boolean" },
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
    sessionBindingGet: {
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
          cascadeId: { type: "string" },
          title: { type: "string" },
          mode: { type: "string" },
          thoughtLevel: { type: "string" },
          skipPermissions: { type: "boolean" },
        },
        additionalProperties: false,
      },
      errors: CommonErrors,
    },
    skipPermissionsSet: {
      input: {
        type: "object",
        properties: {
          enabled: { type: "boolean" },
        },
        required: ["enabled"],
        additionalProperties: false,
      },
      output: {
        type: "object",
        properties: {
          skipPermissions: { type: "boolean" },
          restarted: { type: "boolean" },
        },
        required: ["skipPermissions", "restarted"],
        additionalProperties: false,
      },
      errors: CommonErrors,
    },
    modesList: {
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
          modes: {
            type: "array",
            items: {
              type: "object",
              properties: {
                id: { type: "string" },
                name: { type: "string" },
                description: { type: "string" },
              },
              required: ["id", "name", "description"],
              additionalProperties: false,
            },
          },
          currentModeId: { type: "string" },
          cascadeId: { type: "string" },
        },
        required: ["modes", "currentModeId"],
        additionalProperties: false,
      },
      errors: CommonErrors,
    },
    modeSet: {
      input: {
        type: "object",
        properties: {
          sessionID: { type: "string" },
          cascadeId: { type: "string" },
          modeId: { type: "string" },
        },
        required: ["modeId"],
        additionalProperties: false,
      },
      output: {
        type: "object",
        properties: {
          modeId: { type: "string" },
          cascadeId: { type: "string" },
          applied: { type: "boolean" },
        },
        required: ["modeId", "applied"],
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
          layer: { type: "string", enum: ["all", "acp", "aisdk"] },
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
    usageGet: {
      input: {
        type: "object",
        properties: {
          force: { type: "boolean" },
        },
        additionalProperties: false,
      },
      output: UsageResponseSchema,
      errors: CommonErrors,
    },
    sessionHistoryPrepare: {
      input: {
        type: "object",
        properties: {
          cascadeId: { type: "string" },
          workspaceDir: { type: "string" },
          model: { type: "string" },
          limit: { type: "number" },
        },
        required: ["cascadeId"],
        additionalProperties: false,
      },
      output: {
        type: "object",
        properties: {
          cascadeId: { type: "string" },
          existingSessionID: { type: "string" },
          workspaceDir: { type: "string" },
          title: { type: "string" },
          mode: { type: "string" },
          modelId: { type: "string" },
          resolvedStatus: { type: "string", enum: ["RUNNING", "ACTION", "ERROR", "IDLE"] },
          totalSteps: { type: "number" },
          totalMessages: { type: "number" },
          isBusy: { type: "boolean" },
          hasPendingInteraction: { type: "boolean" },
          tokens: {
            type: "object",
            properties: {
              input: { type: "number" },
              output: { type: "number" },
              reasoning: { type: "number" },
              cache: {
                type: "object",
                properties: {
                  read: { type: "number" },
                  write: { type: "number" },
                },
                required: ["read", "write"],
                additionalProperties: false,
              },
            },
            required: ["input", "output", "reasoning", "cache"],
            additionalProperties: false,
          },
          messages: {
            type: "array",
            items: {
              type: "object",
              properties: {
                id: { type: "string" },
                type: { type: "string", enum: ["user", "thinking", "tools", "step_plan", "agent", "error"] },
                text: { type: "string" },
                thinking: { type: "string" },
                planSummary: { type: "string" },
                tools: {
                  type: "array",
                  items: {
                    type: "object",
                    properties: {
                      callId: { type: "string" },
                      toolName: { type: "string" },
                      title: { type: "string" },
                      inputJson: { type: "string" },
                      resultText: { type: "string" },
                      isError: { type: "boolean" },
                    },
                    required: ["callId", "toolName", "title", "inputJson", "resultText"],
                    additionalProperties: false,
                  },
                },
              },
              required: ["id", "type"],
              additionalProperties: false,
            },
          },
        },
        required: [
          "cascadeId",
          "workspaceDir",
          "title",
          "mode",
          "modelId",
          "resolvedStatus",
          "totalSteps",
          "totalMessages",
          "isBusy",
          "hasPendingInteraction",
          "messages",
        ],
        additionalProperties: false,
      },
      errors: CommonErrors,
    },
    sessionBindImported: {
      input: {
        type: "object",
        properties: {
          sessionID: { type: "string" },
          cascadeId: { type: "string" },
          workspaceDir: { type: "string" },
          title: { type: "string" },
          mode: { type: "string" },
          lastStepCount: { type: "number" },
          lastMessageCount: { type: "number" },
          isBusy: { type: "boolean" },
          hasPendingInteraction: { type: "boolean" },
          resolvedStatus: { type: "string", enum: ["RUNNING", "ACTION", "ERROR", "IDLE"] },
        },
        required: ["sessionID", "cascadeId"],
        additionalProperties: false,
      },
      output: {
        type: "object",
        properties: {
          sessionID: { type: "string" },
          cascadeId: { type: "string" },
          title: { type: "string" },
          resolvedStatus: { type: "string", enum: ["RUNNING", "ACTION", "ERROR", "IDLE"] },
          stepCount: { type: "number" },
        },
        required: ["sessionID", "cascadeId"],
        additionalProperties: false,
      },
      errors: CommonErrors,
    },
    sessionForkCascade: {
      input: {
        type: "object",
        properties: {
          cascadeId: { type: "string" },
          workspaceDir: { type: "string" },
        },
        required: ["cascadeId"],
        additionalProperties: false,
      },
      output: {
        type: "object",
        properties: {
          cascadeId: { type: "string" },
          sourceCascadeId: { type: "string" },
          title: { type: "string" },
          mode: { type: "string" },
        },
        required: ["cascadeId", "sourceCascadeId", "mode"],
        additionalProperties: false,
      },
      errors: CommonErrors,
    },
    thoughtLevelList: {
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
          available: { type: "boolean" },
          currentValue: { type: "string" },
          options: {
            type: "array",
            items: {
              type: "object",
              properties: {
                value: { type: "string" },
                name: { type: "string" },
                description: { type: "string" },
              },
              required: ["value", "name"],
              additionalProperties: false,
            },
          },
          cascadeId: { type: "string" },
        },
        required: ["available", "currentValue", "options"],
        additionalProperties: false,
      },
      errors: CommonErrors,
    },
    thoughtLevelSet: {
      input: {
        type: "object",
        properties: {
          sessionID: { type: "string" },
          cascadeId: { type: "string" },
          value: { type: "string" },
        },
        required: ["value"],
        additionalProperties: false,
      },
      output: {
        type: "object",
        properties: {
          value: { type: "string" },
          cascadeId: { type: "string" },
          applied: { type: "boolean" },
        },
        required: ["value", "applied"],
        additionalProperties: false,
      },
      errors: CommonErrors,
    },
    permissionsList: {
      input: {
        type: "object",
        properties: {},
        additionalProperties: false,
      },
      output: {
        type: "object",
        properties: {
          path: { type: "string" },
          allow: { type: "array", items: { type: "string" } },
          deny: { type: "array", items: { type: "string" } },
          ask: { type: "array", items: { type: "string" } },
        },
        required: ["path", "allow", "deny", "ask"],
        additionalProperties: false,
      },
      errors: CommonErrors,
    },
    permissionRemove: {
      input: {
        type: "object",
        properties: {
          bucket: { type: "string", enum: ["allow", "deny", "ask"] },
          rule: { type: "string" },
        },
        required: ["bucket", "rule"],
        additionalProperties: false,
      },
      output: {
        type: "object",
        properties: {
          removed: { type: "boolean" },
          bucket: { type: "string", enum: ["allow", "deny", "ask"] },
          rule: { type: "string" },
          path: { type: "string" },
        },
        required: ["removed", "bucket", "rule", "path"],
        additionalProperties: false,
      },
      errors: CommonErrors,
    },
    authLogin: {
      input: {
        type: "object",
        properties: {
          methodId: { type: "string" },
          apiKey: { type: "string" },
        },
        required: ["methodId"],
        additionalProperties: false,
      },
      output: {
        type: "object",
        properties: {
          ok: { type: "boolean" },
          methodId: { type: "string" },
        },
        required: ["ok", "methodId"],
        additionalProperties: false,
      },
      errors: CommonErrors,
    },
    authLogout: {
      input: {
        type: "object",
        properties: {},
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
    artifactsList: {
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
          cascadeId: { type: "string" },
          brainDir: { type: "string" },
          artifacts: {
            type: "array",
            items: {
              type: "object",
              properties: {
                name: { type: "string" },
                path: { type: "string" },
                kind: { type: "string", enum: ["markdown", "text", "binary"] },
                sizeBytes: { type: "number" },
                updatedAt: { type: "string" },
                summary: { type: "string" },
                userFacing: { type: "boolean" },
                requestFeedback: { type: "boolean" },
              },
              required: ["name", "path", "kind", "sizeBytes", "updatedAt"],
              additionalProperties: false,
            },
          },
        },
        required: ["artifacts"],
        additionalProperties: false,
      },
      errors: CommonErrors,
    },
    artifactRead: {
      input: {
        type: "object",
        properties: {
          sessionID: { type: "string" },
          cascadeId: { type: "string" },
          name: { type: "string" },
        },
        required: ["name"],
        additionalProperties: false,
      },
      output: {
        type: "object",
        properties: {
          cascadeId: { type: "string" },
          artifact: {
            type: "object",
            properties: {
              name: { type: "string" },
              path: { type: "string" },
              kind: { type: "string", enum: ["markdown", "text", "binary"] },
              sizeBytes: { type: "number" },
              updatedAt: { type: "string" },
              summary: { type: "string" },
              userFacing: { type: "boolean" },
              requestFeedback: { type: "boolean" },
            },
            required: ["name", "path", "kind", "sizeBytes", "updatedAt"],
            additionalProperties: false,
          },
          content: { type: "string" },
          isBinary: { type: "boolean" },
          truncated: { type: "boolean" },
          lineCount: { type: "number" },
        },
        required: ["cascadeId", "artifact", "content", "isBinary", "truncated", "lineCount"],
        additionalProperties: false,
      },
      errors: CommonErrors,
    },
    pendingInteractionGet: {
      input: {
        type: "object",
        properties: {
          sessionID: { type: "string" },
        },
        required: ["sessionID"],
        additionalProperties: false,
      },
      output: {
        type: "object",
        properties: {
          sessionID: { type: "string" },
          cascadeId: { type: "string" },
          interaction: PendingInteractionSchema,
          proceedArtifactUri: { type: "string" },
        },
        required: ["sessionID"],
        additionalProperties: false,
      },
      errors: CommonErrors,
    },
  },
  events: {
    "approval.pending": {
      schema: {
        type: "object",
        properties: {
          sessionID: { type: "string" },
          cascadeId: { type: "string" },
          historyEpoch: { type: "string" },
          interaction: PendingInteractionSchema,
          proceedArtifactUri: { type: "string" },
        },
        required: ["cascadeId"],
        additionalProperties: false,
      },
    },
    "approval.cleared": {
      schema: {
        type: "object",
        properties: {
          sessionID: { type: "string" },
          cascadeId: { type: "string" },
          historyEpoch: { type: "string" },
          previousKey: { type: "string" },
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
          skipPermissions: { type: "boolean" },
          tierName: { type: "string" },
          canLogout: { type: "boolean" },
          authMethods: { type: "array", items: AuthMethodSchema },
          unifiedCursorCascadeId: { type: "string" },
          error: { type: "string" },
        },
        required: ["connected", "status", "upstreamHealthy", "summary"],
        additionalProperties: false,
      },
    },
    "session.bound": {
      schema: {
        type: "object",
        properties: {
          sessionID: { type: "string" },
          cascadeId: { type: "string" },
          title: { type: "string" },
          mode: { type: "string" },
          thoughtLevel: { type: "string" },
          skipPermissions: { type: "boolean" },
        },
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
    "usage.updated": {
      schema: UsageResponseSchema,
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
