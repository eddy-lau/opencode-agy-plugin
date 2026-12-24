import type { LanguageModelV3 } from "@ai-sdk/provider"
import { Model, Plugin, Provider, type Plugin as PluginAPI } from "@opencode/plugin"
import { GatewayError, canonicalizePath, type AcpMcpServer, type ModelRecord, type SlashCommand } from "./acp/index.js"
import { listSessionArtifacts, readSessionArtifact } from "./artifacts.ts"
import {
  createAgyServerClient,
  filterAndSortSessions,
  sanitizeInteractionForRpc,
  sanitizeStatusForRpc,
  sanitizeUsageForRpc,
} from "./gateway.ts"
import {
  handleAgyInteraction,
  handleAgyProceed,
  handleAgyTransportRecovery,
  type OpenCodeInteractionHost,
} from "./interactions.ts"
import { convertOpenCodeMcpConfigsToAcp } from "./mcp.ts"
import {
  isValidAgyPermissionRule,
  listAgyPermissionRules,
  persistAgyPermissionAllowRule,
  removeAgyPermissionRule,
  type AgyPermissionBucket,
} from "./permissions.ts"
import {
  AGY_AISDK_PACKAGE,
  AGY_AISDK_PACKAGE_NAME,
  AGY_DEFAULT_MODEL_ID,
  AGY_PROVIDER_ID,
  VALID_ACP_MODES,
  buildAcpPromptBlocksFromFiles,
  buildReadOnlyCompactionResult,
  createAgyProviderSdk,
  isPlaceholderSessionTitle,
  mapAgyToolDetail,
  mapContextMeterToOpenCodeTokens,
  normalizeAcpMode,
  shouldApplyDiscoveredAcpTitle,
  type AgyProviderSdk,
} from "./provider.ts"
import {
  AgyRpc,
  type RpcAttachNativeResponse,
  type RpcBindImportedResponse,
  type RpcHistoryMessage,
  type RpcHistoryPrepareResponse,
  type RpcHistoryToolItem,
  type RpcPendingInteractionState,
  type RpcSessionBindingState,
  type RpcTrafficListResponse,
} from "./rpc.ts"
import { SessionMap } from "./session-map.ts"
import { TrafficStore } from "./traffic.ts"
import {
  buildWorkspaceConfigKey,
  getGlobalWorkspaceRuntimePool,
} from "./workspace-pool.ts"

type RpcErrorType =
  | "gateway_offline"
  | "auth_required"
  | "not_found"
  | "workspace_not_allowed"
  | "invalid_input"
  | "gateway_error"

const FALLBACK_SLASH_COMMANDS: Array<{ name: string; description: string }> = [
  { name: "plan", description: "Ask agy to plan before editing" },
  { name: "boost", description: "Run agy deep planning & verification mode" },
  { name: "btw", description: "Ask a side question without derailing the current agy task" },
  { name: "goal", description: "Run an agy goal-oriented session" },
  { name: "grill-me", description: "Interactive design interview with agy" },
  { name: "compact", description: "Compact agy conversation context" },
  { name: "schedule", description: "Run an instruction on a schedule or timer in agy" },
  { name: "browser", description: "Invoke the agy browser agent for web tasks" },
  { name: "teamwork", description: "Invoke an agy agent team for larger tasks" },
  { name: "learn", description: "Capture reusable skills or rules from recent agy work" },
  { name: "usage", description: "View agy session token usage and account quota" },
]

function mapGatewayError(err: unknown): {
  type: RpcErrorType
  message: string
  data: { code?: string; status?: number; cascadeId?: string }
} {
  if (err instanceof GatewayError) {
    const data: { code?: string; status?: number; cascadeId?: string } = { code: err.code }
    if (typeof err.status === "number") data.status = err.status
    if (err.cascadeId) data.cascadeId = err.cascadeId
    switch (err.code) {
      case "unreachable":
        return { type: "gateway_offline", message: err.message, data }
      case "auth_required":
        return { type: "auth_required", message: err.message, data }
      case "not_found":
        return { type: "not_found", message: err.message, data }
      case "workspace_not_allowed":
        return { type: "workspace_not_allowed", message: err.message, data }
      case "invalid_input":
      case "invalid_model":
        return { type: "invalid_input", message: err.message, data }
      default:
        return { type: "gateway_error", message: err.message, data }
    }
  }
  const msg = err instanceof Error ? err.message : String(err)
  return { type: "gateway_error", message: msg, data: { code: "gateway_error" } }
}

function extractCommandArgs(rawText: string, fullName: string, shortName?: string): string {
  const trimmed = rawText.trim()
  if (!trimmed) return ""
  const prefixes = shortName ? [`/${fullName}`, `/${shortName}`] : [`/${fullName}`]
  for (const prefix of prefixes) {
    if (trimmed === prefix) return ""
    if (trimmed.startsWith(`${prefix} `) || trimmed.startsWith(`${prefix}\t`) || trimmed.startsWith(`${prefix}\n`)) {
      return trimmed.slice(prefix.length).trim()
    }
  }
  return trimmed
}

function createInteractionHost(ctx: Parameters<PluginAPI.Plugin["setup"]>[0]): OpenCodeInteractionHost {
  return {
    async listTools() {
      const tools = await ctx.tool.list()
      return tools as unknown as ReadonlyArray<{
        id?: string
        name?: string
        execute: (args: any, context: any) => Promise<unknown>
      }>
    },
    async getSession(sessionID: string) {
      const info = await ctx.session.get({ sessionID: sessionID as never }).catch(() => undefined)
      if (!info || typeof info !== "object") return undefined
      const rec = info as {
        agent?: unknown
        parentID?: unknown
        title?: unknown
        fork?: { sessionID?: unknown; boundary?: unknown }
      }
      const forkSessionID =
        rec.fork && typeof rec.fork === "object" && typeof rec.fork.sessionID === "string" && rec.fork.sessionID
          ? rec.fork.sessionID
          : undefined
      return {
        agent: typeof rec.agent === "string" ? rec.agent : undefined,
        parentID: typeof rec.parentID === "string" && rec.parentID ? rec.parentID : undefined,
        title: typeof rec.title === "string" && rec.title ? rec.title : undefined,
        ...(forkSessionID ? { fork: { sessionID: forkSessionID, boundary: rec.fork?.boundary } } : {}),
      }
    },
  }
}

const DEFAULT_FALLBACK_CONTEXT_TOKENS = 512_000
const LIVE_SDK_REGISTRY_KEY = Symbol.for("opencode-agy-plugin:live-sdk-registry:v1")

interface LiveSdkRegistry {
  byDir: Map<string, AgyProviderSdk>
  latest: AgyProviderSdk | null
}

function getLiveSdkRegistry(): LiveSdkRegistry {
  const g = globalThis as Record<PropertyKey, unknown>
  const existing = g[LIVE_SDK_REGISTRY_KEY] as LiveSdkRegistry | undefined
  if (existing && existing.byDir instanceof Map) return existing
  const created: LiveSdkRegistry = { byDir: new Map(), latest: null }
  g[LIVE_SDK_REGISTRY_KEY] = created
  return created
}

function getHeaderCI(headers: Record<string, string | undefined> | undefined, name: string): string {
  if (!headers) return ""
  const target = name.toLowerCase()
  for (const [k, v] of Object.entries(headers)) {
    if (k.toLowerCase() === target && typeof v === "string") return v.trim()
  }
  return ""
}

/**
 * Registers a live `AgyProviderSdk` for `workspaceDir` in the process-wide registry and returns
 * a delegating proxy + unregister function.
 *
 * OpenCode caches `aisdk` SDK and `LanguageModelV3` instances across `/reload` (even when Bun
 * reloads the plugin module) and across workspace lifecycles. Delegating through this registry
 * ensures cached handles always route to the currently live plugin instance's ACP client instead
 * of failing with `"ACP client has been closed"`, while disposed clients remain cleanly closed.
 */
export function registerLiveAgySdk(
  workspaceDir: string,
  sdk: AgyProviderSdk,
): { proxy: AgyProviderSdk; unregister: () => void } {
  const canonicalDir = canonicalizePath(workspaceDir)
  const registry = getLiveSdkRegistry()
  registry.byDir.set(canonicalDir, sdk)
  registry.latest = sdk

  const resolveLiveSdk = (workspaceHeader?: string): AgyProviderSdk => {
    if (workspaceHeader) {
      const headerDir = canonicalizePath(workspaceHeader)
      const byHeader = registry.byDir.get(headerDir)
      if (byHeader) return byHeader
      if (headerDir === canonicalDir) return sdk
    }
    return registry.byDir.get(canonicalDir) ?? registry.latest ?? sdk
  }

  const makeLiveModel = (modelId: string): LanguageModelV3 => ({
    specificationVersion: "v3",
    provider: AGY_PROVIDER_ID,
    modelId,
    supportedUrls: {},
    doGenerate(options) {
      const ws = getHeaderCI(options.headers, "x-agy-workspace")
      return resolveLiveSdk(ws).languageModel(modelId).doGenerate(options)
    },
    doStream(options) {
      const ws = getHeaderCI(options.headers, "x-agy-workspace")
      return resolveLiveSdk(ws).languageModel(modelId).doStream(options)
    },
  })

  const proxy: AgyProviderSdk = {
    languageModel: makeLiveModel,
    chat: makeLiveModel,
    abortSessionTurn(sessionID: string): boolean {
      return resolveLiveSdk().abortSessionTurn(sessionID)
    },
    isTurnActive(sessionID: string): boolean {
      return resolveLiveSdk().isTurnActive(sessionID)
    },
  }

  const unregister = () => {
    if (registry.byDir.get(canonicalDir) === sdk) {
      registry.byDir.delete(canonicalDir)
    }
    if (registry.latest === sdk) {
      registry.latest = registry.byDir.values().next().value ?? null
    }
  }

  return { proxy, unregister }
}

export function resolveModelContextLimit(
  modelId: string,
  gatewayModels: ModelRecord[],
  opts: {
    desktopActiveModel?: string | null
    observedLimits?: ReadonlyMap<string, number>
  } = {},
): number {
  const directObserved = opts.observedLimits?.get(modelId)
  if (typeof directObserved === "number" && Number.isFinite(directObserved) && directObserved > 0) {
    return directObserved
  }
  if (modelId === AGY_DEFAULT_MODEL_ID) {
    const activeId = opts.desktopActiveModel?.trim()
    if (activeId) {
      const activeObserved = opts.observedLimits?.get(activeId)
      if (typeof activeObserved === "number" && Number.isFinite(activeObserved) && activeObserved > 0) {
        return activeObserved
      }
      const activeModel = gatewayModels.find((m) => m.id === activeId)
      if (typeof activeModel?.maxTokens === "number" && activeModel.maxTokens > 0) {
        return activeModel.maxTokens
      }
    }
    return DEFAULT_FALLBACK_CONTEXT_TOKENS
  }
  const found = gatewayModels.find((m) => m.id === modelId)
  if (typeof found?.maxTokens === "number" && found.maxTokens > 0) {
    return found.maxTokens
  }
  return DEFAULT_FALLBACK_CONTEXT_TOKENS
}

const AGY_MODEL_VARIANTS = [
  { id: Model.VariantID.make("accept-edits") },
  { id: Model.VariantID.make("auto") },
]

