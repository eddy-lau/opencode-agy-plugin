import fs from "node:fs"
import path from "node:path"
import type { usePlugin } from "@opencode/plugin/tui"
import {
  AgyRpc,
  type RpcArtifactReadResponse,
  type RpcArtifactsListResponse,
  type RpcAttachNativeResponse,
  type RpcBindImportedResponse,
  type RpcForkCascadeResponse,
  type RpcGatewayStatus,
  type RpcHistoryPrepareResponse,
  type RpcModelsResponse,
  type RpcModesResponse,
  type RpcPendingInteraction,
  type RpcPendingInteractionState,
  type RpcPermissionRulesResponse,
  type RpcQuestionResponseInput,
  type RpcSessionBindingState,
  type RpcSessionSummary,
  type RpcSlashCommand,
  type RpcThoughtLevelListResponse,
  type RpcTrafficEntry,
  type RpcTrafficListResponse,
  type RpcUsageResponse,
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
    persistAllowRule?: string
    dangerouslySkipPermissions?: boolean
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
  modelsList(input?: { force?: boolean }): Promise<RpcModelsResponse>
  modesList(input?: { sessionID?: string; cascadeId?: string }): Promise<RpcModesResponse>
  modeSet(input: {
    sessionID?: string
    cascadeId?: string
    modeId: string
  }): Promise<{ modeId: string; cascadeId?: string; applied: boolean }>
  slashCommandsList(input?: { force?: boolean }): Promise<{ commands: RpcSlashCommand[] }>
  sessionAttachNative(input?: {
    cascadeId?: string
    workspaceDir?: string
    model?: string
  }): Promise<RpcAttachNativeResponse>
  sessionHistoryPrepare(input: {
    cascadeId: string
    workspaceDir?: string
    model?: string
    limit?: number
  }): Promise<RpcHistoryPrepareResponse>
  sessionBindImported(input: {
    sessionID: string
    cascadeId: string
    workspaceDir?: string
    title?: string
    mode?: string
    lastStepCount?: number
    lastMessageCount?: number
    isBusy?: boolean
    hasPendingInteraction?: boolean
    resolvedStatus?: "RUNNING" | "ACTION" | "ERROR" | "IDLE"
  }): Promise<RpcBindImportedResponse>
  sessionForkCascade(input: {
    cascadeId: string
    workspaceDir?: string
  }): Promise<RpcForkCascadeResponse>
  thoughtLevelList(input?: {
    sessionID?: string
    cascadeId?: string
  }): Promise<RpcThoughtLevelListResponse>
  thoughtLevelSet(input: {
    sessionID?: string
    cascadeId?: string
    value: string
  }): Promise<{ value: string; cascadeId?: string; applied: boolean }>
  permissionsList(): Promise<RpcPermissionRulesResponse>
  permissionRemove(input: {
    bucket: "allow" | "deny" | "ask"
    rule: string
  }): Promise<{ removed: boolean; bucket: "allow" | "deny" | "ask"; rule: string; path: string }>
  authLogin(input: { methodId: string; apiKey?: string }): Promise<{ ok: boolean; methodId: string }>
  authLogout(): Promise<{ ok: boolean }>
  artifactsList(input?: { sessionID?: string; cascadeId?: string }): Promise<RpcArtifactsListResponse>
  artifactRead(input: { sessionID?: string; cascadeId?: string; name: string }): Promise<RpcArtifactReadResponse>
  sessionBindingGet(input?: { sessionID?: string }): Promise<RpcSessionBindingState>
  skipPermissionsSet(input: { enabled: boolean }): Promise<{ skipPermissions: boolean; restarted: boolean }>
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
  usageGet(input?: { force?: boolean }): Promise<RpcUsageResponse>
  pendingInteractionGet(input: { sessionID: string }): Promise<RpcPendingInteractionState>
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
  on(name: "gateway.status", handler: (event: RpcEventEnvelope<RpcGatewayStatus>) => void): () => void
  on(
    name: "session.bound",
    handler: (event: RpcEventEnvelope<RpcSessionBindingState>) => void
  ): () => void
  on(
    name: "traffic.entry",
    handler: (event: RpcEventEnvelope<{ entry: RpcTrafficEntry }>) => void
  ): () => void
  on(
    name: "usage.updated",
    handler: (event: RpcEventEnvelope<RpcUsageResponse>) => void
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
    modelsList: (input = {}) => raw.modelsList(input, opts()) as Promise<RpcModelsResponse>,
    modesList: (input = {}) => raw.modesList(input, opts()) as Promise<RpcModesResponse>,
    modeSet: (input) =>
      raw.modeSet(input, opts()) as Promise<{ modeId: string; cascadeId?: string; applied: boolean }>,
    slashCommandsList: (input = {}) =>
      raw.slashCommandsList(input, opts()) as Promise<{ commands: RpcSlashCommand[] }>,
    sessionAttachNative: (input = {}) =>
      raw.sessionAttachNative(input, opts()) as Promise<RpcAttachNativeResponse>,
    sessionHistoryPrepare: (input) =>
      raw.sessionHistoryPrepare(input, opts()) as Promise<RpcHistoryPrepareResponse>,
    sessionBindImported: (input) =>
      raw.sessionBindImported(input, opts()) as Promise<RpcBindImportedResponse>,
    sessionForkCascade: (input) =>
      raw.sessionForkCascade(input, opts()) as Promise<RpcForkCascadeResponse>,
    thoughtLevelList: (input = {}) =>
      raw.thoughtLevelList(input, opts()) as Promise<RpcThoughtLevelListResponse>,
    thoughtLevelSet: (input) =>
      raw.thoughtLevelSet(input, opts()) as Promise<{ value: string; cascadeId?: string; applied: boolean }>,
    permissionsList: () =>
      raw.permissionsList({}, opts()) as Promise<RpcPermissionRulesResponse>,
    permissionRemove: (input) =>
      raw.permissionRemove(input, opts()) as Promise<{
        removed: boolean
        bucket: "allow" | "deny" | "ask"
        rule: string
        path: string
      }>,
    authLogin: (input) =>
      raw.authLogin(input, opts()) as Promise<{ ok: boolean; methodId: string }>,
    authLogout: () =>
      raw.authLogout({}, opts()) as Promise<{ ok: boolean }>,
    artifactsList: (input = {}) =>
      raw.artifactsList(input, opts()) as Promise<RpcArtifactsListResponse>,
    artifactRead: (input) =>
      raw.artifactRead(input, opts()) as Promise<RpcArtifactReadResponse>,
    sessionBindingGet: (input = {}) =>
      raw.sessionBindingGet(input, opts()) as Promise<RpcSessionBindingState>,
    skipPermissionsSet: (input) =>
      raw.skipPermissionsSet(input, opts()) as Promise<{ skipPermissions: boolean; restarted: boolean }>,
    trafficList: (input = {}) =>
      raw.trafficList(input, opts()) as Promise<RpcTrafficListResponse>,
    trafficSubscribe: (input) =>
      raw.trafficSubscribe(input, opts()) as Promise<{ ok: boolean; leaseMs: number }>,
    trafficUnsubscribe: (input) =>
      raw.trafficUnsubscribe(input, opts()) as Promise<{ ok: boolean }>,
    trafficClear: (input = {}) =>
      raw.trafficClear(input, opts()) as Promise<{ cleared: number }>,
    usageGet: (input = {}) =>
      raw.usageGet(input, opts()) as Promise<RpcUsageResponse>,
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
