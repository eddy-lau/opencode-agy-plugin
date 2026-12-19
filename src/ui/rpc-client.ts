import fs from "node:fs"
import path from "node:path"
import type { usePlugin } from "@opencode/plugin/tui"
import {
  AgyRpc,
  type RpcAttachNativeResponse,
  type RpcGatewayStatus,
  type RpcModelsResponse,
  type RpcPendingInteraction,
  type RpcPendingInteractionState,
  type RpcQuestionResponseInput,
  type RpcSessionBindingState,
  type RpcSessionSnapshot,
  type RpcSessionSummary,
  type RpcSlashCommand,
  type RpcTrafficEntry,
  type RpcTrafficListResponse,
  type RpcWatchResponse,
} from "../rpc.ts"

type TuiContext = ReturnType<typeof usePlugin>
type TuiClient = TuiContext["client"]
type TuiLocation = NonNullable<TuiContext["location"]>

export interface RpcEventEnvelope<T> {
  readonly type: string
  readonly data: T
  readonly location?: { readonly directory?: string }
}

export interface TypedAgyRpcClient {
  status(): Promise<RpcGatewayStatus>
  sessionsList(input?: {
    workspaceDir?: string
    includeArchived?: boolean
    query?: string
    scope?: "cwd" | "all"
  }): Promise<{ workspaceDir: string; sessions: RpcSessionSummary[] }>
  sessionMessages(input: {
    cascadeId: string
    limit?: number
    offset?: number
    afterOffset?: number
  }): Promise<RpcSessionSnapshot>
  sessionCreate(input?: {
    workspaceDir?: string
    prompt?: string
    model?: string
  }): Promise<{ cascadeId: string; workspaceUri: string; model?: string; isSlash: boolean }>
  sendMessage(input: {
    cascadeId: string
    text: string
    model?: string
    deliveryStrategy?: number
    queueIfBusy?: "auto" | "queue" | "immediate"
  }): Promise<{ cascadeId: string; queued: boolean; deliveryStrategy?: number; model?: string; display: string }>
  submitInteraction(input: {
    cascadeId: string
    trajectoryId?: string
    stepIndex: number
    substepIndex?: number
    type: string
    optionId?: string
    allow?: boolean
    scope?: number
    target?: string
    writeInResponse?: string
    skipped?: boolean
    questionResponses?: RpcQuestionResponseInput[]
  }): Promise<{ ok: boolean }>
  proceed(input: {
    cascadeId: string
    proceedArtifactUri?: string
    model?: string
  }): Promise<{ cascadeId: string; proceedArtifactUri: string }>
  stop(input: {
    cascadeId: string
  }): Promise<{
    cascadeId: string
    stoppedConversationIds: string[]
    isBusy: boolean
    resolvedStatus: "RUNNING" | "ACTION" | "ERROR" | "IDLE"
  }>
  sessionDelete(input: { cascadeId: string }): Promise<{ cascadeId: string; deleted: boolean }>
  watch(input: { clientId: string; cascadeId: string; limit?: number }): Promise<RpcWatchResponse>
  heartbeat(input: { clientId: string; cascadeId: string }): Promise<{ ok: boolean; leaseMs: number }>
  unwatch(input: { clientId: string; cascadeId?: string }): Promise<{ ok: boolean }>
  modelsList(input?: { force?: boolean }): Promise<RpcModelsResponse>
  slashCommandsList(input?: { force?: boolean }): Promise<{ commands: RpcSlashCommand[] }>
  sessionAttachNative(input?: {
    cascadeId?: string
    workspaceDir?: string
    model?: string
  }): Promise<RpcAttachNativeResponse>
  sessionBindingGet(input?: { sessionID?: string }): Promise<RpcSessionBindingState>
  trafficList(input?: {
    sessionID?: string
    cascadeId?: string
    sinceSeq?: number
    limit?: number
    includeNoise?: boolean
    layer?: "all" | "acp" | "aisdk"
  }): Promise<RpcTrafficListResponse>
  trafficSubscribe(input: { clientId: string }): Promise<{ ok: boolean; leaseMs: number }>
  trafficUnsubscribe(input: { clientId: string }): Promise<{ ok: boolean }>
  trafficClear(input?: { sessionID?: string; cascadeId?: string }): Promise<{ cleared: number }>
  pendingInteractionGet(input: { sessionID: string }): Promise<RpcPendingInteractionState>
  on(
    name: "session.updated",
    handler: (
      event: RpcEventEnvelope<{ cascadeId: string; historyEpoch?: string; snapshot: RpcSessionSnapshot }>
    ) => void
  ): () => void
  on(
    name: "approval.pending",
    handler: (
      event: RpcEventEnvelope<{
        sessionID?: string
        cascadeId: string
        historyEpoch?: string
        interaction?: RpcPendingInteraction
        proceedArtifactUri?: string
      }>
    ) => void
  ): () => void
  on(
    name: "approval.cleared",
    handler: (
      event: RpcEventEnvelope<{
        sessionID?: string
        cascadeId: string
        historyEpoch?: string
        previousKey?: string
      }>
    ) => void
  ): () => void
  on(
    name: "session.deleted",
    handler: (event: RpcEventEnvelope<{ cascadeId: string; reason?: string }>) => void
  ): () => void
  on(name: "gateway.status", handler: (event: RpcEventEnvelope<RpcGatewayStatus>) => void): () => void
  on(
    name: "session.error",
    handler: (
      event: RpcEventEnvelope<{ cascadeId: string; historyEpoch?: string; message: string; code?: string }>
    ) => void
  ): () => void
  on(
    name: "session.bound",
    handler: (event: RpcEventEnvelope<RpcSessionBindingState>) => void
  ): () => void
  on(
    name: "traffic.entry",
    handler: (event: RpcEventEnvelope<{ entry: RpcTrafficEntry }>) => void
  ): () => void
  on(
    name: "traffic.cleared",
    handler: (event: RpcEventEnvelope<{ sessionID?: string; cascadeId?: string }>) => void
  ): () => void
}

