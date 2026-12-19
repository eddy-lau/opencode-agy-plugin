import {
  canonicalizePath,
  createCascadeWatcher,
  createGatewayClient,
  cwdMatchRank,
  openGatewayWebSocket,
  truncateText,
  type CascadeMessage,
  type CascadeWatcher,
  type GatewayClient,
  type GatewayClientOptions,
  type GatewayStatus,
  type MessagesPayload,
  type PendingInteraction,
  type SessionSummary,
} from "@mgy-toolkit/gateway-client"
import type {
  RpcActivePlan,
  RpcContextMeter,
  RpcGatewayStatus,
  RpcMessage,
  RpcPendingInteraction,
  RpcQueuedMessage,
  RpcSessionSnapshot,
  RpcSessionSummary,
} from "./rpc.ts"
import type { TrafficStore } from "./traffic.ts"

export const WATCH_LEASE_TTL_MS = 30_000
export const WATCH_REAPER_INTERVAL_MS = 5_000

function compactOptional<T extends Record<string, unknown>>(obj: T): T {
  const out: Record<string, unknown> = {}
  for (const [k, v] of Object.entries(obj)) {
    if (v !== undefined && v !== null) out[k] = v
  }
  return out as T
}

export function sanitizeStatusForRpc(st: GatewayStatus): RpcGatewayStatus {
  const unified = st.unifiedCursor as { cascade_id?: string } | null
  return compactOptional({
    connected: true,
    status: st.status || "connected",
    gatewayVersion: st.gatewayVersion ?? undefined,
    gatewayName: st.gatewayName ?? undefined,
    upstreamHealthy: Boolean(st.upstream?.isHealthy),
    summary: {
      runningCount: Number(st.summary?.runningCount || 0),
      actionCount: Number(st.summary?.actionCount || 0),
      unreadCount: Number(st.summary?.unreadCount || 0),
      errorCount: Number(st.summary?.errorCount || 0),
      queuedCount: Number(st.summary?.queuedCount || 0),
      totalActive: Number(st.summary?.totalActive || 0),
    },
    unifiedCursorCascadeId: typeof unified?.cascade_id === "string" ? unified.cascade_id : undefined,
  })
}

export function sanitizeSessionSummaryForRpc(s: SessionSummary, matchRank?: number): RpcSessionSummary {
  return compactOptional({
    id: s.id,
    cascadeId: s.cascadeId,
    trajectoryId: s.trajectoryId || "",
    title: s.title || "(untitled)",
    resolvedStatus: s.resolvedStatus,
    needsInput: Boolean(s.needsInput),
    actionKind: s.actionKind ?? undefined,
    isWorking: Boolean(s.isWorking),
    hasRunningTasks: Boolean(s.hasRunningTasks),
    hasError: Boolean(s.hasError),
    errorMessage: s.errorMessage ?? undefined,
    isUnread: Boolean(s.isUnread),
    triageBucket: s.triageBucket ?? undefined,
    workspaceName: s.workspaceName ?? undefined,
    repoName: s.repoName ?? undefined,
    currentBranch: s.currentBranch ?? undefined,
    environmentKind: s.environmentKind ?? undefined,
    stepCount: Number(s.stepCount || 0),
    lastModifiedTime: s.lastModifiedTime || "",
    paths: Array.isArray(s.paths) ? s.paths : [],
    cwdMatchRank: typeof matchRank === "number" ? matchRank : undefined,
  })
}

