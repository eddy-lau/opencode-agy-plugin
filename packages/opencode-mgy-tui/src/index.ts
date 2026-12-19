import { Plugin } from "@opencode/plugin"
import { GatewayError, canonicalizePath } from "@mgy-toolkit/gateway-client"
import {
  WatcherManager,
  createMgyServerClient,
  filterAndSortSessions,
  sanitizeSnapshotForRpc,
  sanitizeStatusForRpc,
  type WatcherEventsSink,
} from "./gateway.ts"
import { MgyRpc } from "./rpc.ts"

type RpcErrorType =
  | "gateway_offline"
  | "auth_required"
  | "not_found"
  | "workspace_not_allowed"
  | "invalid_input"
  | "gateway_error"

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

/**
 * Server-side OpenCode V2 plugin for Multigravity (`mgy`).
 *
 * Bridges RPC calls from the TUI plugin to the local/configured mgy gateway
 * without creating shadow OpenCode sessions or emitting Herdr socket reports.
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
    const client = createMgyServerClient(configuredGatewayUrl)
    const defaultDir = canonicalizePath(ctx.location.directory)

    // TrajectoryId lookup cache populated from session lists (fallback for interaction payloads)
    const trajectoryIdByCascade = new Map<string, string>()

    let registration: Awaited<ReturnType<typeof ctx.rpc.register<typeof MgyRpc>>> | null = null
    const eventsSink: WatcherEventsSink = {
      emit(name: string, data: unknown) {
        if (!registration) return
        return (registration.events.emit as (n: string, d: Record<string, unknown>) => Promise<void>)(
          name,
          data as Record<string, unknown>
        )
      },
    }
    const watchers = new WatcherManager(client, eventsSink)

    function resolveDir(explicit?: string): string {
      const target = typeof explicit === "string" && explicit.trim() ? explicit.trim() : defaultDir
      return canonicalizePath(target)
    }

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
    })

    return async () => {
      watchers.dispose()
      if (registration) {
        await registration.dispose()
        registration = null
      }
    }
  },
})