function buildProviderModels(
  providerID: ReturnType<typeof Provider.ID.make>,
  gatewayModels: ModelRecord[],
  opts: {
    desktopActiveModel?: string | null
    desktopActiveModelName?: string | null
    observedLimits?: ReadonlyMap<string, number>
  } = {},
) {
  const defaultName = opts.desktopActiveModelName
    ? `Antigravity (default · ${opts.desktopActiveModelName})`
    : "Antigravity (default)"

  const defaultModel = {
    ...Model.Info.default(providerID, Model.ID.make(AGY_DEFAULT_MODEL_ID)),
    name: defaultName,
    capabilities: { tools: false, input: ["text", "image", "audio", "pdf"], output: ["text"] },
    variants: AGY_MODEL_VARIANTS,
    limit: {
      context: resolveModelContextLimit(AGY_DEFAULT_MODEL_ID, gatewayModels, opts),
      output: 32_000,
    },
  }

  const seen = new Set<string>([AGY_DEFAULT_MODEL_ID])
  const extras = []
  for (const m of gatewayModels) {
    const id = String(m.id || "").trim()
    if (!id || seen.has(id)) continue
    seen.add(id)
    extras.push({
      ...Model.Info.default(providerID, Model.ID.make(id)),
      name: m.name || id,
      capabilities: {
        tools: false,
        input: m.supportsImages ? ["text", "image", "audio", "pdf"] : ["text", "audio", "pdf"],
        output: ["text"],
      },
      variants: AGY_MODEL_VARIANTS,
      limit: {
        context: resolveModelContextLimit(id, gatewayModels, opts),
        output: 32_000,
      },
    })
  }

  return [defaultModel, ...extras]
}

async function withTimeout<T>(promise: Promise<T>, ms: number): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | undefined
  try {
    return await Promise.race([
      promise,
      new Promise<never>((_, reject) => {
        timer = setTimeout(() => reject(new Error(`Timed out after ${ms}ms`)), ms)
        timer.unref?.()
      }),
    ])
  } finally {
    if (timer) clearTimeout(timer)
  }
}

/**
 * Server-side OpenCode V2 plugin for Antigravity CLI (`agy acp`).
 *
 * Registers:
 * 1. The UI-only `agy` display/input bridge (`agy/default` + live `agy models`,
 *    `capabilities: { tools: false }`) so OpenCode's native session view renders live `agy`
 *    sessions while `agy` owns 100% of tools, context, approvals, and agentic loops.
 * 2. Strictly interactive OpenCode `question` UI routing for `agy` permissions/questions/plan proceed.
 * 3. Slash commands (`/agy:plan`, `/agy:boost`, `/agy:compact`, `/agy:proceed`, etc.).
 * 4. Full RPC bridge powering `/agy`, `/agy-mode`, `/agy-traffic`, and `/agy-approve`.
 *
 * All workspace identity comes from explicit RPC `workspaceDir` or `ctx.location.directory`
 * (never `process.cwd()`).
 */