export function sanitizeInteractionForRpc(pi: PendingInteraction): RpcPendingInteraction {
  return compactOptional({
    key: pi.key,
    type: pi.type,
    stepIndex: pi.stepIndex,
    substepIndex: pi.substepIndex || 0,
    trajectoryId: pi.trajectoryId || "",
    title: pi.title || "",
    description: pi.description || "",
    target: pi.target || "",
    toolArguments: pi.toolArguments ? truncateText(pi.toolArguments, 1000) : "",
    suggestedDirectoryScope: pi.suggestedDirectoryScope || "",
    options: (pi.options || []).map((o) =>
      compactOptional({
        id: String(o.id ?? ""),
        text: typeof o.text === "string" ? o.text : undefined,
        isDeny: typeof o.isDeny === "boolean" ? o.isDeny : undefined,
        scope: typeof o.scope === "number" ? o.scope : undefined,
      })
    ),
    hasWriteIn: Boolean(pi.hasWriteIn),
    writeInLabel: pi.writeInLabel || "",
    defaultOptionId: pi.defaultOptionId || "",
    questions: (pi.questions || []).map((q) =>
      compactOptional({
        question: typeof q.question === "string" ? q.question : undefined,
        options: (q.options || []).map((o) =>
          compactOptional({
            id: String(o.id ?? ""),
            text: typeof o.text === "string" ? o.text : undefined,
            isDeny: typeof o.isDeny === "boolean" ? o.isDeny : undefined,
            scope: typeof o.scope === "number" ? o.scope : undefined,
          })
        ),
        hasWriteIn: typeof q.hasWriteIn === "boolean" ? q.hasWriteIn : undefined,
        isMultiSelect: typeof q.isMultiSelect === "boolean" ? q.isMultiSelect : undefined,
        defaultOptionId: typeof q.defaultOptionId === "string" ? q.defaultOptionId : undefined,
      })
    ),
    isMultiSelect: Boolean(pi.isMultiSelect),
    riskLevel: pi.riskLevel ?? undefined,
    riskReason: pi.riskReason ?? undefined,
  })
}

/**
 * Strip heavy `toolDetails` and `thinkingBlocks` blobs while retaining concise summaries
 * and raw markdown for user/agent messages.
 */
export function sanitizeMessageForRpc(m: CascadeMessage): RpcMessage {
  const slashCommands = Array.isArray(m.slashCommands)
    ? m.slashCommands
        .map((sc) => {
          if (typeof sc === "string") return sc
          if (sc && typeof sc === "object" && "name" in sc) return String((sc as { name?: unknown }).name ?? "")
          return ""
        })
        .filter(Boolean)
    : undefined

  let planDoneCount: number | undefined
  let planTotalCount: number | undefined
  if (m.type === "step_plan" && m.stepPlan && Array.isArray(m.stepPlan.items)) {
    planTotalCount = m.stepPlan.items.length
    planDoneCount = m.stepPlan.items.filter((it) => it?.status === "done").length
  }

  let subagentLabel: string | undefined
  if (m.type === "subagent" && m.subagent) {
    const role = String(m.subagent.role || m.subagent.typeName || "").trim()
    const st = String(m.subagent.status || "").trim()
    subagentLabel = `${role} ${st}`.trim() || undefined
  }

  let workflowLabel: string | undefined
  if (m.type === "workflow" && m.workflow) {
    const desc = String(m.workflow.description || m.workflow.status || "").trim()
    workflowLabel = desc || undefined
  }

  const thinkingSummary = m.thinking ? truncateText(m.thinking, 180) : undefined
  const toolNames = Array.isArray(m.toolNames) ? m.toolNames.slice(0, 12).map(String) : undefined

  return compactOptional({
    id: m.id,
    type: m.type,
    role: m.role,
    stepIndex: m.stepIndex,
    text: m.text || "",
    model: m.model,
    modelName: m.modelName,
    timestamp: m.timestamp,
    durationMs: m.durationMs,
    imageUrls: Array.isArray(m.imageUrls) && m.imageUrls.length > 0 ? m.imageUrls.map(String) : undefined,
    slashCommands: slashCommands && slashCommands.length > 0 ? slashCommands : undefined,
    toolCount: m.toolCount,
    toolNames,
    focusText: m.focusText,
    thinkingSummary,
    thinkingDuration: m.thinkingDuration,
    planDoneCount,
    planTotalCount,
    subagentLabel,
    workflowLabel,
  })
}

