import { Model, Plugin, Provider, type Plugin as PluginAPI } from "@opencode/plugin"
import { GatewayError, canonicalizePath, type GatewayModel, type SlashCommand } from "@mgy-toolkit/gateway-client"
import {
  WatcherManager,
  createMgyServerClient,
  filterAndSortSessions,
  sanitizeSnapshotForRpc,
  sanitizeStatusForRpc,
  type WatcherEventsSink,
} from "./gateway.ts"
import {
  handleMgyInteraction,
  handleMgyProceed,
  hasOpenCodeWildcardAllow,
  type OpenCodeInteractionHost,
} from "./interactions.ts"
import {
  MGY_AISDK_PACKAGE,
  MGY_AISDK_PACKAGE_NAME,
  MGY_DEFAULT_MODEL_ID,
  MGY_PROVIDER_ID,
  createMgyProviderSdk,
} from "./provider.ts"
import { MgyRpc, type RpcAttachNativeResponse, type RpcAutoApproveState, type RpcTrafficListResponse } from "./rpc.ts"
import { SessionMap } from "./session-map.ts"
import { TrafficStore } from "./traffic.ts"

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
        permissions?: ReadonlyArray<{ action?: string; resource?: string; effect?: string }>
      }
      return {
        agent: typeof rec.agent === "string" ? rec.agent : undefined,
        permissions: Array.isArray(rec.permissions) ? rec.permissions : undefined,
      }
    },
  }
}