export default Plugin.define({
  id: "agy.tui.server",
  async setup(ctx) {
    const configuredAgyBin =
      typeof ctx.options?.agyBin === "string" && ctx.options.agyBin.trim()
        ? ctx.options.agyBin.trim()
        : undefined
    const configuredSandbox = Boolean(ctx.options?.sandbox)
    const configuredProcessPerSession = Boolean(ctx.options?.processPerSession)
    const configuredDangerouslySkipPermissions = ctx.options?.dangerouslySkipPermissions === true
    const configuredAddDirs = Array.isArray(ctx.options?.addDirs)
      ? ctx.options.addDirs
          .filter((d): d is string => typeof d === "string" && d.trim().length > 0)
          .map((d) => canonicalizePath(d.trim()))
      : undefined
    const configuredAgent =
      typeof ctx.options?.agent === "string" && ctx.options.agent.trim()
        ? ctx.options.agent.trim()
        : undefined
    const configuredLogFile =
      typeof ctx.options?.logFile === "string" && ctx.options.logFile.trim()
        ? ctx.options.logFile.trim()
        : undefined
    const configuredDisableTelemetry = Boolean(ctx.options?.disableTelemetry)
    const configuredForwardMcpServers = ctx.options?.forwardMcpServers === true
    const configuredSessionMapPath =
      typeof ctx.options?.sessionMapPath === "string" && ctx.options.sessionMapPath.trim()
        ? ctx.options.sessionMapPath.trim()
        : undefined

    const defaultDir = canonicalizePath(ctx.location.directory)
    const sessionMap = new SessionMap(configuredSessionMapPath ? { filePath: configuredSessionMapPath } : {})
    const interactionHost = createInteractionHost(ctx)

    // Sessions flagged by `session.hook("context")` or `sessionAttachNative` for sync / replay / steer turns
    const pendingIosSync = new Set<string>()
    const pendingHistoryReplay = new Set<string>()
    const pendingSteered = new Set<string>()
    // Deduplication for mid-turn steering & in-flight session forks
    const steeredMessageIds = new Set<string>()
    const steeredTextsBySession = new Map<string, string[]>()
    const steeredPromptInFlight = new Set<string>()
    const inFlightForksBySession = new Map<string, Promise<void>>()
    // Read-only snapshot of OpenCode MCP servers when `forwardMcpServers: true` is opted in
    let cachedOpenCodeMcps: AcpMcpServer[] = []
    const appliedContextLimitByModel = new Map<string, number>()
    let providerTransformReady = false
    let providerReloadInFlight = false
    let providerReloadQueued = false
    let commandTransformReady = false
    let commandReloadInFlight = false
    let commandReloadQueued = false

    let registration: Awaited<ReturnType<typeof ctx.rpc.register<typeof AgyRpc>>> | null = null
    const cleanups: Array<() => Promise<void> | void> = []

    interface LiveWorkspaceBridge {
      awaitPendingFork: (sessionID: string) => Promise<void>
      isSubagentSession: (sessionID: string) => Promise<boolean>
      handleInteraction: NonNullable<Parameters<typeof createAgyProviderSdk>[0]["handleInteraction"]>
      handleProceed: NonNullable<Parameters<typeof createAgyProviderSdk>[0]["handleProceed"]>
      handleTransportRecovery: NonNullable<Parameters<typeof createAgyProviderSdk>[0]["handleTransportRecovery"]>
      onSessionBound: NonNullable<Parameters<typeof createAgyProviderSdk>[0]["onSessionBound"]>
      onTitleDiscovered: NonNullable<Parameters<typeof createAgyProviderSdk>[0]["onTitleDiscovered"]>
      onAutoFallbackTitle?: NonNullable<Parameters<typeof createAgyProviderSdk>[0]["onAutoFallbackTitle"]>
      consumePendingMode: NonNullable<Parameters<typeof createAgyProviderSdk>[0]["consumePendingMode"]>
      onModeChanged: NonNullable<Parameters<typeof createAgyProviderSdk>[0]["onModeChanged"]>
      consumePendingThoughtLevel: NonNullable<Parameters<typeof createAgyProviderSdk>[0]["consumePendingThoughtLevel"]>
      onThoughtLevelChanged: NonNullable<Parameters<typeof createAgyProviderSdk>[0]["onThoughtLevelChanged"]>
      onContextMeterObserved: NonNullable<Parameters<typeof createAgyProviderSdk>[0]["onContextMeterObserved"]>
      onInteractionPending: NonNullable<Parameters<typeof createAgyProviderSdk>[0]["onInteractionPending"]>
      onInteractionCleared: NonNullable<Parameters<typeof createAgyProviderSdk>[0]["onInteractionCleared"]>
    }

    const mcpServersGetter = configuredForwardMcpServers ? () => cachedOpenCodeMcps : undefined
    const workspaceConfigKey = buildWorkspaceConfigKey({
      workspaceDir: defaultDir,
      agyBin: configuredAgyBin,
      sandbox: configuredSandbox,
      processPerSession: configuredProcessPerSession,
      dangerouslySkipPermissions: configuredDangerouslySkipPermissions,
      addDirs: configuredAddDirs,
      agent: configuredAgent,
      logFile: configuredLogFile,
      disableTelemetry: configuredDisableTelemetry,
    })

    const acquired = getGlobalWorkspaceRuntimePool().acquire<LiveWorkspaceBridge>({
      workspaceDir: defaultDir,
      configKey: workspaceConfigKey,
      mcpServers: mcpServersGetter,
      resolveSessionId: (cascadeId) => sessionMap.getByCascade(cascadeId)?.sessionID,
      onTrafficEntry: (entry) => {
        void registration?.events
          .emit("traffic.entry", { entry } as unknown as Record<string, unknown>)
          .catch(() => {})
      },
      createRuntime: () => {
        const trafficStore = new TrafficStore({
          resolveSessionId: (cascadeId) => sessionMap.getByCascade(cascadeId)?.sessionID,
        })
        const acpClient = createAgyServerClient({
          agyBin: configuredAgyBin,
          cwd: defaultDir,
          sandbox: configuredSandbox,
          processPerSession: configuredProcessPerSession,
          dangerouslySkipPermissions: configuredDangerouslySkipPermissions,
          ...(configuredAddDirs && configuredAddDirs.length > 0 ? { addDirs: configuredAddDirs } : {}),
          ...(configuredAgent ? { agent: configuredAgent } : {}),
          ...(configuredLogFile ? { logFile: configuredLogFile } : {}),
          disableTelemetry: configuredDisableTelemetry,
          ...(mcpServersGetter ? { mcpServers: mcpServersGetter } : {}),
          traffic: trafficStore,
        })
        return { client: acpClient, traffic: trafficStore }
      },
    })

    const runtime = acquired.entry
    const client = runtime.client
    const traffic = runtime.traffic
    // Pooled workspace state surviving OpenCode hot reloads (so in-flight turns never lose state)
    const trajectoryIdByCascade = runtime.trajectoryIdByCascade
    const pendingModeBySession = runtime.pendingModeBySession
    const pendingThoughtLevelBySession = runtime.pendingThoughtLevelBySession
    const activePendingBySession = runtime.activePendingBySession
    const observedContextLimitByModel = runtime.observedContextLimitByModel
    const autoFallbackTitleBySession = new Map<string, string>()
    const pendingPluginTitleBySession = new Map<string, string>()

    const syncObservedContextLimit = (modelId: string, maxTokens: number) => {
      const cleanId = modelId.trim() || AGY_DEFAULT_MODEL_ID
      if (!Number.isFinite(maxTokens) || maxTokens <= 0) return
      const rounded = Math.round(maxTokens)
      observedContextLimitByModel.set(cleanId, rounded)
      if (!providerTransformReady || appliedContextLimitByModel.get(cleanId) === rounded) return
      if (providerReloadInFlight) {
        providerReloadQueued = true
        return
      }
      providerReloadInFlight = true
      void ctx.provider
        .reload()
        .catch(() => {})
        .finally(() => {
          providerReloadInFlight = false
          if (providerReloadQueued) {
            providerReloadQueued = false
            void ctx.provider.reload().catch(() => {})
          }
        })
    }

    function resolveDir(explicit?: string): string {
      const target = typeof explicit === "string" && explicit.trim() ? explicit.trim() : defaultDir
      return canonicalizePath(target)
    }

    function getSessionBindingState(sessionID?: string): RpcSessionBindingState {
      const out: RpcSessionBindingState = {
        skipPermissions: client.getDangerouslySkipPermissions(),
      }
      if (!sessionID) return out
      out.sessionID = sessionID
      const binding = sessionMap.getBySession(sessionID)
      if (binding?.cascadeId) out.cascadeId = binding.cascadeId
      if (binding?.title) out.title = binding.title
      const liveMode = binding?.cascadeId ? client.getCachedSnapshot(binding.cascadeId)?.currentModeId : undefined
      const mode = pendingModeBySession.get(sessionID) || liveMode || binding?.mode
      if (mode) out.mode = mode
      const liveThought = binding?.cascadeId ? client.getCachedSnapshot(binding.cascadeId)?.currentThoughtLevel : undefined
      const thoughtLevel = pendingThoughtLevelBySession.get(sessionID) || liveThought || binding?.thoughtLevel
      if (thoughtLevel) out.thoughtLevel = thoughtLevel
      return out
    }

    function emitSessionBound(sessionID?: string): RpcSessionBindingState {
      const out = getSessionBindingState(sessionID)
      void registration?.events
        .emit("session.bound", out as unknown as Record<string, unknown>)
        .catch(() => {})
      return out
    }

    const cleanup = async (opts?: { setupFailed?: boolean }) => {
      for (const fn of cleanups.splice(0).reverse()) {
        try {
          await fn()
        } catch {}
      }
      if (registration) {
        await registration.dispose().catch(() => {})
        registration = null
      }
      // Keep the pooled `agy acp` subprocess & traffic alive across hot reloads;
      // the pool gracefully drains/closes idle workspaces after the grace period.
      acquired.release({ immediateIfIdle: Boolean(opts?.setupFailed && !acquired.reused) })
    }

    try {
      // ---------- 1. In-process `agy` AI SDK v3 provider ----------
      const providerID = Provider.ID.make(AGY_PROVIDER_ID)

      const ensureForkBound = (newSessionID: string, explicitParentID?: string): Promise<void> => {
        const sid = newSessionID.trim()
        if (!sid || sessionMap.getBySession(sid)?.cascadeId) {
          return Promise.resolve()
        }
        const existingJob = inFlightForksBySession.get(sid)
        if (existingJob) return existingJob

        const job = (async () => {
          const info = await interactionHost.getSession(sid).catch(() => undefined)
          const parentSid = (explicitParentID || info?.fork?.sessionID || "").trim()
          if (!parentSid || parentSid === sid) return
          const parentBinding = sessionMap.getBySession(parentSid)
          if (!parentBinding?.cascadeId || typeof client.forkSession !== "function") return
          if (parentBinding.workspaceDir && canonicalizePath(parentBinding.workspaceDir) !== defaultDir) return

          const targetDir = parentBinding.workspaceDir || defaultDir
          const forked = await traffic.runWithSession(sid, () =>
            client.forkSession!({
              cascadeId: parentBinding.cascadeId,
              cwd: targetDir,
            }),
          )
          const forkTitle = info?.title?.trim()
          const parentAcpTitle = parentBinding.acpTitle || parentBinding.title
          const lockForkTitle = Boolean(
            parentBinding.titleLocked ||
              (forkTitle && !isPlaceholderSessionTitle(forkTitle) && forkTitle !== parentAcpTitle),
          )
          sessionMap.bind(sid, {
            cascadeId: forked.cascadeId,
            trajectoryId: forked.trajectoryId || forked.cascadeId,
            workspaceDir: targetDir,
            ...(forkTitle || parentBinding.title ? { title: forkTitle || parentBinding.title } : {}),
            ...(parentAcpTitle ? { acpTitle: parentAcpTitle } : {}),
            ...(lockForkTitle ? { titleLocked: true } : {}),
            ...(forked.mode || parentBinding.mode ? { mode: forked.mode || parentBinding.mode } : {}),
            ...(parentBinding.nonPlanMode ? { nonPlanMode: parentBinding.nonPlanMode } : {}),
          })
          emitSessionBound(sid)
        })()
          .catch((err) => {
            console.warn(
              `[agy.tui.server] session/fork failed for ${sid}: ${err instanceof Error ? err.message : String(err)}`,
            )
          })
          .finally(() => {
            if (inFlightForksBySession.get(sid) === job) {
              inFlightForksBySession.delete(sid)
            }
          })

        inFlightForksBySession.set(sid, job)
        return job
      }

      runtime.bridge.current = {
        awaitPendingFork: async (sid) => {
          await inFlightForksBySession.get(sid)?.catch(() => {})
        },
        isSubagentSession: async (sessionID) => {
          const info = await interactionHost.getSession(sessionID).catch(() => undefined)
          return Boolean(info?.parentID) && !info?.fork
        },
        handleInteraction: (args) =>
          handleAgyInteraction({
            host: interactionHost,
            client,
            sessionID: args.sessionID,
            cascadeId: args.cascadeId,
            trajectoryId: args.trajectoryId,
            interaction: args.interaction,
            signal: args.signal,
          }),
        handleProceed: (args) =>
          handleAgyProceed({
            host: interactionHost,
            client,
            sessionID: args.sessionID,
            cascadeId: args.cascadeId,
            proceedArtifactUri: args.proceedArtifactUri,
            model: args.model,
            signal: args.signal,
          }),
        handleTransportRecovery: (args) =>
          handleAgyTransportRecovery({
            host: interactionHost,
            client,
            sessionID: args.sessionID,
            cascadeId: args.cascadeId,
            errorMessage: args.errorMessage,
            model: args.model,
            signal: args.signal,
          }),
        onSessionBound: ({ sessionID, cascadeId, trajectoryId }) => {
          if (trajectoryId) trajectoryIdByCascade.set(cascadeId, trajectoryId)
          emitSessionBound(sessionID)
        },
        onAutoFallbackTitle: ({ sessionID, title }) => {
          const sid = sessionID.trim()
          const clean = title.trim()
          if (sid && clean) {
            autoFallbackTitleBySession.set(sid, clean)
          }
        },
        onTitleDiscovered: ({ sessionID, title, previousAcpTitle }) => {
          const sid = sessionID.trim()
          const nextTitle = title.trim()
          if (!sid || !nextTitle || isPlaceholderSessionTitle(nextTitle)) return
          void (async () => {
            const binding = sessionMap.getBySession(sid)
            if (binding?.titleLocked) return
            const info = await interactionHost.getSession(sid).catch(() => undefined)
            const latestBinding = sessionMap.getBySession(sid)
            if (latestBinding?.titleLocked) return
            const currentTitle = info?.title?.trim() || ""
            const effectivePrevAcp = previousAcpTitle || latestBinding?.acpTitle || undefined
            const autoFallback = autoFallbackTitleBySession.get(sid)
            if (
              !shouldApplyDiscoveredAcpTitle({
                discoveredTitle: nextTitle,
                currentOpenCodeTitle: currentTitle || undefined,
                previousAcpTitle: effectivePrevAcp,
                autoFallbackTitle: autoFallback,
                titleLocked: latestBinding?.titleLocked,
              })
            ) {
              if (currentTitle && currentTitle !== nextTitle && !isPlaceholderSessionTitle(currentTitle)) {
                sessionMap.update(sid, { title: currentTitle, acpTitle: nextTitle, titleLocked: true })
                autoFallbackTitleBySession.delete(sid)
                emitSessionBound(sid)
              }
              return
            }
            pendingPluginTitleBySession.set(sid, nextTitle)
            try {
              await ctx.session.update({
                sessionID: sid as never,
                title: nextTitle,
              })
              autoFallbackTitleBySession.delete(sid)
              sessionMap.update(sid, { title: nextTitle, acpTitle: nextTitle })
              emitSessionBound(sid)
            } catch {
              if (pendingPluginTitleBySession.get(sid) === nextTitle) {
                pendingPluginTitleBySession.delete(sid)
              }
            }
          })()
        },
        consumePendingMode: (sessionID) => {
          const pending = pendingModeBySession.get(sessionID)
          if (pending) pendingModeBySession.delete(sessionID)
          return pending
        },
        onModeChanged: ({ sessionID }) => {
          emitSessionBound(sessionID)
        },
        consumePendingThoughtLevel: (sessionID) => {
          const pending = pendingThoughtLevelBySession.get(sessionID)
          if (pending) pendingThoughtLevelBySession.delete(sessionID)
          return pending
        },
        onThoughtLevelChanged: ({ sessionID }) => {
          emitSessionBound(sessionID)
        },
        onContextMeterObserved: ({ modelId, maxTokens }) => {
          syncObservedContextLimit(modelId, maxTokens)
        },
        onInteractionPending: ({ sessionID, cascadeId, interaction, proceedArtifactUri }) => {
          const state: RpcPendingInteractionState = { sessionID, cascadeId }
          const eventPayload: Record<string, unknown> = { sessionID, cascadeId }
          if (interaction) {
            const rpcInteraction = sanitizeInteractionForRpc(interaction)
            state.interaction = rpcInteraction
            eventPayload.interaction = rpcInteraction
          }
          if (proceedArtifactUri) {
            state.proceedArtifactUri = proceedArtifactUri
            eventPayload.proceedArtifactUri = proceedArtifactUri
          }
          activePendingBySession.set(sessionID, state)
          void registration?.events.emit("approval.pending", eventPayload).catch(() => {})
        },
        onInteractionCleared: ({ sessionID, cascadeId, previousKey }) => {
          activePendingBySession.delete(sessionID)
          const eventPayload: Record<string, unknown> = { sessionID, cascadeId }
          if (previousKey) eventPayload.previousKey = previousKey
          void registration?.events.emit("approval.cleared", eventPayload).catch(() => {})
        },
      }

      const sdk = createAgyProviderSdk({
        client,
        sessionMap,
        workspaceDir: defaultDir,
        traffic,
        sharedSyncState: runtime.sharedSyncState,
        awaitPendingFork: (sid) => runtime.bridge.current.awaitPendingFork(sid),
        isSubagentSession: (sessionID) => runtime.bridge.current.isSubagentSession(sessionID),
        handleInteraction: (args) => runtime.bridge.current.handleInteraction(args),
        handleProceed: (args) => runtime.bridge.current.handleProceed(args),
        handleTransportRecovery: (args) => runtime.bridge.current.handleTransportRecovery(args),
        onSessionBound: (info) => runtime.bridge.current.onSessionBound(info),
        onTitleDiscovered: (info) => runtime.bridge.current.onTitleDiscovered(info),
        onAutoFallbackTitle: (info) => runtime.bridge.current.onAutoFallbackTitle?.(info),
        consumePendingMode: (sessionID) => runtime.bridge.current.consumePendingMode(sessionID),
        onModeChanged: (info) => runtime.bridge.current.onModeChanged(info),
        consumePendingThoughtLevel: (sessionID) => runtime.bridge.current.consumePendingThoughtLevel(sessionID),
        onThoughtLevelChanged: (info) => runtime.bridge.current.onThoughtLevelChanged(info),
        onContextMeterObserved: (info) => runtime.bridge.current.onContextMeterObserved(info),
        onInteractionPending: (info) => runtime.bridge.current.onInteractionPending(info),
        onInteractionCleared: (info) => runtime.bridge.current.onInteractionCleared(info),
        log: (message) => {
          console.log(`[agy.tui.server] ${message}`)
        },
      })

      // Fetch live models & slash commands opportunistically (never block plugin load if agy is unavailable)
      let gatewayModels: ModelRecord[] = []
      let desktopActiveModel: string | null = null
      let desktopActiveModelName: string | null = null
      let gatewaySlashCommands: SlashCommand[] = []
      try {
        const [modelsRes, slashRes] = await Promise.all([
          withTimeout(client.getModels(), 5000).catch(() => null),
          withTimeout(client.getSlashCommands(), 2500).catch(() => null),
        ])
        if (modelsRes) {
          gatewayModels = modelsRes.models
          desktopActiveModel = modelsRes.desktopActiveModel
          desktopActiveModelName = modelsRes.desktopActiveModelName
        }
        if (Array.isArray(slashRes)) {
          gatewaySlashCommands = slashRes
        }
      } catch {}

      const providerInfo = {
        ...Provider.Info.empty(providerID),
        name: "Antigravity CLI (agy acp)",
        package: AGY_AISDK_PACKAGE,
        settings: {
          timeout: false,
          headerTimeout: false,
          chunkTimeout: false,
        },
      }

      const { proxy: liveSdkProxy, unregister: unregisterLiveSdk } = registerLiveAgySdk(defaultDir, sdk)
      cleanups.push(unregisterLiveSdk)

      const sdkHook = await ctx.aisdk.hook(
        "sdk",
        (event) => {
          if (
            event.package === AGY_AISDK_PACKAGE_NAME ||
            event.package === AGY_AISDK_PACKAGE ||
            String(event.model.providerID) === AGY_PROVIDER_ID
          ) {
            event.sdk = liveSdkProxy
          }
        },
        { providerID },
      )
      cleanups.push(() => sdkHook.dispose())

      const languageHook = await ctx.aisdk.hook(
        "language",
        (event) => {
          if (String(event.model.providerID) === AGY_PROVIDER_ID) {
            event.language = liveSdkProxy.languageModel(String(event.model.id))
          }
        },
        { providerID },
      )
      cleanups.push(() => languageHook.dispose())

      const providerReg = await ctx.provider.transform((editor) => {
        const currentModels = buildProviderModels(providerID, gatewayModels, {
          desktopActiveModel,
          desktopActiveModelName,
          observedLimits: observedContextLimitByModel,
        })
        appliedContextLimitByModel.clear()
        for (const m of currentModels) {
          appliedContextLimitByModel.set(String(m.id), m.limit.context)
        }
        if (editor.get(AGY_PROVIDER_ID)) {
          editor.update(AGY_PROVIDER_ID, (provider) => {
            provider.name = providerInfo.name
            provider.package = AGY_AISDK_PACKAGE
            provider.settings = providerInfo.settings as never
          })
          editor.models.set(AGY_PROVIDER_ID, currentModels as never)
          return
        }
        editor.add({ info: providerInfo as never, models: currentModels as never })
      })
      providerTransformReady = true
      cleanups.push(() => {
        providerTransformReady = false
        return providerReg.dispose()
      })

      const recordSteeredText = (sid: string, text: string) => {
        const key = text.trim()
        if (!key) return
        const list = steeredTextsBySession.get(sid) ?? []
        list.push(key)
        if (list.length > 20) list.shift()
        steeredTextsBySession.set(sid, list)
      }

      const consumeSteeredText = (sid: string, text: string): boolean => {
        const key = text.trim()
        if (!key) return false
        const list = steeredTextsBySession.get(sid)
        if (!list || list.length === 0) return false
        const idx = list.indexOf(key)
        if (idx < 0) return false
        list.splice(idx, 1)
        if (list.length === 0) steeredTextsBySession.delete(sid)
        return true
      }

      const tryLiveSteer = async (input: {
        sessionID: string
        messageID?: string
        text: string
        files?: ReadonlyArray<{
          uri?: string
          data?: string
          mime?: string
          name?: string
          source?: { type: "inline" } | { type: "uri"; uri: string }
        }>
        delivery?: string
        metadata?: Record<string, unknown>
      }): Promise<boolean> => {
        const sid = input.sessionID.trim()
        if (!sid || !sdk.isTurnActive(sid)) return false
        if (input.delivery && input.delivery !== "steer") return false
        const meta = input.metadata
        if (meta && (meta.agySync || meta.agyHistoryReplay || meta.agySteered)) return false
        const msgId = (input.messageID || "").trim()
        if (msgId && (steeredMessageIds.has(msgId) || steeredPromptInFlight.has(msgId))) {
          return steeredMessageIds.has(msgId)
        }

        const bound = sessionMap.getBySession(sid)
        if (!bound?.cascadeId || typeof client.steerSession !== "function") return false

        const built = await buildAcpPromptBlocksFromFiles(input.text, input.files)
        if (built.blocks.length === 0) return false

        if (msgId) steeredPromptInFlight.add(msgId)
        try {
          const res = await traffic.runWithSession(sid, () =>
            client.steerSession!({
              cascadeId: bound.cascadeId,
              text: built.text,
              promptBlocks: built.blocks,
            }),
          )
          if (!res.steered) return false

          if (msgId) {
            steeredMessageIds.add(msgId)
            if (steeredMessageIds.size > 200) {
              const first = steeredMessageIds.values().next().value
              if (first) steeredMessageIds.delete(first)
            }
          }
          recordSteeredText(sid, built.text)
          traffic.recordAiSdkInteraction({
            modelId: AGY_DEFAULT_MODEL_ID,
            sessionID: sid,
            cascadeId: bound.cascadeId,
            phase: "resolved",
            interactionType: "steer",
            title: "Steered active agy turn",
            summary: `steer · "${built.text.slice(0, 48)}"`,
          })
          return true
        } catch (err) {
          console.warn(
            `[agy.tui.server] live steer failed for ${sid}: ${err instanceof Error ? err.message : String(err)}`,
          )
          return false
        } finally {
          if (msgId) steeredPromptInFlight.delete(msgId)
        }
      }

      // Optional read-only MCP snapshot when user explicitly opts in via `forwardMcpServers: true`
      if (configuredForwardMcpServers && typeof ctx.mcp?.transform === "function") {
        const mcpReg = await ctx.mcp.transform((editor) => {
          cachedOpenCodeMcps = convertOpenCodeMcpConfigsToAcp(editor.list())
        })
        cleanups.push(() => mcpReg.dispose())
      }

      // Forward OpenCode turn interrupts, forks, deletes, and mid-turn steering events immediately to `agy acp`.
      if (typeof ctx.event?.subscribe === "function") {
        const eventSubAbort = new AbortController()
        cleanups.push(() => eventSubAbort.abort())
        void (async () => {
          try {
            const stream = ctx.event.subscribe({
              types: [
                "session.execution.interrupted",
                "session.forked",
                "session.deleted",
                "session.renamed",
                "session.inbox.enqueued",
              ],
              signal: eventSubAbort.signal,
            })
            for await (const event of stream) {
              if (eventSubAbort.signal.aborted) break
              const eventLocDir = (event as { location?: { directory?: string } }).location?.directory
              if (eventLocDir && canonicalizePath(eventLocDir) !== defaultDir) continue
              if (event.type === "session.execution.interrupted") {
                const sid = String((event.data as { sessionID?: unknown } | undefined)?.sessionID || "")
                if (!sid) continue
                const abortedActive = sdk.abortSessionTurn(sid)
                const bound = sessionMap.getBySession(sid)
                if (!abortedActive && bound?.cascadeId) {
                  const stopCall = () => void client.stopCascade(bound.cascadeId).catch(() => {})
                  traffic.runWithSession(sid, stopCall)
                }
              } else if (event.type === "session.deleted") {
                const sid = String((event.data as { sessionID?: unknown } | undefined)?.sessionID || "")
                if (!sid) continue
                sdk.abortSessionTurn(sid)
                pendingModeBySession.delete(sid)
                pendingThoughtLevelBySession.delete(sid)
                activePendingBySession.delete(sid)
                autoFallbackTitleBySession.delete(sid)
                pendingPluginTitleBySession.delete(sid)
                const bound = sessionMap.getBySession(sid)
                if (bound?.cascadeId) {
                  sessionMap.unbind(sid)
                  const stillReferenced = sessionMap.getByCascade(bound.cascadeId)
                  if (!stillReferenced) {
                    // Close active ACP session handle only (preserves agy CLI conversation on disk)
                    void client.closeSession(bound.cascadeId).catch(() => {})
                  }
                }
              } else if (event.type === "session.renamed") {
                const data = event.data as { sessionID?: unknown; title?: unknown } | undefined
                const sid = String(data?.sessionID || "")
                const renamedTitle = typeof data?.title === "string" ? data.title.trim() : ""
                if (!sid || !renamedTitle) continue

                const pendingPlugin = pendingPluginTitleBySession.get(sid)
                if (pendingPlugin !== undefined) {
                  pendingPluginTitleBySession.delete(sid)
                  if (pendingPlugin === renamedTitle) continue
                }

                const autoFallback = autoFallbackTitleBySession.get(sid)
                if (autoFallback && autoFallback === renamedTitle) {
                  continue
                }
                autoFallbackTitleBySession.delete(sid)

                const bound = sessionMap.getBySession(sid)
                if (!bound) continue
                if (bound.workspaceDir && canonicalizePath(bound.workspaceDir) !== defaultDir) continue
                if (isPlaceholderSessionTitle(renamedTitle)) continue

                sessionMap.update(sid, { title: renamedTitle, titleLocked: true })
                emitSessionBound(sid)
              } else if (event.type === "session.forked") {
                const data = event.data as { sessionID?: unknown; parentID?: unknown } | undefined
                const sid = String(data?.sessionID || "")
                const parentSid = String(data?.parentID || "")
                if (sid) {
                  void ensureForkBound(sid, parentSid || undefined)
                }
              } else if (event.type === "session.inbox.enqueued") {
                const data = event.data as
                  | {
                      sessionID?: unknown
                      inboxID?: unknown
                      item?: {
                        type?: string
                        delivery?: string
                        payload?: {
                          text?: string
                          files?: Array<{
                            data?: string
                            mime?: string
                            name?: string
                            source?: { type: "inline" } | { type: "uri"; uri: string }
                          }>
                          metadata?: Record<string, unknown>
                        }
                      }
                    }
                  | undefined
                const sid = String(data?.sessionID || "")
                const inboxID = String(data?.inboxID || "")
                const item = data?.item
                if (sid && item?.type === "user" && item.delivery === "steer") {
                  void tryLiveSteer({
                    sessionID: sid,
                    messageID: inboxID || undefined,
                    text: String(item.payload?.text || ""),
                    files: item.payload?.files,
                    delivery: item.delivery,
                    metadata: item.payload?.metadata,
                  })
                }
              }
            }
          } catch {
            // Normal abort on plugin disposal or transient stream end
          }
        })()
      }

      // ---------- 2. Session hooks (`fork`, `prompt`, `context`, `model.request`, `title`, `compaction`) ----------
      const forkHook = await ctx.session.hook("fork", async (event) => {
        const sid = String(event.sessionID || "")
        if (sid) {
          await ensureForkBound(sid)
        }
      })
      cleanups.push(() => forkHook.dispose())

      const promptHook = await ctx.session.hook("prompt", async (event) => {
        const sid = String(event.sessionID || "")
        if (!sid) return
        const steered = await tryLiveSteer({
          sessionID: sid,
          messageID: String(event.messageID || ""),
          text: String(event.prompt?.text || ""),
          files: event.prompt?.files as Array<{
            uri?: string
            name?: string
            source?: { type: "inline" } | { type: "uri"; uri: string }
          }> | undefined,
          delivery: event.delivery,
          metadata: event.metadata,
        })
        if (steered) {
          event.metadata = { ...(event.metadata ?? {}), agySteered: true }
        }
      })
      cleanups.push(() => promptHook.dispose())

      const contextHook = await ctx.session.hook(
        "context",
        (event) => {
          if (String(event.model.providerID) !== AGY_PROVIDER_ID) return
          // Strict UI-only boundary: never attach OpenCode system prompts or external tool schemas to agy/* turns.
          event.system.length = 0
          event.tools = {}
          const sid = String(event.sessionID)
          pendingIosSync.delete(sid)
          pendingHistoryReplay.delete(sid)
          pendingSteered.delete(sid)

          let lastAssistantIndex = -1
          for (let i = event.messages.length - 1; i >= 0; i--) {
            if (event.messages[i]?.role === "assistant") {
              lastAssistantIndex = i
              break
            }
          }
          const trailingUsers = event.messages
            .slice(lastAssistantIndex + 1)
            .filter((msg) => msg.role === "user")

          if (trailingUsers.length === 0) return

          if (
            trailingUsers.every((msg) =>
              Boolean(msg.metadata && (msg.metadata as Record<string, unknown>).agyHistoryReplay),
            )
          ) {
            pendingHistoryReplay.add(sid)
            return
          }
          if (
            trailingUsers.every((msg) => Boolean(msg.metadata && (msg.metadata as Record<string, unknown>).agySync))
          ) {
            pendingIosSync.add(sid)
            return
          }
          if (
            trailingUsers.every((msg) => {
              const meta = msg.metadata as Record<string, unknown> | undefined
              if (meta?.agySteered) return true
              const textParts = Array.isArray(msg.content)
                ? msg.content
                    .filter((p): p is { type: "text"; text: string } => Boolean(p && p.type === "text" && typeof p.text === "string"))
                    .map((p) => p.text)
                    .join("\n\n")
                : typeof msg.content === "string"
                  ? msg.content
                  : ""
              return consumeSteeredText(sid, textParts)
            })
          ) {
            pendingSteered.add(sid)
          }
        },
        { providerID },
      )
      cleanups.push(() => contextHook.dispose())

      const requestHook = await ctx.session.hook(
        "model.request",
        (event) => {
          if (String(event.model.providerID) !== AGY_PROVIDER_ID) return
          const sid = String(event.sessionID)
          event.headers["x-agy-session"] = sid
          event.headers["x-agy-kind"] = event.kind
          event.headers["x-agy-workspace"] = defaultDir
          if (event.agent) {
            event.headers["x-agy-agent"] = String(event.agent)
          }
          if (event.model.variant) {
            event.headers["x-agy-mode-variant"] = String(event.model.variant)
          }
          if (event.kind === "primary") {
            if (pendingHistoryReplay.delete(sid)) {
              event.headers["x-agy-replay"] = "1"
            } else if (pendingIosSync.delete(sid)) {
              event.headers["x-agy-sync"] = "1"
            } else if (pendingSteered.delete(sid)) {
              event.headers["x-agy-steered"] = "1"
            }
          }
        },
        { providerID },
      )
      cleanups.push(() => requestHook.dispose())

      const titleHook = await ctx.session.hook(
        "title",
        (event) => {
          if (event.result) return
          const bound = sessionMap.getBySession(String(event.sessionID))
          if (bound?.title && (bound.titleLocked || !isPlaceholderSessionTitle(bound.title))) {
            event.result = bound.title
          }
        },
        { providerID },
      )
      cleanups.push(() => titleHook.dispose())

      const compactionHook = await ctx.session.hook(
        "compaction",
        async (event) => {
          if (String(event.model.providerID) !== AGY_PROVIDER_ID || event.result) return
          const sid = String(event.sessionID)
          const modelId = String(event.model.id || AGY_DEFAULT_MODEL_ID)
          try {
            const result = await traffic.runWithSession(sid, () =>
              buildReadOnlyCompactionResult({
                client,
                sessionMap,
                sessionID: sid,
                modelId,
                onContextMeterObserved: ({ modelId: observedId, maxTokens }) => {
                  syncObservedContextLimit(observedId, maxTokens)
                },
              }),
            )
            event.result = result as never
          } catch (err) {
            console.warn(
              `[agy.tui.server] read-only compaction sync failed: ${err instanceof Error ? err.message : String(err)}`,
            )
            event.result = {
              summary:
                "Context compaction is managed natively by Antigravity (agy). Run `/agy:compact` to request compaction explicitly.",
            } as never
          }
        },
        { providerID },
      )
      cleanups.push(() => compactionHook.dispose())

      // ---------- 3. Server slash commands (`/agy:<cmd>`, `/agy:proceed`) ----------
      const commandReg = await ctx.command.transform((editor) => {
        const seen = new Set<string>()
        const agyCommands =
          gatewaySlashCommands.length > 0
            ? gatewaySlashCommands.map((c) => ({
                name: c.name,
                description: c.description || c.title || `Run /${c.name} on agy`,
              }))
            : FALLBACK_SLASH_COMMANDS

        for (const cmd of agyCommands) {
          const cleanName = cmd.name.replace(/^\/+/, "").trim()
          if (!cleanName || cleanName === "proceed") continue
          const fullName = `agy:${cleanName}`
          if (seen.has(fullName)) continue
          seen.add(fullName)
          editor.add({
            name: fullName,
            description: cmd.description || `Run /${cleanName} on Antigravity (agy)`,
            execute: async ({ sessionID, prompt, delivery }) => {
              const sessionInfo = await ctx.session.get({ sessionID }).catch(() => undefined)
              const selectedModel = (sessionInfo as { model?: { providerID?: string } } | undefined)?.model
              if (selectedModel?.providerID && selectedModel.providerID !== AGY_PROVIDER_ID) {
                throw new Error(
                  `Command /${fullName} requires a agy/* model. Switch with /models or open a session via /agy first.`,
                )
              }
              const args = extractCommandArgs(prompt.text, fullName, cleanName)
              const forwardText = args ? `/${cleanName} ${args}` : `/${cleanName}`
              await ctx.session.prompt({
                sessionID,
                text: forwardText,
                delivery,
              })
            },
          })
        }

        editor.add({
          name: "agy:proceed",
          description: "Proceed with a paused agy implementation plan on the bound session",
          execute: async ({ sessionID }) => {
            const sid = String(sessionID)
            const bound = sessionMap.getBySession(sid)
            if (!bound?.cascadeId) {
              throw new Error("This OpenCode session is not bound to an Antigravity (agy) session yet.")
            }
            const restoreMode = bound.nonPlanMode && bound.nonPlanMode !== "plan" ? bound.nonPlanMode : "default"
            await client.proceedPlan({ cascadeId: bound.cascadeId, restoreMode })
            sessionMap.update(sid, { mode: restoreMode })
            emitSessionBound(sid)
            // Keep OpenCode's agent/variant 1-to-1 with the restored execution mode
            await ctx.session.switchAgent({ sessionID, agent: "build" as never }).catch(() => {})
            const sessionInfo = await ctx.session.get({ sessionID }).catch(() => undefined)
            const curModel = (sessionInfo as { model?: { providerID?: string; id?: string } } | undefined)?.model
            if (curModel?.providerID === AGY_PROVIDER_ID) {
              await ctx.session
                .switchModel({
                  sessionID,
                  model: {
                    providerID: AGY_PROVIDER_ID,
                    id: curModel.id || AGY_DEFAULT_MODEL_ID,
                    ...(restoreMode !== "default" ? { variant: restoreMode } : {}),
                  } as never,
                })
                .catch(() => {})
            }
            await ctx.session.synthetic({
              sessionID,
              text: "[Proceeding with agy plan]",
              description: "Streaming agy plan execution",
              metadata: { agySync: true },
              resume: true,
            })
          },
        })
      })
      cleanups.push(() => {
        commandTransformReady = false
        return commandReg.dispose()
      })
      commandTransformReady = true

      // Dynamically reload OpenCode `/agy:*` commands whenever `agy acp` emits live
      // `available_commands_update` (built-in commands + all installed user skills).
      const syncLiveSlashCommands = (cmds: SlashCommand[]) => {
        if (!Array.isArray(cmds) || cmds.length === 0) return
        gatewaySlashCommands = cmds
        if (!commandTransformReady) return
        if (commandReloadInFlight) {
          commandReloadQueued = true
          return
        }
        commandReloadInFlight = true
        void ctx.command
          .reload()
          .catch(() => {})
          .finally(() => {
            commandReloadInFlight = false
            if (commandReloadQueued) {
              commandReloadQueued = false
              void ctx.command.reload().catch(() => {})
            }
          })
      }

      if (typeof client.onCommandsChanged === "function") {
        const unsubCommands = client.onCommandsChanged((cmds) => {
          syncLiveSlashCommands(cmds)
        })
        cleanups.push(unsubCommands)
      }

      if (typeof client.onSkipPermissionsChanged === "function") {
        const unsubSkipPerms = client.onSkipPermissionsChanged((ev) => {
          void client
            .getStatus()
            .then(sanitizeStatusForRpc)
            .then((st) => registration?.events.emit("gateway.status", st as unknown as Record<string, unknown>))
            .catch(() => {})
          void registration?.events
            .emit("session.bound", { skipPermissions: ev.skipPermissions } as Record<string, unknown>)
            .catch(() => {})
        })
        cleanups.push(unsubSkipPerms)
      }

      // ---------- 4. Server <-> TUI RPC contract ----------
      registration = await ctx.rpc.register(AgyRpc, {
        async status(_input, rpcCtx) {
          try {
            const st = await client.getStatus()
            const out = sanitizeStatusForRpc(st)
            void registration?.events
              .emit("gateway.status", out as unknown as Record<string, unknown>)
              .catch(() => {})
            return out
          } catch (err) {
            const mapped = mapGatewayError(err)
            if (mapped.type === "gateway_offline") {
              const offline = {
                connected: false,
                status: "offline",
                upstreamHealthy: false,
                summary: {
                  runningCount: 0,
                  actionCount: 0,
                  unreadCount: 0,
                  errorCount: 0,
                  queuedCount: 0,
                  totalActive: 0,
                },
                error: mapped.message,
              }
              void registration?.events.emit("gateway.status", offline).catch(() => {})
              return offline
            }
            return rpcCtx.error(mapped.type, mapped.message, mapped.data)
          }
        },

        async sessionsList(input, rpcCtx) {
          const req = (input || {}) as {
            workspaceDir?: string
            includeArchived?: boolean
            query?: string
            scope?: "cwd" | "all"
          }
          try {
            const workspaceDir = resolveDir(req.workspaceDir)
            const sessions = await client.listSessions({ includeArchived: Boolean(req.includeArchived) })
            for (const s of sessions) {
              if (s.trajectoryId) trajectoryIdByCascade.set(s.cascadeId, s.trajectoryId)
            }
            return {
              workspaceDir,
              sessions: filterAndSortSessions(sessions, workspaceDir, {
                scope: req.scope ?? "all",
                query: req.query ?? "",
              }),
            }
          } catch (err) {
            const mapped = mapGatewayError(err)
            return rpcCtx.error(mapped.type, mapped.message, mapped.data)
          }
        },

        async submitInteraction(input, rpcCtx) {
          const req = input as {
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
            questionResponses?: Array<{
              selectedOptionIds: string[]
              writeInResponse: string
              skipped: boolean
            }>
          }
          try {
            const persistRule = req.persistAllowRule?.trim()
            if (persistRule) {
              if (!isValidAgyPermissionRule(persistRule)) {
                return rpcCtx.error(
                  "invalid_input",
                  `Invalid permission rule "${persistRule}"`,
                  { code: "invalid_input" },
                )
              }
              persistAgyPermissionAllowRule(persistRule)
            }
            if (req.dangerouslySkipPermissions === true && typeof client.enableDangerouslySkipPermissionsNow === "function") {
              await client.enableDangerouslySkipPermissionsNow({
                cascadeId: req.cascadeId,
                optionId: req.optionId ?? "",
                scope: req.scope ?? 1,
              })
              return { ok: true }
            }
            const trajectoryId =
              req.trajectoryId ||
              trajectoryIdByCascade.get(req.cascadeId) ||
              ""
            await client.submitInteraction({
              cascadeId: req.cascadeId,
              trajectoryId,
              stepIndex: req.stepIndex,
              substepIndex: req.substepIndex ?? 0,
              type: req.type,
              optionId: req.optionId ?? "",
              allow: req.allow ?? false,
              scope: req.scope ?? 0,
              target: req.target ?? "",
              writeInResponse: req.writeInResponse ?? "",
              skipped: req.skipped ?? false,
              questionResponses: req.questionResponses,
              source: "opencode-agy-plugin",
            })
            if (req.dangerouslySkipPermissions === true) {
              client.scheduleDangerouslySkipPermissions?.(true)
            } else if (persistRule) {
              client.scheduleSettingsReload?.()
            }
            return { ok: true }
          } catch (err) {
            const mapped = mapGatewayError(err)
            return rpcCtx.error(mapped.type, mapped.message, mapped.data)
          }
        },

        async proceed(input, rpcCtx) {
          const req = input as {
            cascadeId: string
            proceedArtifactUri?: string
            model?: string
          }
          try {
            const res = await client.proceedPlan({
              cascadeId: req.cascadeId,
              proceedArtifactUri: req.proceedArtifactUri,
              model: req.model,
            })
            return {
              cascadeId: res.cascadeId,
              proceedArtifactUri: res.proceedArtifactUri,
            }
          } catch (err) {
            const mapped = mapGatewayError(err)
            return rpcCtx.error(mapped.type, mapped.message, mapped.data)
          }
        },

        async stop(input, rpcCtx) {
          const req = input as { cascadeId: string }
          try {
            const res = await client.stopCascade(req.cascadeId)
            return {
              cascadeId: req.cascadeId,
              stoppedConversationIds: res.stoppedConversationIds,
              isBusy: Boolean(res.state?.isBusy),
              resolvedStatus: res.state?.resolvedStatus ?? "IDLE",
            }
          } catch (err) {
            const mapped = mapGatewayError(err)
            return rpcCtx.error(mapped.type, mapped.message, mapped.data)
          }
        },

        async sessionDelete(input, rpcCtx) {
          const req = input as { cascadeId: string }
          try {
            const res = await client.deleteSession(req.cascadeId)
            trajectoryIdByCascade.delete(req.cascadeId)
            sessionMap.unbindCascade(req.cascadeId)
            return res
          } catch (err) {
            const mapped = mapGatewayError(err)
            return rpcCtx.error(mapped.type, mapped.message, mapped.data)
          }
        },

        async modelsList(input, rpcCtx) {
          const req = (input || {}) as { force?: boolean }
          try {
            const res = await client.getModels({ force: Boolean(req.force) })
            const out: {
              models: Array<{
                id: string
                name: string
                provider?: string
                supportsImages: boolean
                thinking: boolean
                tag?: string
                maxTokens?: number
              }>
              defaults: Record<string, string>
              desktopActiveModel?: string
              desktopActiveModelName?: string
            } = {
              models: res.models.map((m) => {
                const item: {
                  id: string
                  name: string
                  provider?: string
                  supportsImages: boolean
                  thinking: boolean
                  tag?: string
                  maxTokens?: number
                } = {
                  id: m.id,
                  name: m.name,
                  supportsImages: m.supportsImages,
                  thinking: m.thinking,
                }
                if (m.provider) item.provider = m.provider
                if (m.tag) item.tag = m.tag
                if (typeof m.maxTokens === "number") item.maxTokens = m.maxTokens
                return item
              }),
              defaults: res.defaults,
            }
            if (res.desktopActiveModel) out.desktopActiveModel = res.desktopActiveModel
            if (res.desktopActiveModelName) out.desktopActiveModelName = res.desktopActiveModelName
            return out
          } catch (err) {
            const mapped = mapGatewayError(err)
            return rpcCtx.error(mapped.type, mapped.message, mapped.data)
          }
        },

        async slashCommandsList(input, rpcCtx) {
          const req = (input || {}) as { force?: boolean }
          try {
            const cmds = await client.getSlashCommands({ force: Boolean(req.force) })
            return {
              commands: cmds.map((c) => ({
                name: c.name,
                title: c.title,
                description: c.description,
                kind: c.kind,
              })),
            }
          } catch (err) {
            const mapped = mapGatewayError(err)
            return rpcCtx.error(mapped.type, mapped.message, mapped.data)
          }
        },

        async sessionAttachNative(input, rpcCtx) {
          const req = (input || {}) as {
            cascadeId?: string
            workspaceDir?: string
            model?: string
          }
          try {
            const targetDir = resolveDir(req.workspaceDir)
            const modelId = req.model?.trim() || AGY_DEFAULT_MODEL_ID
            const cascadeId = req.cascadeId?.trim() || ""

            if (!cascadeId) {
              const created = await ctx.session.create({
                model: { providerID: AGY_PROVIDER_ID, id: modelId } as never,
                location: { directory: targetDir },
              })
              const out: RpcAttachNativeResponse = {
                sessionID: String(created.id),
                created: true,
              }
              return out
            }

            // Reuse existing OpenCode session if already bound & still alive
            const existing = sessionMap.getByCascade(cascadeId)
            if (existing) {
              const existingSession = await ctx.session
                .get({ sessionID: existing.sessionID as never })
                .catch(() => undefined)
              if (existingSession) {
                const currentModel = (existingSession as { model?: { providerID?: string } }).model
                if (currentModel?.providerID !== AGY_PROVIDER_ID) {
                  await ctx.session
                    .switchModel({
                      sessionID: existing.sessionID as never,
                      model: { providerID: AGY_PROVIDER_ID, id: modelId } as never,
                    })
                    .catch(() => {})
                }
                const liveTitle =
                  typeof (existingSession as { title?: unknown }).title === "string"
                    ? (existingSession as { title: string }).title.trim()
                    : ""
                if (liveTitle && liveTitle !== existing.title && !isPlaceholderSessionTitle(liveTitle)) {
                  sessionMap.update(existing.sessionID, { title: liveTitle, titleLocked: true })
                }
                const out: RpcAttachNativeResponse = {
                  sessionID: existing.sessionID,
                  cascadeId,
                  created: false,
                }
                const effectiveTitle = liveTitle || existing.title
                if (effectiveTitle) out.title = effectiveTitle
                if (typeof existing.lastStepCount === "number") out.stepCount = existing.lastStepCount
                return out
              }
              sessionMap.unbind(existing.sessionID)
            }

            // Fetch live session details so the native session gets the real title & live status
            const snap = await client.getMessages(cascadeId, {
              limit: 20,
              cwd: targetDir,
            })
            if (snap.trajectoryId) trajectoryIdByCascade.set(cascadeId, snap.trajectoryId)
            const attachMaxTokens =
              typeof snap.contextMeter?.maxTokens === "number" && snap.contextMeter.maxTokens > 0
                ? snap.contextMeter.maxTokens
                : 0
            if (attachMaxTokens > 0) {
              syncObservedContextLimit(modelId, attachMaxTokens)
              if (snap.currentModelId) syncObservedContextLimit(snap.currentModelId, attachMaxTokens)
            }

            const acpTitle =
              snap.title && snap.title !== "(untitled)" && snap.title !== "Untitled"
                ? snap.title.trim()
                : undefined
            const title = acpTitle || `agy ${cascadeId.slice(0, 8)}`
            const attachMode = normalizeAcpMode(snap.currentModeId)
            const created = await ctx.session.create({
              title,
              model: {
                providerID: AGY_PROVIDER_ID,
                id: modelId,
                ...(attachMode === "accept-edits" || attachMode === "auto" ? { variant: attachMode } : {}),
              } as never,
              location: { directory: targetDir },
              metadata: { agySessionId: cascadeId },
            })
            const sessionID = String(created.id)
            if (attachMode === "plan") {
              await ctx.session.switchAgent({ sessionID: created.id, agent: "plan" as never }).catch(() => {})
            }
            sessionMap.bind(sessionID, {
              cascadeId,
              trajectoryId: snap.trajectoryId || "",
              workspaceDir: targetDir,
              title,
              ...(acpTitle ? { acpTitle } : {}),
              ...(snap.currentModeId ? { mode: snap.currentModeId } : {}),
              ...(snap.currentModeId && snap.currentModeId !== "plan" ? { nonPlanMode: snap.currentModeId } : {}),
              lastStepCount: snap.totalSteps,
              lastMessageCount: snap.totalMessages,
            })
            emitSessionBound(sessionID)

            // If cascade is currently running or awaiting approval, stream it right into OpenCode!
            if (snap.isBusy || snap.pendingInteraction) {
              void ctx.session
                .synthetic({
                  sessionID: sessionID as never,
                  text: "[Attached live Antigravity session]",
                  description: `Streaming live agy cascade ${cascadeId.slice(0, 8)}`,
                  metadata: { agySync: true },
                  resume: true,
                })
                .catch(() => {})
            } else if (snap.messages.length > 0) {
              // Option A fallback: zero-LLM read-only recap of prior turns + Context meter hydration.
              void ctx.session
                .synthetic({
                  sessionID: sessionID as never,
                  text: "[Attached Antigravity session history]",
                  description: `Loaded ${snap.totalMessages || snap.messages.length} prior messages from agy`,
                  metadata: { agyHistoryReplay: true },
                  resume: true,
                })
                .catch(() => {})
            }

            const out: RpcAttachNativeResponse = {
              sessionID,
              cascadeId,
              created: true,
              title,
              resolvedStatus: snap.resolvedStatus,
              stepCount: snap.totalSteps,
            }
            return out
          } catch (err) {
            const mapped = mapGatewayError(err)
            return rpcCtx.error(mapped.type, mapped.message, mapped.data)
          }
        },

        async sessionHistoryPrepare(input, rpcCtx) {
          const req = (input || {}) as {
            cascadeId: string
            workspaceDir?: string
            model?: string
            limit?: number
          }
          try {
            const cascadeId = req.cascadeId.trim()
            if (!cascadeId) {
              return rpcCtx.error("invalid_input", "cascadeId is required", { code: "invalid_input" })
            }
            const targetDir = resolveDir(req.workspaceDir)
            const modelId = req.model?.trim() || AGY_DEFAULT_MODEL_ID

            // Reuse existing live OpenCode session if already bound
            const existing = sessionMap.getByCascade(cascadeId)
            if (existing) {
              const existingSession = await ctx.session
                .get({ sessionID: existing.sessionID as never })
                .catch(() => undefined)
              if (existingSession) {
                const currentModel = (existingSession as { model?: { providerID?: string } }).model
                if (currentModel?.providerID !== AGY_PROVIDER_ID) {
                  await ctx.session
                    .switchModel({
                      sessionID: existing.sessionID as never,
                      model: { providerID: AGY_PROVIDER_ID, id: modelId } as never,
                    })
                    .catch(() => {})
                }
                const liveTitle =
                  typeof (existingSession as { title?: unknown }).title === "string"
                    ? (existingSession as { title: string }).title.trim()
                    : ""
                if (liveTitle && liveTitle !== existing.title && !isPlaceholderSessionTitle(liveTitle)) {
                  sessionMap.update(existing.sessionID, { title: liveTitle, titleLocked: true })
                }
                const out: RpcHistoryPrepareResponse = {
                  cascadeId,
                  existingSessionID: existing.sessionID,
                  workspaceDir: targetDir,
                  title: liveTitle || existing.title || `agy ${cascadeId.slice(0, 8)}`,
                  mode: normalizeAcpMode(existing.mode) || "default",
                  modelId,
                  resolvedStatus: "IDLE",
                  totalSteps: existing.lastStepCount ?? 0,
                  totalMessages: existing.lastMessageCount ?? 0,
                  isBusy: false,
                  hasPendingInteraction: false,
                  messages: [],
                }
                return out
              }
              sessionMap.unbind(existing.sessionID)
            }

            const limit = typeof req.limit === "number" && req.limit > 0 ? Math.min(200, Math.round(req.limit)) : 100
            const snap = await client.getMessages(cascadeId, { limit, cwd: targetDir })
            if (snap.trajectoryId) trajectoryIdByCascade.set(cascadeId, snap.trajectoryId)

            const attachMaxTokens =
              typeof snap.contextMeter?.maxTokens === "number" && snap.contextMeter.maxTokens > 0
                ? snap.contextMeter.maxTokens
                : 0
            if (attachMaxTokens > 0) {
              syncObservedContextLimit(modelId, attachMaxTokens)
              if (snap.currentModelId) syncObservedContextLimit(snap.currentModelId, attachMaxTokens)
            }

            const title =
              snap.title && snap.title !== "(untitled)" && snap.title !== "Untitled"
                ? snap.title
                : `agy ${cascadeId.slice(0, 8)}`
            const mode = normalizeAcpMode(snap.currentModeId) || "default"
            const tokens = mapContextMeterToOpenCodeTokens(snap.contextMeter)

            const historyMessages: RpcHistoryMessage[] = []
            let toolSeq = 0
            for (const m of snap.messages || []) {
              if (m.type === "user") {
                const text = String(m.text || m.content || "").trim()
                if (text) historyMessages.push({ id: m.id, type: "user", text })
              } else if (m.type === "thinking") {
                const thinking = String(m.thinking || m.text || "").trim()
                if (thinking) historyMessages.push({ id: m.id, type: "thinking", thinking })
              } else if (m.type === "tools") {
                const tools: RpcHistoryToolItem[] = []
                if (Array.isArray(m.toolDetails) && m.toolDetails.length > 0) {
                  for (const rawDetail of m.toolDetails) {
                    const mapped = mapAgyToolDetail(rawDetail)
                    tools.push({
                      callId: `agy-hist-tool-${++toolSeq}`,
                      toolName: mapped.toolName,
                      title: mapped.title,
                      inputJson: JSON.stringify(mapped.input),
                      resultText: mapped.resultText,
                      ...(mapped.isError ? { isError: true } : {}),
                    })
                  }
                } else {
                  const summary = String(m.focusText || m.text || (m.toolNames || []).join(", ") || "tools")
                  tools.push({
                    callId: `agy-hist-tool-${++toolSeq}`,
                    toolName: "agy_tools",
                    title: summary.slice(0, 80),
                    inputJson: JSON.stringify({ tools: m.toolNames ?? [] }),
                    resultText: summary,
                  })
                }
                if (tools.length > 0) historyMessages.push({ id: m.id, type: "tools", tools })
              } else if (m.type === "step_plan" && Array.isArray(m.stepPlan?.items) && m.stepPlan.items.length > 0) {
                const summary = m.stepPlan.items
                  .map((i) => `[${i.status === "done" || i.status === "completed" ? "x" : i.status === "in_progress" ? "~" : " "}] ${i.text || i.title || ""}`)
                  .join("\n")
                historyMessages.push({ id: m.id, type: "step_plan", planSummary: summary })
              } else if (m.type === "error") {
                const text = String(m.text || "").trim()
                if (text) historyMessages.push({ id: m.id, type: "error", text })
              } else {
                const text = String(m.text || m.content || "").trim()
                const thinking = typeof m.thinking === "string" && m.thinking.trim() ? m.thinking.trim() : undefined
                if (text || thinking) {
                  historyMessages.push({
                    id: m.id,
                    type: "agent",
                    ...(text ? { text } : {}),
                    ...(thinking ? { thinking } : {}),
                  })
                }
              }
            }

            const out: RpcHistoryPrepareResponse = {
              cascadeId,
              workspaceDir: targetDir,
              title,
              mode,
              modelId,
              resolvedStatus: snap.resolvedStatus,
              totalSteps: snap.totalSteps,
              totalMessages: snap.totalMessages,
              isBusy: Boolean(snap.isBusy),
              hasPendingInteraction: Boolean(snap.pendingInteraction),
              ...(tokens ? { tokens } : {}),
              messages: historyMessages,
            }
            return out
          } catch (err) {
            const mapped = mapGatewayError(err)
            return rpcCtx.error(mapped.type, mapped.message, mapped.data)
          }
        },

        async sessionBindImported(input, rpcCtx) {
          const req = input as {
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
          }
          try {
            const sessionID = req.sessionID.trim()
            const cascadeId = req.cascadeId.trim()
            if (!sessionID || !cascadeId) {
              return rpcCtx.error("invalid_input", "sessionID and cascadeId are required", { code: "invalid_input" })
            }
            const targetDir = resolveDir(req.workspaceDir)
            const mode = normalizeAcpMode(req.mode) || "default"
            const snap = client.getCachedSnapshot(cascadeId)
            const acpTitle =
              snap?.title && snap.title !== "(untitled)" && snap.title !== "Untitled"
                ? snap.title.trim()
                : req.title?.trim() && !isPlaceholderSessionTitle(req.title)
                  ? req.title.trim()
                  : undefined
            const title = req.title?.trim() || acpTitle || `agy ${cascadeId.slice(0, 8)}`

            sessionMap.bind(sessionID, {
              cascadeId,
              trajectoryId: snap?.trajectoryId || trajectoryIdByCascade.get(cascadeId) || cascadeId,
              workspaceDir: targetDir,
              title,
              ...(acpTitle ? { acpTitle } : {}),
              mode,
              ...(mode !== "plan" ? { nonPlanMode: mode } : {}),
              ...(typeof req.lastStepCount === "number" ? { lastStepCount: req.lastStepCount } : {}),
              ...(typeof req.lastMessageCount === "number" ? { lastMessageCount: req.lastMessageCount } : {}),
            })
            emitSessionBound(sessionID)

            if (req.isBusy || req.hasPendingInteraction) {
              void ctx.session
                .synthetic({
                  sessionID: sessionID as never,
                  text: "[Attached live Antigravity session]",
                  description: `Streaming live agy cascade ${cascadeId.slice(0, 8)}`,
                  metadata: { agySync: true },
                  resume: true,
                })
                .catch(() => {})
            }

            const out: RpcBindImportedResponse = {
              sessionID,
              cascadeId,
              title,
              ...(req.resolvedStatus ? { resolvedStatus: req.resolvedStatus } : {}),
              ...(typeof req.lastStepCount === "number" ? { stepCount: req.lastStepCount } : {}),
            }
            return out
          } catch (err) {
            const mapped = mapGatewayError(err)
            return rpcCtx.error(mapped.type, mapped.message, mapped.data)
          }
        },

        async sessionForkCascade(input, rpcCtx) {
          const req = input as { cascadeId: string; workspaceDir?: string }
          try {
            const cascadeId = req.cascadeId.trim()
            if (!cascadeId) {
              return rpcCtx.error("invalid_input", "cascadeId is required", { code: "invalid_input" })
            }
            if (typeof client.forkSession !== "function") {
              return rpcCtx.error("gateway_error", "ACP client does not support session/fork", { code: "rpc_error" })
            }
            const targetDir = resolveDir(req.workspaceDir)
            const forked = await client.forkSession({ cascadeId, cwd: targetDir })
            const snap = client.getCachedSnapshot(forked.cascadeId)
            const out: { cascadeId: string; sourceCascadeId: string; title?: string; mode: string } = {
              cascadeId: forked.cascadeId,
              sourceCascadeId: forked.sourceCascadeId,
              mode: forked.mode || "default",
            }
            if (snap?.title && snap.title !== "Untitled" && snap.title !== "(untitled)") {
              out.title = snap.title
            }
            return out
          } catch (err) {
            const mapped = mapGatewayError(err)
            return rpcCtx.error(mapped.type, mapped.message, mapped.data)
          }
        },

        async thoughtLevelList(input, rpcCtx) {
          const req = (input || {}) as { sessionID?: string; cascadeId?: string }
          try {
            const sid = req.sessionID?.trim()
            const binding = sid ? sessionMap.getBySession(sid) : undefined
            const targetCascadeId = req.cascadeId?.trim() || binding?.cascadeId
            const info =
              typeof client.getThoughtLevelOptions === "function"
                ? client.getThoughtLevelOptions(targetCascadeId)
                : {
                    available: false,
                    currentValue: "",
                    options: [
                      { value: "low", name: "Low" },
                      { value: "medium", name: "Medium" },
                      { value: "high", name: "High" },
                      { value: "xhigh", name: "Extra" },
                    ],
                  }
            const currentValue =
              (sid ? pendingThoughtLevelBySession.get(sid) : undefined) ||
              info.currentValue ||
              binding?.thoughtLevel ||
              ""
            const out: {
              available: boolean
              currentValue: string
              options: Array<{ value: string; name: string; description?: string }>
              cascadeId?: string
            } = {
              available: info.available,
              currentValue,
              options: info.options.map((o) => ({
                value: o.value,
                name: o.name,
                ...(o.description ? { description: o.description } : {}),
              })),
            }
            if (targetCascadeId) out.cascadeId = targetCascadeId
            return out
          } catch (err) {
            const mapped = mapGatewayError(err)
            return rpcCtx.error(mapped.type, mapped.message, mapped.data)
          }
        },

        async thoughtLevelSet(input, rpcCtx) {
          const req = input as { sessionID?: string; cascadeId?: string; value: string }
          const value = String(req.value || "").trim()
          if (!value) {
            return rpcCtx.error("invalid_input", "Thought level value is required", { code: "invalid_input" })
          }
          try {
            const sid = req.sessionID?.trim()
            const binding = sid ? sessionMap.getBySession(sid) : undefined
            const targetCascadeId = req.cascadeId?.trim() || binding?.cascadeId

            if (targetCascadeId) {
              await client.setConfigOption(targetCascadeId, "thought_level", value)
              if (sid) {
                pendingThoughtLevelBySession.delete(sid)
                sessionMap.update(sid, { thoughtLevel: value })
                emitSessionBound(sid)
              }
              return { value, cascadeId: targetCascadeId, applied: true }
            }

            if (sid) {
              pendingThoughtLevelBySession.set(sid, value)
              emitSessionBound(sid)
            }
            return { value, applied: false }
          } catch (err) {
            const mapped = mapGatewayError(err)
            return rpcCtx.error(mapped.type, mapped.message, mapped.data)
          }
        },

        async permissionsList(_input, rpcCtx) {
          try {
            return listAgyPermissionRules()
          } catch (err) {
            return rpcCtx.error(
              "gateway_error",
              err instanceof Error ? err.message : String(err),
              { code: "gateway_error" },
            )
          }
        },

        async permissionRemove(input, rpcCtx) {
          const req = input as { bucket: AgyPermissionBucket; rule: string }
          try {
            const res = removeAgyPermissionRule(req.bucket, req.rule)
            if (res.removed) {
              client.scheduleSettingsReload?.()
            }
            return res
          } catch (err) {
            return rpcCtx.error(
              "invalid_input",
              err instanceof Error ? err.message : String(err),
              { code: "invalid_input" },
            )
          }
        },

        async authLogin(input, rpcCtx) {
          const req = input as { methodId: string; apiKey?: string }
          try {
            if (typeof client.authenticate !== "function") {
              return rpcCtx.error("gateway_error", "ACP client does not support authenticate", { code: "rpc_error" })
            }
            const res = await client.authenticate({
              methodId: req.methodId,
              ...(req.apiKey ? { apiKey: req.apiKey } : {}),
            })
            const st = await client.getStatus().then(sanitizeStatusForRpc).catch(() => null)
            if (st) {
              void registration?.events
                .emit("gateway.status", st as unknown as Record<string, unknown>)
                .catch(() => {})
            }
            return { ok: Boolean(res.ok), methodId: res.methodId }
          } catch (err) {
            const mapped = mapGatewayError(err)
            return rpcCtx.error(mapped.type, mapped.message, mapped.data)
          }
        },

        async authLogout(_input, rpcCtx) {
          try {
            if (typeof client.logout !== "function") {
              return rpcCtx.error("gateway_error", "ACP client does not support logout", { code: "rpc_error" })
            }
            const res = await client.logout()
            const st = await client.getStatus().then(sanitizeStatusForRpc).catch(() => null)
            if (st) {
              void registration?.events
                .emit("gateway.status", st as unknown as Record<string, unknown>)
                .catch(() => {})
            }
            return { ok: Boolean(res.ok) }
          } catch (err) {
            const mapped = mapGatewayError(err)
            return rpcCtx.error(mapped.type, mapped.message, mapped.data)
          }
        },

        async artifactsList(input, rpcCtx) {
          const req = (input || {}) as { sessionID?: string; cascadeId?: string }
          try {
            const sid = req.sessionID?.trim()
            const binding = sid ? sessionMap.getBySession(sid) : undefined
            const targetCascadeId = req.cascadeId?.trim() || binding?.cascadeId
            if (!targetCascadeId) {
              return { artifacts: [] }
            }
            return listSessionArtifacts(targetCascadeId)
          } catch (err) {
            return rpcCtx.error(
              "invalid_input",
              err instanceof Error ? err.message : String(err),
              { code: "invalid_input" },
            )
          }
        },

        async artifactRead(input, rpcCtx) {
          const req = input as { sessionID?: string; cascadeId?: string; name: string }
          try {
            const sid = req.sessionID?.trim()
            const binding = sid ? sessionMap.getBySession(sid) : undefined
            const targetCascadeId = req.cascadeId?.trim() || binding?.cascadeId
            if (!targetCascadeId) {
              return rpcCtx.error("not_found", "No Antigravity conversation is bound to this session", {
                code: "not_found",
              })
            }
            return readSessionArtifact(targetCascadeId, req.name)
          } catch (err) {
            const msg = err instanceof Error ? err.message : String(err)
            const isNotFound = /not found/i.test(msg)
            return rpcCtx.error(isNotFound ? "not_found" : "invalid_input", msg, {
              code: isNotFound ? "not_found" : "invalid_input",
            })
          }
        },

        async sessionBindingGet(input) {
          const req = (input || {}) as { sessionID?: string }
          return getSessionBindingState(req.sessionID)
        },

        async skipPermissionsSet(input, rpcCtx) {
          const req = input as { enabled: boolean }
          try {
            const res = await client.setDangerouslySkipPermissions(Boolean(req.enabled))
            const st = await client.getStatus().then(sanitizeStatusForRpc).catch(() => null)
            if (st) {
              void registration?.events
                .emit("gateway.status", st as unknown as Record<string, unknown>)
                .catch(() => {})
            }
            void registration?.events
              .emit("session.bound", { skipPermissions: res.skipPermissions } as Record<string, unknown>)
              .catch(() => {})
            return res
          } catch (err) {
            const mapped = mapGatewayError(err)
            return rpcCtx.error(mapped.type, mapped.message, mapped.data)
          }
        },

        async modesList(input, rpcCtx) {
          const req = (input || {}) as { sessionID?: string; cascadeId?: string }
          try {
            const modes = await client.getModes()
            const sid = req.sessionID?.trim()
            const binding = sid ? sessionMap.getBySession(sid) : undefined
            const targetCascadeId = req.cascadeId?.trim() || binding?.cascadeId
            const liveMode = targetCascadeId ? client.getCachedSnapshot(targetCascadeId)?.currentModeId : undefined
            const currentModeId =
              (sid ? pendingModeBySession.get(sid) : undefined) || liveMode || binding?.mode || "default"
            const out: {
              modes: Array<{ id: string; name: string; description: string }>
              currentModeId: string
              cascadeId?: string
            } = {
              modes: modes.map((m) => ({
                id: m.id,
                name: m.name,
                description: m.description,
              })),
              currentModeId,
            }
            if (targetCascadeId) out.cascadeId = targetCascadeId
            return out
          } catch (err) {
            const mapped = mapGatewayError(err)
            return rpcCtx.error(mapped.type, mapped.message, mapped.data)
          }
        },

        async modeSet(input, rpcCtx) {
          const req = input as { sessionID?: string; cascadeId?: string; modeId: string }
          const modeId = normalizeAcpMode(req.modeId)
          if (!modeId) {
            return rpcCtx.error(
              "invalid_input",
              `Invalid mode "${req.modeId}" (expected one of: ${VALID_ACP_MODES.join(", ")})`,
              { code: "invalid_input" },
            )
          }
          try {
            const sid = req.sessionID?.trim()
            const binding = sid ? sessionMap.getBySession(sid) : undefined
            const targetCascadeId = req.cascadeId?.trim() || binding?.cascadeId

            if (targetCascadeId) {
              await client.setMode(targetCascadeId, modeId)
              if (sid) {
                pendingModeBySession.delete(sid)
                sessionMap.update(sid, {
                  mode: modeId,
                  ...(modeId !== "plan" ? { nonPlanMode: modeId } : {}),
                })
                emitSessionBound(sid)
              }
              return { modeId, cascadeId: targetCascadeId, applied: true }
            }

            if (sid) {
              pendingModeBySession.set(sid, modeId)
              emitSessionBound(sid)
            }
            return { modeId, applied: false }
          } catch (err) {
            const mapped = mapGatewayError(err)
            return rpcCtx.error(mapped.type, mapped.message, mapped.data)
          }
        },

        async trafficList(input) {
          const req = (input || {}) as {
            sessionID?: string
            cascadeId?: string
            sinceSeq?: number
            limit?: number
            includeNoise?: boolean
            layer?: "all" | "acp" | "aisdk"
          }
          const boundCascadeId =
            req.cascadeId?.trim() ||
            (req.sessionID ? sessionMap.getBySession(req.sessionID)?.cascadeId : undefined)
          const entries = traffic.list({
            sessionID: req.sessionID,
            cascadeId: boundCascadeId,
            sinceSeq: req.sinceSeq,
            limit: req.limit,
            includeNoise: req.includeNoise,
            layer: req.layer,
          })
          const out: RpcTrafficListResponse = {
            entries,
            totalBuffered: traffic.totalBuffered(),
          }
          if (boundCascadeId) out.boundCascadeId = boundCascadeId
          return out
        },

        async trafficSubscribe(input) {
          const req = input as { clientId: string }
          return traffic.subscribe(req.clientId)
        },

        async trafficUnsubscribe(input) {
          const req = input as { clientId: string }
          return traffic.unsubscribe(req.clientId)
        },

        async trafficClear(input) {
          const req = (input || {}) as { sessionID?: string; cascadeId?: string }
          const boundCascadeId =
            req.cascadeId?.trim() ||
            (req.sessionID ? sessionMap.getBySession(req.sessionID)?.cascadeId : undefined)
          const cleared = traffic.clear({
            sessionID: req.sessionID,
            cascadeId: boundCascadeId,
          })
          const eventPayload: Record<string, string> = {}
          if (req.sessionID) eventPayload.sessionID = req.sessionID
          if (boundCascadeId) eventPayload.cascadeId = boundCascadeId
          void registration?.events.emit("traffic.cleared", eventPayload).catch(() => {})
          return { cleared }
        },

        async usageGet(input, rpcCtx) {
          const req = (input || {}) as { force?: boolean }
          try {
            const usage = await client.getUsage({ force: Boolean(req.force) })
            const out = sanitizeUsageForRpc(usage)
            if (!out.cached) {
              void registration?.events
                .emit("usage.updated", out as unknown as Record<string, unknown>)
                .catch(() => {})
            }
            return out
          } catch (err) {
            const mapped = mapGatewayError(err)
            return rpcCtx.error(mapped.type, mapped.message, mapped.data)
          }
        },

        async pendingInteractionGet(input) {
          const req = input as { sessionID: string }
          const sid = req.sessionID.trim()
          const cached = activePendingBySession.get(sid)
          if (cached) return cached

          const binding = sessionMap.getBySession(sid)
          if (!binding?.cascadeId) {
            return { sessionID: sid }
          }

          const out: RpcPendingInteractionState = {
            sessionID: sid,
            cascadeId: binding.cascadeId,
          }
          try {
            const snap = await client.getMessages(binding.cascadeId, {
              limit: 1,
            })
            if (snap.trajectoryId) trajectoryIdByCascade.set(binding.cascadeId, snap.trajectoryId)
            if (snap.pendingInteraction) {
              out.interaction = sanitizeInteractionForRpc(snap.pendingInteraction)
            } else if (snap.canProceed && snap.proceedArtifactUri) {
              out.proceedArtifactUri = snap.proceedArtifactUri
            }
          } catch {
            // ACP server may not be started yet; return bound session ID without failing UI slot mount.
          }
          return out
        },
      })

      return () => cleanup()
    } catch (err) {
      await cleanup({ setupFailed: true })
      throw err
    }
  },
})