function sanitizeContextMeter(raw: Record<string, unknown> | null | undefined): RpcContextMeter | undefined {
  if (!raw || typeof raw !== "object") return undefined
  const out = compactOptional({
    usedTokens: typeof raw.usedTokens === "number" ? raw.usedTokens : undefined,
    maxTokens: typeof raw.maxTokens === "number" ? raw.maxTokens : undefined,
    percentage: typeof raw.percentage === "number" ? raw.percentage : undefined,
    isOverflow: typeof raw.isOverflow === "boolean" ? raw.isOverflow : undefined,
    cacheHitRate: typeof raw.cacheHitRate === "number" ? raw.cacheHitRate : undefined,
  })
  return Object.keys(out).length > 0 ? out : undefined
}

function sanitizeActivePlan(raw: Record<string, unknown> | null | undefined): RpcActivePlan | undefined {
  if (!raw || typeof raw !== "object") return undefined
  const rawItems = Array.isArray(raw.items) ? raw.items : []
  const items = rawItems.slice(0, 30).map((it) => {
    const obj = (it && typeof it === "object" ? it : {}) as Record<string, unknown>
    return {
      text: String(obj.text ?? obj.title ?? obj.description ?? ""),
      status: String(obj.status ?? "pending"),
    }
  })
  const totalCount = typeof raw.totalCount === "number" ? raw.totalCount : items.length
  const doneCount =
    typeof raw.doneCount === "number" ? raw.doneCount : items.filter((x) => x.status === "done").length
  if (totalCount === 0 && items.length === 0) return undefined
  return { doneCount, totalCount, items }
}

function sanitizeQueuedMessages(list: Array<Record<string, unknown>> | undefined): RpcQueuedMessage[] {
  if (!Array.isArray(list)) return []
  const out: RpcQueuedMessage[] = []
  for (const q of list) {
    if (!q || typeof q !== "object") continue
    const text = String(q.text ?? q.content ?? q.display ?? "").trim()
    if (!text) continue
    const item: RpcQueuedMessage = { text }
    if (typeof q.id === "string") item.id = q.id
    out.push(item)
  }
  return out
}

/**
 * Sanitize MessagesPayload for RPC transport:
 * - Guaranteed absence of `cascadeConfig` / `cascadeConfigRaw`
 * - Guaranteed absence of heavy `toolDetails` / `thinkingBlocks`
 */
export function sanitizeSnapshotForRpc(payload: MessagesPayload): RpcSessionSnapshot {
  const runningTasks = Array.isArray(payload.runningTasks) ? payload.runningTasks : []
  const activeTaskCount = runningTasks.filter((t) => {
    if (!t || typeof t !== "object") return false
    const st = String((t as Record<string, unknown>).status ?? "").toLowerCase()
    return !["done", "completed", "stopped", "failed", "cancelled"].includes(st)
  }).length

  return compactOptional({
    cascadeId: payload.cascadeId,
    trajectoryId: payload.trajectoryId || "",
    title: payload.title || "(untitled)",
    resolvedStatus: payload.resolvedStatus,
    isBusy: Boolean(payload.isBusy),
    hasError: Boolean(payload.hasError),
    errorMessage: payload.errorMessage ?? undefined,
    totalSteps: Number(payload.totalSteps || 0),
    totalTools: Number(payload.totalTools || 0),
    totalMessages: Number(payload.totalMessages || 0),
    hasMore: Boolean(payload.hasMore),
    historyEpoch: payload.historyEpoch ?? undefined,
    messages: (payload.messages || []).map(sanitizeMessageForRpc),
    queuedMessages: sanitizeQueuedMessages(payload.queuedMessages),
    queueMode: payload.queueMode ?? undefined,
    deliveryStrategy: payload.deliveryStrategy ?? undefined,
    activeModel: payload.activeModel ?? undefined,
    activeModelName: payload.activeModelName ?? undefined,
    contextMeter: sanitizeContextMeter(payload.contextMeter),
    activePlan: sanitizeActivePlan(payload.activePlan),
    hasRunningSubagents: Boolean(payload.hasRunningSubagents),
    runningTaskCount: activeTaskCount,
    pendingInteraction: payload.pendingInteraction
      ? sanitizeInteractionForRpc(payload.pendingInteraction)
      : undefined,
    canProceed: Boolean(payload.canProceed),
    proceedArtifactUri: payload.proceedArtifactUri ?? undefined,
  })
}