function buildProviderModels(
  providerID: ReturnType<typeof Provider.ID.make>,
  gatewayModels: GatewayModel[],
  desktopActiveModelName?: string | null,
) {
  const defaultName = desktopActiveModelName
    ? `Antigravity (default · ${desktopActiveModelName})`
    : "Antigravity (default)"

  const defaultModel = {
    ...Model.Info.default(providerID, Model.ID.make(MGY_DEFAULT_MODEL_ID)),
    name: defaultName,
    capabilities: { tools: false, input: ["text", "image"], output: ["text"] },
    limit: { context: 200_000, output: 32_000 },
  }

  const seen = new Set<string>([MGY_DEFAULT_MODEL_ID])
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
        input: m.supportsImages ? ["text", "image"] : ["text"],
        output: ["text"],
      },
      limit: {
        context: typeof m.maxTokens === "number" && m.maxTokens > 0 ? m.maxTokens : 200_000,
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
 * Server-side OpenCode V2 plugin for Multigravity (`mgy`).
 *
 * Registers:
 * 1. The in-process `mgy` AI SDK v3 agent-delegation provider (`mgy/default` + live gateway models)
 *    so OpenCode's 100% native built-in session TUI drives real upstream `agy` cascades.
 * 2. Native OpenCode `question` UI routing for `mgy` approvals/questions/plan proceed,
 *    plus per-session & global auto-approve permission controls.
 * 3. Slash commands (`/mgy:plan`, `/mgy:boost`, `/mgy:auto`, `/mgy:proceed`, etc.).
 * 4. Full RPC bridge powering both the `/mgy` native session picker and the `/mgy-board` dashboard.
 *
 * All workspace identity comes from explicit RPC `workspaceDir` or `ctx.location.directory`
 * (never `process.cwd()`).
 */
export default Plugin.define({
  id: "mgy.tui.server",
  async setup(ctx) {
    const configuredGatewayUrl =
      typeof ctx.options?.gatewayUrl === "string" && ctx.options.gatewayUrl.trim()
        ? ctx.options.gatewayUrl.trim()
        : undefined
    const configuredSessionMapPath =
      typeof ctx.options?.sessionMapPath === "string" && ctx.options.sessionMapPath.trim()
        ? ctx.options.sessionMapPath.trim()
        : undefined

    const defaultDir = canonicalizePath(ctx.location.directory)
    const sessionMap = new SessionMap(configuredSessionMapPath ? { filePath: configuredSessionMapPath } : {})
    const interactionHost = createInteractionHost(ctx)

    // TrajectoryId lookup cache populated from session lists (fallback for interaction payloads)
    const trajectoryIdByCascade = new Map<string, string>()
    // Sessions flagged by `session.hook("context")` or `sessionAttachNative` for unsolicited iOS sync
    const pendingIosSync = new Set<string>()

    let registration: Awaited<ReturnType<typeof ctx.rpc.register<typeof MgyRpc>>> | null = null
    const cleanups: Array<() => Promise<void> | void> = []

    const traffic = new TrafficStore({
      resolveSessionId: (cascadeId) => sessionMap.getByCascade(cascadeId)?.sessionID,
      onEntry: (entry) => {
        void registration?.events
          .emit("traffic.entry", { entry } as unknown as Record<string, unknown>)
          .catch(() => {})
      },
    })

    const client = createMgyServerClient(configuredGatewayUrl, { traffic })

    const eventsSink: WatcherEventsSink = {
      emit(name: string, data: unknown) {
        if (!registration) return
        return (registration.events.emit as (n: string, d: Record<string, unknown>) => Promise<void>)(
          name,
          data as Record<string, unknown>,
        )
      },
    }
    const watchers = new WatcherManager(client, eventsSink)

    function resolveDir(explicit?: string): string {
      const target = typeof explicit === "string" && explicit.trim() ? explicit.trim() : defaultDir
      return canonicalizePath(target)
    }

    async function computeAutoApproveState(sessionID?: string): Promise<RpcAutoApproveState> {
      const state = sessionMap.getAutoApproveState(sessionID)
      let wildcardAllow = false
      if (sessionID) {
        const info = await interactionHost.getSession(sessionID).catch(() => undefined)
        wildcardAllow = hasOpenCodeWildcardAllow(info)
      }
      const effective =
        state.sessionEnabled !== undefined
          ? state.sessionEnabled
          : state.globalEnabled || wildcardAllow
      const out: RpcAutoApproveState = {
        globalEnabled: state.globalEnabled,
        effective,
      }
      if (sessionID) out.sessionID = sessionID
      if (state.sessionEnabled !== undefined) out.sessionEnabled = state.sessionEnabled
      if (wildcardAllow) out.wildcardAllow = true
      if (state.cascadeId) out.cascadeId = state.cascadeId
      return out
    }

    async function emitAutoApproveUpdate(sessionID?: string): Promise<RpcAutoApproveState> {
      const out = await computeAutoApproveState(sessionID)
      void registration?.events
        .emit("autoApprove.updated", out as unknown as Record<string, unknown>)
        .catch(() => {})
      return out
    }

    const cleanup = async () => {
      watchers.dispose()
      traffic.dispose()
      for (const fn of cleanups.splice(0).reverse()) {
        try {
          await fn()
        } catch {}
      }
      if (registration) {
        await registration.dispose().catch(() => {})
        registration = null
      }
    }

    try {
      // ---------- 1. In-process `mgy` AI SDK v3 provider ----------
      const providerID = Provider.ID.make(MGY_PROVIDER_ID)

      const sdk = createMgyProviderSdk({
        client,
        sessionMap,
        workspaceDir: defaultDir,
        traffic,
        handleInteraction: (args) =>
          handleMgyInteraction({
            host: interactionHost,
            client,
            sessionMap,
            sessionID: args.sessionID,
            cascadeId: args.cascadeId,
            trajectoryId: args.trajectoryId,
            interaction: args.interaction,
            signal: args.signal,
            onAutoApproveChanged: (sid) => {
              void emitAutoApproveUpdate(sid)
            },
          }),
        handleProceed: (args) =>
          handleMgyProceed({
            host: interactionHost,
            client,
            sessionID: args.sessionID,
            cascadeId: args.cascadeId,
            proceedArtifactUri: args.proceedArtifactUri,
            model: args.model,
            signal: args.signal,
          }),
        onSessionBound: ({ sessionID, cascadeId, trajectoryId }) => {
          if (trajectoryId) trajectoryIdByCascade.set(cascadeId, trajectoryId)
          void emitAutoApproveUpdate(sessionID)
        },
        onTitleDiscovered: ({ sessionID, title }) => {
          void ctx.session
            .update({
              sessionID: sessionID as never,
              title,
            })
            .catch(() => {})
        },
        log: (message) => {
          console.log(`[mgy.tui.server] ${message}`)
        },
      })

      // Fetch live models & slash commands opportunistically (never block plugin load if gateway is down)
      let gatewayModels: GatewayModel[] = []
      let desktopActiveModelName: string | null = null
      let gatewaySlashCommands: SlashCommand[] = []
      try {
        const [modelsRes, slashRes] = await Promise.all([
          withTimeout(client.getModels(), 2500).catch(() => null),
          withTimeout(client.getSlashCommands(), 2500).catch(() => null),
        ])
        if (modelsRes) {
          gatewayModels = modelsRes.models
          desktopActiveModelName = modelsRes.desktopActiveModelName
        }
        if (slashRes) {
          gatewaySlashCommands = slashRes.commands
        }
      } catch {}

      const providerInfo = {
        ...Provider.Info.empty(providerID),
        name: "Multigravity (agy)",
        package: MGY_AISDK_PACKAGE,
        settings: {
          timeout: false,
          headerTimeout: false,
          chunkTimeout: false,
        },
      }
      const providerModels = buildProviderModels(providerID, gatewayModels, desktopActiveModelName)

      const sdkHook = await ctx.aisdk.hook(
        "sdk",
        (event) => {
          if (
            event.package === MGY_AISDK_PACKAGE_NAME ||
            event.package === MGY_AISDK_PACKAGE ||
            String(event.model.providerID) === MGY_PROVIDER_ID
          ) {
            event.sdk = sdk
          }
        },
        { providerID },
      )
      cleanups.push(() => sdkHook.dispose())

      const providerReg = await ctx.provider.transform((editor) => {
        if (editor.get(MGY_PROVIDER_ID)) {
          editor.update(MGY_PROVIDER_ID, (provider) => {
            provider.name = providerInfo.name
            provider.package = MGY_AISDK_PACKAGE
            provider.settings = providerInfo.settings as never
          })
          editor.models.set(MGY_PROVIDER_ID, providerModels as never)
          return
        }
        editor.add({ info: providerInfo as never, models: providerModels as never })
      })
      cleanups.push(() => providerReg.dispose())

      // ---------- 2. Session hooks (`context`, `model.request`, `title`, `compaction`) ----------
      const contextHook = await ctx.session.hook(
        "context",
        (event) => {
          if (String(event.model.providerID) !== MGY_PROVIDER_ID) return
          const sid = String(event.sessionID)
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
          if (
            trailingUsers.length > 0 &&
            trailingUsers.every((msg) => Boolean(msg.metadata && (msg.metadata as Record<string, unknown>).mgyIosSync))
          ) {
            pendingIosSync.add(sid)
          } else {
            pendingIosSync.delete(sid)
          }
        },
        { providerID },
      )
      cleanups.push(() => contextHook.dispose())

      const requestHook = await ctx.session.hook(
        "model.request",
        (event) => {
          if (String(event.model.providerID) !== MGY_PROVIDER_ID) return
          const sid = String(event.sessionID)
          event.headers["x-mgy-session"] = sid
          event.headers["x-mgy-kind"] = event.kind
          event.headers["x-mgy-workspace"] = defaultDir
          if (event.kind === "primary" && pendingIosSync.delete(sid)) {
            event.headers["x-mgy-ios-sync"] = "1"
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
          if (bound?.title && bound.title !== "(untitled)") {
            event.result = bound.title
          }
        },
        { providerID },
      )
      cleanups.push(() => titleHook.dispose())

      const compactionHook = await ctx.session.hook(
        "compaction",
        async (event) => {
          if (String(event.model.providerID) !== MGY_PROVIDER_ID || event.result) return
          const bound = sessionMap.getBySession(String(event.sessionID))
          if (!bound?.cascadeId) return
          try {
            await client.sendMessage({
              cascadeId: bound.cascadeId,
              text: "/compact",
              queueIfBusy: false,
            })
            event.result = {
              summary: `Forwarded /compact to Multigravity (agy) cascade ${bound.cascadeId.slice(0, 8)}.`,
            }
          } catch (err) {
            console.warn(
              `[mgy.tui.server] /compact forward failed: ${err instanceof Error ? err.message : String(err)}`,
            )
          }
        },
        { providerID },
      )
      cleanups.push(() => compactionHook.dispose())

      // ---------- 3. Server slash commands (`/mgy:<cmd>`, `/mgy:auto`, `/mgy:proceed`) ----------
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
          if (!cleanName || cleanName === "auto" || cleanName === "proceed") continue
          const fullName = `mgy:${cleanName}`
          if (seen.has(fullName)) continue
          seen.add(fullName)
          editor.add({
            name: fullName,
            description: cmd.description || `Run /${cleanName} on Multigravity (agy)`,
            execute: async ({ sessionID, prompt, delivery }) => {
              const sessionInfo = await ctx.session.get({ sessionID }).catch(() => undefined)
              const selectedModel = (sessionInfo as { model?: { providerID?: string } } | undefined)?.model
              if (selectedModel?.providerID && selectedModel.providerID !== MGY_PROVIDER_ID) {
                throw new Error(
                  `Command /${fullName} requires a mgy/* model. Switch with /models or open a session via /mgy first.`,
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
          name: "mgy:auto",
          description: "Toggle auto-approve permissions for mgy sessions (on | off | global on | global off)",
          execute: async ({ sessionID, prompt }) => {
            const sid = String(sessionID)
            const args = extractCommandArgs(prompt.text, "mgy:auto").toLowerCase()
            const tokens = args ? args.split(/\s+/) : []
            let scope: "session" | "global" = "session"
            let enabled: boolean

            if (tokens[0] === "global") {
              scope = "global"
              const cur = sessionMap.getAutoApproveState(sid).globalEnabled
              enabled = tokens[1] === "on" || tokens[1] === "true" ? true : tokens[1] === "off" || tokens[1] === "false" ? false : !cur
            } else if (tokens[0] === "on" || tokens[0] === "true") {
              enabled = true
            } else if (tokens[0] === "off" || tokens[0] === "false") {
              enabled = false
            } else {
              const cur = (await computeAutoApproveState(sid)).effective
              enabled = !cur
            }

            sessionMap.setAutoApprove({ sessionID: sid, enabled, scope })
            await emitAutoApproveUpdate(sid)
          },
        })

        editor.add({
          name: "mgy:proceed",
          description: "Proceed with a paused agy implementation plan on the bound cascade",
          execute: async ({ sessionID }) => {
            const sid = String(sessionID)
            const bound = sessionMap.getBySession(sid)
            if (!bound?.cascadeId) {
              throw new Error("This OpenCode session is not bound to a Multigravity (agy) cascade yet.")
            }
            await client.proceedPlan({ cascadeId: bound.cascadeId })
            await ctx.session.synthetic({
              sessionID,
              text: "[Proceeding with agy plan]",
              description: "Streaming agy plan execution",
              metadata: { mgyIosSync: true },
              resume: true,
            })
          },
        })
      })
      cleanups.push(() => commandReg.dispose())

      // ---------- 4. Server <-> TUI RPC contract ----------
      registration = await ctx.rpc.register(MgyRpc, {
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

        async sessionMessages(input, rpcCtx) {
          const req = input as {
            cascadeId: string
            limit?: number
            offset?: number
            afterOffset?: number
          }
          try {
            const fallbackTrajectoryId =
              watchers.getTrajectoryId(req.cascadeId) || trajectoryIdByCascade.get(req.cascadeId) || ""
            const payload = await client.getMessages(req.cascadeId, {
              limit: req.limit,
              offset: req.offset,
              afterOffset: req.afterOffset,
              fallbackTrajectoryId,
            })
            if (payload.trajectoryId) trajectoryIdByCascade.set(req.cascadeId, payload.trajectoryId)
            return sanitizeSnapshotForRpc(payload)
          } catch (err) {
            const mapped = mapGatewayError(err)
            return rpcCtx.error(mapped.type, mapped.message, mapped.data)
          }
        },

        async sessionCreate(input, rpcCtx) {
          const req = (input || {}) as {
            workspaceDir?: string
            prompt?: string
            model?: string
          }
          try {
            const workspaceDir = resolveDir(req.workspaceDir)
            const created = await client.createSession({
              workspaceDir,
              prompt: req.prompt ?? "",
              model: req.model,
            })
            const out: { cascadeId: string; workspaceUri: string; model?: string; isSlash: boolean } = {
              cascadeId: created.cascadeId,
              workspaceUri: created.workspaceUri,
              isSlash: created.isSlash,
            }
            if (created.model) out.model = created.model
            return out
          } catch (err) {
            const mapped = mapGatewayError(err)
            return rpcCtx.error(mapped.type, mapped.message, mapped.data)
          }
        },

        async sendMessage(input, rpcCtx) {
          const req = input as {
            cascadeId: string
            text: string
            model?: string
            deliveryStrategy?: number
            queueIfBusy?: "auto" | "queue" | "immediate"
          }
          try {
            const queueMode =
              req.queueIfBusy === "immediate"
                ? false
                : req.queueIfBusy === "queue"
                  ? "queue"
                  : "auto"
            const res = await client.sendMessage({
              cascadeId: req.cascadeId,
              text: req.text,
              model: req.model,
              deliveryStrategy: req.deliveryStrategy,
              queueIfBusy: queueMode,
            })
            const out: {
              cascadeId: string
              queued: boolean
              deliveryStrategy?: number
              model?: string
              display: string
            } = {
              cascadeId: res.cascadeId,
              queued: res.queued,
              display: res.display,
            }
            if (typeof res.deliveryStrategy === "number") out.deliveryStrategy = res.deliveryStrategy
            if (res.model) out.model = res.model
            return out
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
            questionResponses?: Array<{
              selectedOptionIds: string[]
              writeInResponse: string
              skipped: boolean
            }>
          }
          try {
            const trajectoryId =
              req.trajectoryId ||
              watchers.getTrajectoryId(req.cascadeId) ||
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
              source: "opencode-mgy-tui",
            })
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
            watchers.removeWatcher(req.cascadeId)
            trajectoryIdByCascade.delete(req.cascadeId)
            sessionMap.unbindCascade(req.cascadeId)
            void registration?.events
              .emit("session.deleted", { cascadeId: req.cascadeId, reason: "deleted" })
              .catch(() => {})
            return res
          } catch (err) {
            const mapped = mapGatewayError(err)
            return rpcCtx.error(mapped.type, mapped.message, mapped.data)
          }
        },

        async watch(input, rpcCtx) {
          const req = input as { clientId: string; cascadeId: string; limit?: number }
          try {
            const fallbackTrajectoryId = trajectoryIdByCascade.get(req.cascadeId) || ""
            return await watchers.watch(req.clientId, req.cascadeId, {
              limit: req.limit,
              fallbackTrajectoryId,
            })
          } catch (err) {
            const mapped = mapGatewayError(err)
            return rpcCtx.error(mapped.type, mapped.message, mapped.data)
          }
        },

        async heartbeat(input) {
          const req = input as { clientId: string; cascadeId: string }
          return watchers.heartbeat(req.clientId, req.cascadeId)
        },

        async unwatch(input) {
          const req = input as { clientId: string; cascadeId?: string }
          return watchers.unwatch(req.clientId, req.cascadeId)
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
            const res = await client.getSlashCommands({ force: Boolean(req.force) })
            return {
              commands: res.commands.map((c) => ({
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
            const modelId = req.model?.trim() || MGY_DEFAULT_MODEL_ID
            const cascadeId = req.cascadeId?.trim() || ""

            if (!cascadeId) {
              const created = await ctx.session.create({
                model: { providerID: MGY_PROVIDER_ID, id: modelId } as never,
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
                if (currentModel?.providerID !== MGY_PROVIDER_ID) {
                  await ctx.session
                    .switchModel({
                      sessionID: existing.sessionID as never,
                      model: { providerID: MGY_PROVIDER_ID, id: modelId } as never,
                    })
                    .catch(() => {})
                }
                const out: RpcAttachNativeResponse = {
                  sessionID: existing.sessionID,
                  cascadeId,
                  created: false,
                }
                if (existing.title) out.title = existing.title
                if (typeof existing.lastStepCount === "number") out.stepCount = existing.lastStepCount
                return out
              }
              sessionMap.unbind(existing.sessionID)
            }

            // Fetch live cascade details so the native session gets the real title & live status
            const snap = await client.getMessages(cascadeId, {
              limit: 20,
              fallbackTrajectoryId: trajectoryIdByCascade.get(cascadeId) || "",
            })
            if (snap.trajectoryId) trajectoryIdByCascade.set(cascadeId, snap.trajectoryId)

            const title =
              snap.title && snap.title !== "(untitled)" ? snap.title : `mgy ${cascadeId.slice(0, 8)}`
            const created = await ctx.session.create({
              title,
              model: { providerID: MGY_PROVIDER_ID, id: modelId } as never,
              location: { directory: targetDir },
              metadata: { mgyCascadeId: cascadeId },
            })
            const sessionID = String(created.id)
            sessionMap.bind(sessionID, {
              cascadeId,
              trajectoryId: snap.trajectoryId || "",
              workspaceDir: targetDir,
              title,
              lastStepCount: snap.totalSteps,
              lastMessageCount: snap.totalMessages,
            })
            void emitAutoApproveUpdate(sessionID)

            // If cascade is currently running or awaiting approval, stream it right into OpenCode!
            if (snap.isBusy || snap.pendingInteraction) {
              void ctx.session
                .synthetic({
                  sessionID: sessionID as never,
                  text: "[Attached live Multigravity session]",
                  description: `Streaming live agy cascade ${cascadeId.slice(0, 8)}`,
                  metadata: { mgyIosSync: true },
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

        async autoApproveGet(input) {
          const req = (input || {}) as { sessionID?: string }
          return computeAutoApproveState(req.sessionID)
        },

        async autoApproveSet(input) {
          const req = input as { sessionID?: string; enabled: boolean; scope: "session" | "global" }
          sessionMap.setAutoApprove({
            sessionID: req.sessionID,
            enabled: Boolean(req.enabled),
            scope: req.scope === "global" ? "global" : "session",
          })
          return emitAutoApproveUpdate(req.sessionID)
        },

        async trafficList(input) {
          const req = (input || {}) as {
            sessionID?: string
            cascadeId?: string
            sinceSeq?: number
            limit?: number
            includeNoise?: boolean
            layer?: "all" | "gateway" | "aisdk"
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
      })

      return cleanup
    } catch (err) {
      await cleanup()
      throw err
    }
  },
})
