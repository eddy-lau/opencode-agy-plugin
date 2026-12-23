import {
  canonicalizePath,
  createAcpClient,
  cwdMatchRank,
  truncateText,
  type AcpClientOptions,
  type GatewayClient,
  type GatewayStatus,
  type PendingInteraction,
  type SessionSummary,
  type UsagePayload,
} from "./acp/index.js"
import { derivePersistRule } from "./permissions.ts"
import type {
  RpcGatewayStatus,
  RpcPendingInteraction,
  RpcSessionSummary,
  RpcUsageResponse,
} from "./rpc.ts"
import type { TrafficStore } from "./traffic.ts"

function compactOptional<T extends Record<string, unknown>>(obj: T): T {
  const out: Record<string, unknown> = {}
  for (const [k, v] of Object.entries(obj)) {
    if (v !== undefined && v !== null) out[k] = v
  }
  return out as T
}

export function sanitizeStatusForRpc(st: GatewayStatus): RpcGatewayStatus {
  const summary = st.summary || { total: 0, running: 0, action: 0, error: 0, idle: 0 }
  const rawTier = st.upstream?.tier
  const tierName =
    rawTier && typeof rawTier === "object" && typeof rawTier.name === "string" && rawTier.name.trim()
      ? rawTier.name.trim()
      : undefined
  const authMethods = Array.isArray(st.upstream?.authMethods)
    ? st.upstream.authMethods
        .filter((m): m is Record<string, unknown> => Boolean(m && typeof m === "object" && typeof m.id === "string"))
        .map((m) =>
          compactOptional({
            id: String(m.id),
            name: typeof m.name === "string" && m.name ? m.name : String(m.id),
            description: typeof m.description === "string" && m.description ? m.description : undefined,
          }),
        )
    : undefined
  return compactOptional({
    connected: true,
    status: st.status || "connected",
    gatewayVersion: st.gateway?.version || undefined,
    gatewayName: st.gateway?.name || "Antigravity ACP Server",
    upstreamHealthy: Boolean(st.upstream?.isHealthy),
    summary: {
      runningCount: Number(summary.running || 0),
      actionCount: Number(summary.action || 0),
      unreadCount: Number(summary.action || 0),
      errorCount: Number(summary.error || 0),
      queuedCount: 0,
      totalActive: Number(summary.total || 0),
    },
    skipPermissions: Boolean(st.skipPermissions),
    tierName,
    canLogout: typeof st.upstream?.canLogout === "boolean" ? st.upstream.canLogout : undefined,
    authMethods: authMethods && authMethods.length > 0 ? authMethods : undefined,
    unifiedCursorCascadeId: st.unifiedCursorCascadeId ?? undefined,
  })
}

export function sanitizeUsageForRpc(usage: UsagePayload): RpcUsageResponse {
  return compactOptional({
    groups: (usage.groups || []).map((g) =>
      compactOptional({
        name: String(g.name || ""),
        description: g.description ? String(g.description) : undefined,
        buckets: (g.buckets || []).map((b) =>
          compactOptional({
            id: String(b.id || ""),
            name: String(b.name || ""),
            window: b.window ? String(b.window) : undefined,
            remainingFraction: Number(b.remainingFraction ?? 0),
            remainingPercent: Number(b.remainingPercent ?? 0),
            resetTime: b.resetTime ? String(b.resetTime) : undefined,
            description: b.description ? String(b.description) : undefined,
          }),
        ),
      }),
    ),
    description: usage.description ? String(usage.description) : undefined,
    fetchedAt: String(usage.fetchedAt || new Date().toISOString()),
    cached: typeof usage.cached === "boolean" ? usage.cached : undefined,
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
  const persistRule = derivePersistRule(pi) ?? undefined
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
      }),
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
          }),
        ),
        hasWriteIn: typeof q.hasWriteIn === "boolean" ? q.hasWriteIn : undefined,
        isMultiSelect: typeof q.isMultiSelect === "boolean" ? q.isMultiSelect : undefined,
      }),
    ),
    isMultiSelect: Boolean(pi.isMultiSelect),
    riskLevel: pi.riskLevel || undefined,
    riskReason: pi.riskReason || undefined,
    persistRule,
  })
}

export function filterAndSortSessions(
  sessions: SessionSummary[],
  workspaceDir: string,
  { scope = "all", query = "" }: { scope?: "cwd" | "all"; query?: string } = {},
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
      (a, b) => b.rank - a.rank || String(b.s.lastModifiedTime).localeCompare(String(a.s.lastModifiedTime)),
    )
  } else {
    ranked.sort((a, b) => String(b.s.lastModifiedTime).localeCompare(String(a.s.lastModifiedTime)))
  }

  return ranked.map(({ s, rank }) => sanitizeSessionSummaryForRpc(s, rank))
}

export interface AgyServerClientOptions extends Omit<AcpClientOptions, "onWireEvent"> {
  traffic?: TrafficStore
}

/**
 * Creates the server-side official `agy acp` client, optionally wiring raw ACP
 * JSON-RPC frames into `TrafficStore` for `/agy-traffic`.
 */
export function createAgyServerClient(options: AgyServerClientOptions = {}): GatewayClient {
  const { traffic, ...acpOpts } = options
  return createAcpClient({
    ...acpOpts,
    clientName: acpOpts.clientName || "opencode-agy-plugin",
    onWireEvent: traffic ? (event) => traffic.recordAcpWireEvent(event) : undefined,
  })
}