export interface WatcherEventsSink {
  emit(name: "session.updated", data: { cascadeId: string; historyEpoch?: string; snapshot: RpcSessionSnapshot }): Promise<void> | void
  emit(name: "approval.pending", data: { cascadeId: string; historyEpoch?: string; interaction: RpcPendingInteraction }): Promise<void> | void
  emit(name: "approval.cleared", data: { cascadeId: string; historyEpoch?: string; previousKey?: string }): Promise<void> | void
  emit(name: "session.deleted", data: { cascadeId: string; reason?: string }): Promise<void> | void
  emit(name: "gateway.status", data: RpcGatewayStatus): Promise<void> | void
  emit(name: "session.error", data: { cascadeId: string; historyEpoch?: string; message: string; code?: string }): Promise<void> | void
}

interface WatchEntry {
  cascadeId: string
  watcher: CascadeWatcher
  leases: Map<string, number> // clientId -> expiresAtMs
  lastApprovalKey: string | null
  lastSnapshot: RpcSessionSnapshot | null
  lastHistoryEpoch?: string
}

export interface WatcherManagerOptions {
  leaseTtlMs?: number
  reaperIntervalMs?: number
  nowFn?: () => number
  createWatcherFn?: typeof createCascadeWatcher
  preferWs?: boolean
}

/**
 * Shared-server-safe ref-counted cascade watcher manager with per-client lease TTL.
 * If a TUI crashes or is force-killed without calling `unwatch`, the reaper expires
 * its lease after 30s and stops the underlying gateway WS/poller automatically.
 */
export class WatcherManager {
  private readonly entries = new Map<string, WatchEntry>()
  private readonly leaseTtlMs: number
  private readonly reaperIntervalMs: number
  private readonly nowFn: () => number
  private readonly createWatcherFn: typeof createCascadeWatcher
  private readonly preferWs: boolean
  private reaperTimer: ReturnType<typeof setInterval> | null = null
  private disposed = false

  constructor(
    private readonly client: GatewayClient,
    private readonly events: WatcherEventsSink,
    options: WatcherManagerOptions = {}
  ) {
    this.leaseTtlMs = options.leaseTtlMs ?? WATCH_LEASE_TTL_MS
    this.reaperIntervalMs = options.reaperIntervalMs ?? WATCH_REAPER_INTERVAL_MS
    this.nowFn = options.nowFn ?? Date.now
    this.createWatcherFn = options.createWatcherFn ?? createCascadeWatcher
    this.preferWs = options.preferWs ?? true
  }

  private ensureReaper() {
    if (this.disposed || this.reaperTimer || this.entries.size === 0) return
    this.reaperTimer = setInterval(() => {
      this.reapExpired()
    }, this.reaperIntervalMs)
    this.reaperTimer.unref?.()
  }

  private stopReaperIfEmpty() {
    if (this.entries.size === 0 && this.reaperTimer) {
      clearInterval(this.reaperTimer)
      this.reaperTimer = null
    }
  }

  reapExpired(): number {
    const now = this.nowFn()
    let reapedWatchers = 0
    for (const [cascadeId, entry] of [...this.entries.entries()]) {
      for (const [clientId, expiresAt] of [...entry.leases.entries()]) {
        if (expiresAt <= now) {
          entry.leases.delete(clientId)
        }
      }
      if (entry.leases.size === 0) {
        entry.watcher.stop()
        this.entries.delete(cascadeId)
        reapedWatchers += 1
      }
    }
    this.stopReaperIfEmpty()
    return reapedWatchers
  }