export function createTypedAgyRpc(
  client: TuiClient,
  getLocation?: () => TuiLocation | undefined
): TypedAgyRpcClient {
  const raw = client.rpc(AgyRpc)
  const opts = () => {
    const location = getLocation?.()
    return location ? { location } : undefined
  }
  return {
    status: () => raw.status({}, opts()) as Promise<RpcGatewayStatus>,
    sessionsList: (input = {}) =>
      raw.sessionsList(input, opts()) as Promise<{ workspaceDir: string; sessions: RpcSessionSummary[] }>,
    sessionMessages: (input) => raw.sessionMessages(input, opts()) as Promise<RpcSessionSnapshot>,
    sessionCreate: (input = {}) =>
      raw.sessionCreate(input, opts()) as Promise<{
        cascadeId: string
        workspaceUri: string
        model?: string
        isSlash: boolean
      }>,
    sendMessage: (input) =>
      raw.sendMessage(input, opts()) as Promise<{
        cascadeId: string
        queued: boolean
        deliveryStrategy?: number
        model?: string
        display: string
      }>,
    submitInteraction: (input) => raw.submitInteraction(input, opts()) as Promise<{ ok: boolean }>,
    proceed: (input) =>
      raw.proceed(input, opts()) as Promise<{ cascadeId: string; proceedArtifactUri: string }>,
    stop: (input) =>
      raw.stop(input, opts()) as Promise<{
        cascadeId: string
        stoppedConversationIds: string[]
        isBusy: boolean
        resolvedStatus: "RUNNING" | "ACTION" | "ERROR" | "IDLE"
      }>,
    sessionDelete: (input) =>
      raw.sessionDelete(input, opts()) as Promise<{ cascadeId: string; deleted: boolean }>,
    watch: (input) => raw.watch(input, opts()) as Promise<RpcWatchResponse>,
    heartbeat: (input) => raw.heartbeat(input, opts()) as Promise<{ ok: boolean; leaseMs: number }>,
    unwatch: (input) => raw.unwatch(input, opts()) as Promise<{ ok: boolean }>,
    modelsList: (input = {}) => raw.modelsList(input, opts()) as Promise<RpcModelsResponse>,
    slashCommandsList: (input = {}) =>
      raw.slashCommandsList(input, opts()) as Promise<{ commands: RpcSlashCommand[] }>,
    sessionAttachNative: (input = {}) =>
      raw.sessionAttachNative(input, opts()) as Promise<RpcAttachNativeResponse>,
    sessionBindingGet: (input = {}) =>
      raw.sessionBindingGet(input, opts()) as Promise<RpcSessionBindingState>,
    trafficList: (input = {}) =>
      raw.trafficList(input, opts()) as Promise<RpcTrafficListResponse>,
    trafficSubscribe: (input) =>
      raw.trafficSubscribe(input, opts()) as Promise<{ ok: boolean; leaseMs: number }>,
    trafficUnsubscribe: (input) =>
      raw.trafficUnsubscribe(input, opts()) as Promise<{ ok: boolean }>,
    trafficClear: (input = {}) =>
      raw.trafficClear(input, opts()) as Promise<{ cleared: number }>,
    pendingInteractionGet: (input) =>
      raw.pendingInteractionGet(input, opts()) as Promise<RpcPendingInteractionState>,
    on(name: any, handler: any) {
      return raw.events.on(name, (event: any) => handler(event))
    },
  }
}

export function canonicalizeDir(dir: string | undefined): string {
  const fallback = dir && dir.trim() ? dir.trim() : "/"
  const resolved = path.resolve(fallback)
  try {
    return fs.realpathSync(resolved)
  } catch {
    return resolved
  }
}

export function shortDirName(dir: string | undefined): string {
  if (!dir) return "workspace"
  const clean = dir.replace(/\/+$/, "")
  return path.basename(clean) || clean
}

export function formatShortAge(ts: string | undefined): string {
  if (!ts) return ""
  const ms = Date.parse(ts)
  if (!Number.isFinite(ms)) return ""
  const sec = Math.max(0, Math.floor((Date.now() - ms) / 1000))
  if (sec < 60) return `${sec}s`
  if (sec < 3600) return `${Math.floor(sec / 60)}m`
  if (sec < 86400) return `${Math.floor(sec / 3600)}h`
  return `${Math.floor(sec / 86400)}d`
}

export function truncate(text: string | undefined, max: number): string {
  const s = String(text || "").replace(/\s+/g, " ").trim()
  if (max < 2) return s
  return s.length > max ? `${s.slice(0, max - 1)}…` : s
}

export function formatTokens(n: number | undefined): string {
  if (typeof n !== "number" || !Number.isFinite(n)) return ""
  if (n >= 1_000_000) return `${(n / 1_000_000).toFixed(1)}M`
  if (n >= 1_000) return `${Math.round(n / 1_000)}k`
  return String(n)
}