  async watch(
    clientId: string,
    cascadeId: string,
    opts: { limit?: number; fallbackTrajectoryId?: string } = {}
  ): Promise<{ cascadeId: string; watching: boolean; leaseMs: number; snapshot?: RpcSessionSnapshot }> {
    if (this.disposed) {
      return { cascadeId, watching: false, leaseMs: this.leaseTtlMs }
    }
    const expiresAt = this.nowFn() + this.leaseTtlMs
    const existing = this.entries.get(cascadeId)
    if (existing) {
      existing.leases.set(clientId, expiresAt)
      return compactOptional({
        cascadeId,
        watching: true,
        leaseMs: this.leaseTtlMs,
        snapshot: existing.lastSnapshot ?? undefined,
      })
    }

    const entry: WatchEntry = {
      cascadeId,
      watcher: null as unknown as CascadeWatcher,
      leases: new Map([[clientId, expiresAt]]),
      lastApprovalKey: null,
      lastSnapshot: null,
      lastHistoryEpoch: undefined,
    }

    entry.watcher = this.createWatcherFn(this.client, cascadeId, {
      limit: opts.limit ?? 50,
      preferWs: this.preferWs,
      fallbackTrajectoryId: opts.fallbackTrajectoryId || "",
      onUpdate: (payload) => {
        if (this.disposed || this.entries.get(cascadeId) !== entry) return
        const snap = sanitizeSnapshotForRpc(payload)
        entry.lastSnapshot = snap
        entry.lastHistoryEpoch = snap.historyEpoch

        void Promise.resolve(
          this.events.emit(
            "session.updated",
            compactOptional({
              cascadeId,
              historyEpoch: snap.historyEpoch,
              snapshot: snap,
            })
          )
        ).catch((err) => {
          console.error("[mgy.tui.server] failed to emit session.updated:", err instanceof Error ? err.message : String(err))
        })

        const nextKey = snap.pendingInteraction?.key ?? null
        if (nextKey && nextKey !== entry.lastApprovalKey && snap.pendingInteraction) {
          entry.lastApprovalKey = nextKey
          void Promise.resolve(
            this.events.emit(
              "approval.pending",
              compactOptional({
                cascadeId,
                historyEpoch: snap.historyEpoch,
                interaction: snap.pendingInteraction,
              })
            )
          ).catch(() => {})
        } else if (!nextKey && entry.lastApprovalKey) {
          const prevKey = entry.lastApprovalKey
          entry.lastApprovalKey = null
          void Promise.resolve(
            this.events.emit(
              "approval.cleared",
              compactOptional({
                cascadeId,
                historyEpoch: snap.historyEpoch,
                previousKey: prevKey,
              })
            )
          ).catch(() => {})
        }
      },
      onDeleted: ({ reason }) => {
        if (this.entries.get(cascadeId) === entry) {
          entry.watcher.stop()
          this.entries.delete(cascadeId)
          this.stopReaperIfEmpty()
        }
        if (this.disposed) return
        void Promise.resolve(
          this.events.emit(
            "session.deleted",
            compactOptional({
              cascadeId,
              reason: reason || "deleted",
            })
          )
        ).catch(() => {})
      },
      onError: (err) => {
        if (this.disposed || this.entries.get(cascadeId) !== entry) return
        const code = (err as { code?: string })?.code
        void Promise.resolve(
          this.events.emit(
            "session.error",
            compactOptional({
              cascadeId,
              historyEpoch: entry.lastHistoryEpoch,
              message: err.message || String(err),
              code,
            })
          )
        ).catch(() => {})
      },
    })

    this.entries.set(cascadeId, entry)
    this.ensureReaper()
    entry.watcher.start()

    // Also fetch initial snapshot synchronously if watcher hasn't settled yet
    try {
      const initial = await this.client.getMessages(cascadeId, {
        limit: opts.limit ?? 50,
        fallbackTrajectoryId: opts.fallbackTrajectoryId || "",
      })
      if (this.entries.get(cascadeId) === entry) {
        const snap = sanitizeSnapshotForRpc(initial)
        entry.lastSnapshot = snap
        entry.lastHistoryEpoch = snap.historyEpoch
        entry.lastApprovalKey = snap.pendingInteraction?.key ?? null
        return { cascadeId, watching: true, leaseMs: this.leaseTtlMs, snapshot: snap }
      }
    } catch (err) {
      const status = (err as { status?: number })?.status
      const code = (err as { code?: string })?.code
      if (code === "not_found" || status === 404) {
        this.removeWatcher(cascadeId)
      }
      throw err
    }

    return compactOptional({
      cascadeId,
      watching: true,
      leaseMs: this.leaseTtlMs,
      snapshot: entry.lastSnapshot ?? undefined,
    })
  }

  heartbeat(clientId: string, cascadeId: string): { ok: boolean; leaseMs: number } {
    const entry = this.entries.get(cascadeId)
    if (!entry || this.disposed) {
      return { ok: false, leaseMs: this.leaseTtlMs }
    }
    entry.leases.set(clientId, this.nowFn() + this.leaseTtlMs)
    return { ok: true, leaseMs: this.leaseTtlMs }
  }

  unwatch(clientId: string, cascadeId?: string): { ok: boolean } {
    if (cascadeId) {
      const entry = this.entries.get(cascadeId)
      if (entry) {
        entry.leases.delete(clientId)
        if (entry.leases.size === 0) {
          entry.watcher.stop()
          this.entries.delete(cascadeId)
        }
      }
    } else {
      for (const [cid, entry] of [...this.entries.entries()]) {
        entry.leases.delete(clientId)
        if (entry.leases.size === 0) {
          entry.watcher.stop()
          this.entries.delete(cid)
        }
      }
    }
    this.stopReaperIfEmpty()
    return { ok: true }
  }

  removeWatcher(cascadeId: string) {
    const entry = this.entries.get(cascadeId)
    if (entry) {
      entry.watcher.stop()
      this.entries.delete(cascadeId)
      this.stopReaperIfEmpty()
    }
  }

  activeWatcherCount(): number {
    return this.entries.size
  }

  leaseCount(cascadeId: string): number {
    return this.entries.get(cascadeId)?.leases.size ?? 0
  }

  getTrajectoryId(cascadeId: string): string {
    return this.entries.get(cascadeId)?.lastSnapshot?.trajectoryId ?? ""
  }

  dispose() {
    if (this.disposed) return
    this.disposed = true
    if (this.reaperTimer) {
      clearInterval(this.reaperTimer)
      this.reaperTimer = null
    }
    for (const entry of this.entries.values()) {
      try {
        entry.watcher.stop()
      } catch {}
    }
    this.entries.clear()
  }
}

export function filterAndSortSessions(
  sessions: SessionSummary[],
  workspaceDir: string,
  { scope = "all", query = "" }: { scope?: "cwd" | "all"; query?: string } = {}
): RpcSessionSummary[] {
  const canonicalDir = canonicalizePath(workspaceDir)
  const q = query.trim().toLowerCase()
  const ranked = sessions
    .map((s) => ({ s, rank: cwdMatchRank(s.paths, canonicalDir) }))
    .filter(({ s, rank }) => {
      if (scope === "cwd" && rank === 0) return false
      if (!q) return true
      return (
        s.title.toLowerCase().includes(q) ||
        s.cascadeId.toLowerCase().includes(q) ||
        (s.repoName || "").toLowerCase().includes(q) ||
        (s.workspaceName || "").toLowerCase().includes(q) ||
        (s.currentBranch || "").toLowerCase().includes(q)
      )
    })

  if (scope === "cwd") {
    ranked.sort(
      (a, b) => b.rank - a.rank || String(b.s.lastModifiedTime).localeCompare(String(a.s.lastModifiedTime))
    )
  } else {
    ranked.sort((a, b) => String(b.s.lastModifiedTime).localeCompare(String(a.s.lastModifiedTime)))
  }

  return ranked.map(({ s, rank }) => sanitizeSessionSummaryForRpc(s, rank))
}

export interface MgyServerClientOptions {
  traffic?: TrafficStore
  fetchImpl?: GatewayClientOptions["fetchImpl"]
  wsOpenFn?: GatewayClientOptions["wsOpenFn"]
}

export function createMgyServerClient(
  gatewayUrl?: string,
  options: MgyServerClientOptions = {},
): GatewayClient {
  const traffic = options.traffic
  const baseFetch = options.fetchImpl ?? globalThis.fetch
  const baseWsOpen = options.wsOpenFn ?? openGatewayWebSocket

  const wrappedFetch: GatewayClientOptions["fetchImpl"] = traffic
    ? async (input, init) => {
        const url =
          typeof input === "string"
            ? input
            : input instanceof URL
              ? input.toString()
              : input.url
        const method = init?.method ?? (typeof input === "object" && "method" in input ? input.method : "GET")
        const body =
          typeof init?.body === "string"
            ? init.body
            : init?.body instanceof Uint8Array
              ? Buffer.from(init.body).toString("utf8")
              : undefined
        const capturedSessionId = traffic.currentSessionId()
        const startedAt = Date.now()

        const reqRec = traffic.recordHttpRequest({
          url,
          method,
          headers: init?.headers,
          body,
          sessionID: capturedSessionId,
        })

        try {
          const resp = await baseFetch(input, init)
          const bodyText = await resp.text()
          traffic.recordHttpResponse({
            requestSeq: reqRec.entry.seq,
            url,
            method,
            status: resp.status,
            durationMs: Date.now() - startedAt,
            headers: resp.headers,
            bodyText,
            cascadeId: reqRec.cascadeId,
            sessionID: capturedSessionId,
          })
          const nullBody = resp.status === 204 || resp.status === 205 || resp.status === 304
          return new Response(nullBody ? null : bodyText, {
            status: resp.status,
            statusText: resp.statusText,
            headers: resp.headers,
          })
        } catch (err) {
          traffic.recordHttpResponse({
            requestSeq: reqRec.entry.seq,
            url,
            method,
            durationMs: Date.now() - startedAt,
            error: err instanceof Error ? err.message : String(err),
            cascadeId: reqRec.cascadeId,
            sessionID: capturedSessionId,
          })
          throw err
        }
      }
    : baseFetch

  const wrappedWsOpen: GatewayClientOptions["wsOpenFn"] = traffic
    ? (urlStr, handlers = {}) => {
        const capturedSessionId = traffic.currentSessionId()
        const conn = baseWsOpen(urlStr, {
          ...handlers,
          onOpen: () => {
            traffic.recordWsEvent({ url: urlStr, kind: "ws.open", sessionID: capturedSessionId })
            handlers.onOpen?.()
          },
          onMessage: (raw) => {
            traffic.recordWsEvent({ url: urlStr, kind: "ws.frame", raw, sessionID: capturedSessionId })
            handlers.onMessage?.(raw)
          },
          onError: (err) => {
            traffic.recordWsEvent({
              url: urlStr,
              kind: "ws.error",
              error: err instanceof Error ? err.message : String(err),
              sessionID: capturedSessionId,
            })
            handlers.onError?.(err)
          },
          onClose: () => {
            traffic.recordWsEvent({ url: urlStr, kind: "ws.close", sessionID: capturedSessionId })
            handlers.onClose?.()
          },
        })

        return {
          sendText(text: string) {
            traffic.recordWsEvent({ url: urlStr, kind: "ws.send", raw: text, sessionID: capturedSessionId })
            conn.sendText(text)
          },
          close() {
            conn.close()
          },
        }
      }
    : baseWsOpen

  return createGatewayClient({
    gatewayUrl,
    interactionSource: "opencode-mgy-tui",
    userAgent: "opencode-mgy-tui",
    fetchImpl: wrappedFetch,
    wsOpenFn: wrappedWsOpen,
  })
}
