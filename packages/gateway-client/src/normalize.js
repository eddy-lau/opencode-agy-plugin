import { GatewayError } from "./errors.js";
import { fileUriToPath } from "./url.js";

export const INTERACTION_TYPES = Object.freeze([
  "permission",
  "file_permission",
  "ask_question",
  "run_command",
  "approval",
  "browser_download",
  "mcp",
  "elicitation",
]);

export const AUTO_APPROVE_TYPES = new Set([
  "permission",
  "file_permission",
  "run_command",
  "approval",
  "browser_download",
  "mcp",
]);

const VALID_RESOLVED_STATUSES = new Set(["RUNNING", "ACTION", "ERROR", "IDLE"]);

export function hasNonDaemonRunningTasks(runningTasks) {
  if (!Array.isArray(runningTasks)) return false;
  return runningTasks.some((t) => {
    if (!t || typeof t !== "object") return false;
    if (t.isDaemon) return false;
    const st = String(t.status || "").toLowerCase();
    if (st === "done" || st === "completed" || st === "stopped" || st === "failed" || st === "cancelled") {
      return false;
    }
    return true;
  });
}

export function isPayloadBusy(data) {
  if (!data || typeof data !== "object") return false;
  const rawStatus = String(data.status || "");
  if (rawStatus === "CASCADE_RUN_STATUS_RUNNING" || rawStatus === "RUNNING") return true;
  if (String(data.resolvedStatus || "").toUpperCase() === "RUNNING") return true;
  if (data.isWorking) return true;
  if (data.hasRunningSubagents) return true;
  if (hasNonDaemonRunningTasks(data.runningTasks)) return true;
  return false;
}

export function resolveCascadeStatus(data) {
  if (!data || typeof data !== "object") return "IDLE";
  const explicit = String(data.resolvedStatus || "").toUpperCase();
  if (VALID_RESOLVED_STATUSES.has(explicit)) return explicit;

  if (isPayloadBusy(data)) return "RUNNING";

  const hasPendingInteraction = Boolean(data.pendingInteraction && !data.interactionDismissed && !data.pendingInteraction.dismissed);
  const hasProceed = Boolean(data.canProceed && !data.proceedDismissed);
  if (hasPendingInteraction || hasProceed || data.needsInput) return "ACTION";

  const rawStatus = String(data.status || "");
  if (data.hasError || rawStatus === "CASCADE_RUN_STATUS_ERROR" || rawStatus.includes("ERROR")) {
    return "ERROR";
  }

  return "IDLE";
}

export function isSubagentTrajectory(id, summary) {
  const meta = summary?.trajectoryMetadata || {};
  if (meta.parentConversationId || summary?.parentConversationId) return true;
  if (Number(meta.nestingDepth || 0) > 0) return true;
  if (meta.rootConversationId && meta.rootConversationId !== id) return true;
  return false;
}

export function interactionDedupKey(pi, fallbackTrajectoryId = "") {
  if (!pi || typeof pi !== "object") return "";
  const type = pi.type || "";
  const stepIndex = pi.stepIndex ?? 0;
  const substepIndex = pi.substepIndex || 0;
  const trajectoryId = pi.trajectoryId || fallbackTrajectoryId || "";
  return `${type}:${stepIndex}:${substepIndex}:${trajectoryId}`;
}

/**
 * Optionless cards (e.g. run_command or approval with empty options[]) remain actionable.
 */
export function isActionableInteraction(pi) {
  return Boolean(pi && typeof pi === "object" && !pi.dismissed);
}

export function normalizePendingInteraction(pi, fallbackTrajectoryId = "") {
  if (!isActionableInteraction(pi)) return null;
  const trajectoryId = pi.trajectoryId || fallbackTrajectoryId || "";
  const stepIndex = pi.stepIndex ?? 0;
  const substepIndex = pi.substepIndex || 0;
  const options = Array.isArray(pi.options) ? pi.options.map((o) => ({ ...o })) : [];
  const questions = Array.isArray(pi.questions)
    ? pi.questions.map((q) => ({
        ...q,
        options: Array.isArray(q.options) ? q.options.map((o) => ({ ...o })) : [],
      }))
    : [];
  const normalized = {
    type: pi.type || "approval",
    stepIndex,
    substepIndex,
    trajectoryId,
    title: pi.title || "",
    description: pi.description || "",
    target: pi.target || "",
    toolArguments: pi.toolArguments || "",
    suggestedDirectoryScope: pi.suggestedDirectoryScope || "",
    options,
    hasWriteIn: Boolean(pi.hasWriteIn),
    writeInLabel: pi.writeInLabel || "",
    defaultOptionId: pi.defaultOptionId || "",
    questions,
    isMultiSelect: Boolean(pi.isMultiSelect),
    riskLevel: pi.riskLevel || null,
    riskReason: pi.riskReason || null,
    dismissed: Boolean(pi.dismissed),
    key: interactionDedupKey({ ...pi, stepIndex, substepIndex, trajectoryId }, fallbackTrajectoryId),
  };
  return normalized;
}

function extractWorkspacePaths(summary) {
  const meta = summary?.trajectoryMetadata || {};
  const workspaceUris = [];
  const paths = [];
  const workspaces = [];

  const pushUri = (u) => {
    if (typeof u !== "string" || !u) return;
    workspaceUris.push(u);
    if (u.startsWith("file://")) {
      const p = fileUriToPath(u);
      if (p) paths.push(p);
    }
  };

  if (Array.isArray(meta.workspaceUris)) {
    for (const u of meta.workspaceUris) pushUri(u);
  }

  const allWs = [
    ...(Array.isArray(summary?.workspaces) ? summary.workspaces : []),
    ...(Array.isArray(meta.workspaces) ? meta.workspaces : []),
  ];

  for (const w of allWs) {
    if (!w || typeof w !== "object") continue;
    const folderUri = typeof w.workspaceFolderAbsoluteUri === "string" ? w.workspaceFolderAbsoluteUri : "";
    const gitRootUri = typeof w.gitRootAbsoluteUri === "string" ? w.gitRootAbsoluteUri : "";
    if (folderUri) pushUri(folderUri);
    if (gitRootUri) pushUri(gitRootUri);
    workspaces.push({
      workspaceFolderAbsoluteUri: folderUri || null,
      gitRootAbsoluteUri: gitRootUri || null,
      folderPath: folderUri ? fileUriToPath(folderUri) : null,
      gitRootPath: gitRootUri ? fileUriToPath(gitRootUri) : null,
      branchName: w.branchName || null,
    });
  }

  return {
    workspaceUris: [...new Set(workspaceUris)],
    paths: [...new Set(paths)],
    workspaces,
  };
}

export function normalizeSessionSummary(id, s = {}) {
  const { workspaceUris, paths, workspaces } = extractWorkspacePaths(s);
  const resolvedStatus = resolveCascadeStatus(s);
  const title = s.annotations?.title || s.summary || s.title || "(untitled)";

  return {
    id,
    cascadeId: id,
    trajectoryId: s.trajectoryId || "",
    title,
    status: resolvedStatus,
    resolvedStatus,
    rawStatus: s.status || "",
    needsInput: Boolean(s.needsInput),
    actionKind: s.actionKind || null,
    isWorking: Boolean(s.isWorking),
    hasRunningTasks: Boolean(s.hasRunningTasks),
    hasError: Boolean(s.hasError),
    errorMessage: s.errorMessage || null,
    isUnread: Boolean(s.isUnread),
    triageBucket: s.triageBucket || null,
    workspaceName: s.workspaceName || null,
    repoName: s.repoName || null,
    currentBranch: s.currentBranch || null,
    environmentKind: s.environmentKind || null,
    stepCount: Number(s.stepCount || 0),
    lastModifiedTime: s.lastModifiedTime || s.lastUserInputTime || s.createdTime || "",
    createdTime: s.createdTime || "",
    workspaces,
    workspaceUris,
    paths,
  };
}

export function summariesToSessions(data) {
  const map = data?.trajectorySummaries || {};
  const list = [];
  for (const [id, s] of Object.entries(map)) {
    if (!s || typeof s !== "object") continue;
    if (isSubagentTrajectory(id, s)) continue;
    list.push(normalizeSessionSummary(id, s));
  }
  list.sort((a, b) => String(b.lastModifiedTime).localeCompare(String(a.lastModifiedTime)));
  return list;
}

export function normalizeMessage(m = {}) {
  const type = m.type || (m.role === "user" ? "user" : "agent");
  const text = typeof m.text === "string" ? m.text : typeof m.content === "string" ? m.content : "";
  const id = m.id || `${type}-${m.stepIndex ?? "x"}`;
  const out = {
    id,
    type,
    role: m.role || (type === "user" ? "user" : "assistant"),
    stepIndex: typeof m.stepIndex === "number" ? m.stepIndex : undefined,
    text,
    content: typeof m.content === "string" ? m.content : text,
    model: m.model || undefined,
    modelName: m.modelName || undefined,
    timestamp: m.timestamp || undefined,
    completedAt: m.completedAt || undefined,
    startedAt: m.startedAt || undefined,
    durationMs: typeof m.durationMs === "number" ? m.durationMs : undefined,
  };

  if (Array.isArray(m.imageUrls) && m.imageUrls.length > 0) out.imageUrls = m.imageUrls;
  if (Array.isArray(m.slashCommands) && m.slashCommands.length > 0) out.slashCommands = m.slashCommands;
  if (typeof m.toolCount === "number") out.toolCount = m.toolCount;
  if (Array.isArray(m.toolNames)) out.toolNames = m.toolNames;
  if (Array.isArray(m.toolDetails)) out.toolDetails = m.toolDetails;
  if (typeof m.focusText === "string" && m.focusText) out.focusText = m.focusText;
  if (typeof m.thinking === "string" && m.thinking) out.thinking = m.thinking;
  if (typeof m.thinkingDuration === "number") out.thinkingDuration = m.thinkingDuration;
  if (Array.isArray(m.thinkingBlocks)) out.thinkingBlocks = m.thinkingBlocks;
  if (m.stepPlan) out.stepPlan = m.stepPlan;
  if (m.subagent) out.subagent = m.subagent;
  if (m.workflow) out.workflow = m.workflow;

  return out;
}

/**
 * Normalize /gateway/cascade/messages or WS stream payload.
 * Explicitly strips heavy `cascadeConfig` and `cascadeConfigRaw`.
 * Preserves raw markdown in `messages[].text`.
 */
export function normalizeMessagesPayload(data = {}, { fallbackTrajectoryId = "" } = {}) {
  const trajectoryId = data.trajectoryId || fallbackTrajectoryId || "";
  const interactionDismissed = Boolean(data.interactionDismissed);
  const pendingInteraction = interactionDismissed
    ? null
    : normalizePendingInteraction(data.pendingInteraction, trajectoryId);
  const proceedDismissed = Boolean(data.proceedDismissed);
  const canProceed = Boolean(data.canProceed && !proceedDismissed);
  const runningTasks = Array.isArray(data.runningTasks) ? data.runningTasks : [];
  const subagents = Array.isArray(data.subagents) ? data.subagents : [];
  const hasRunningSubagents = Boolean(data.hasRunningSubagents);

  const syntheticForStatus = {
    status: data.status,
    resolvedStatus: data.resolvedStatus,
    isWorking: data.isWorking,
    hasRunningSubagents,
    runningTasks,
    pendingInteraction,
    interactionDismissed,
    canProceed,
    proceedDismissed,
    hasError: data.hasError,
    needsInput: data.needsInput,
  };

  const resolvedStatus = resolveCascadeStatus(syntheticForStatus);
  const isBusy = isPayloadBusy(syntheticForStatus);

  const messages = Array.isArray(data.messages) ? data.messages.map(normalizeMessage) : [];
  const queuedMessages = Array.isArray(data.queuedMessages) ? data.queuedMessages : [];

  return {
    cascadeId: data.cascadeId || "",
    trajectoryId,
    title: data.title || "(untitled)",
    status: data.status || "CASCADE_RUN_STATUS_IDLE",
    resolvedStatus,
    isBusy,
    hasError: Boolean(data.hasError),
    errorMessage: data.errorMessage || null,
    duration: data.duration ?? null,
    totalSteps: Number(data.totalSteps || 0),
    totalTools: Number(data.totalTools || 0),
    totalMessages: Number(data.totalMessages ?? messages.length),
    hasMore: Boolean(data.hasMore),
    nextOffset: typeof data.nextOffset === "number" ? data.nextOffset : null,
    incremental: Boolean(data.incremental),
    historyEpoch: data.historyEpoch != null ? String(data.historyEpoch) : null,
    messages,
    queuedMessages,
    queueMode: data.queueMode || null,
    managedQueueEnabled: Boolean(data.managedQueueEnabled),
    deliveryStrategy: data.deliveryStrategy || null,
    activeModel: data.activeModel || null,
    activeModelName: data.activeModelName || data.modelDisplayName || null,
    desktopActiveModel: data.desktopActiveModel || null,
    desktopActiveModelName: data.desktopActiveModelName || null,
    contextMeter: data.contextMeter || null,
    activePlan: data.activePlan || null,
    subagents,
    hasRunningSubagents,
    runningTasks,
    pendingInteraction,
    interactionDismissed,
    canProceed,
    proceedDismissed,
    proceedArtifactUri: data.proceedArtifactUri || null,
    startedAt: data.startedAt || null,
  };
}

/**
 * Merge incremental or streamed messages into an existing message list.
 * Replaces existing messages with the same id in-place (preserving streaming tail edits)
 * and appends unseen messages in order.
 */
export function mergeIncrementalMessages(existing, incoming) {
  const base = Array.isArray(existing) ? existing.slice() : [];
  if (!Array.isArray(incoming) || incoming.length === 0) return base;

  const indexById = new Map();
  for (let i = 0; i < base.length; i++) {
    const id = base[i]?.id;
    if (id) indexById.set(id, i);
  }

  for (const raw of incoming) {
    const msg = normalizeMessage(raw);
    const idx = indexById.get(msg.id);
    if (idx !== undefined) {
      base[idx] = msg;
    } else {
      indexById.set(msg.id, base.length);
      base.push(msg);
    }
  }
  return base;
}

/**
 * Strip accountEmail and any account/oauth/secret fields from /gateway/models payloads.
 */
export function normalizeModelsPayload(data = {}) {
  const models = Array.isArray(data.models)
    ? data.models
        .filter((m) => m && typeof m.id === "string" && m.id.trim())
        .map((m) => ({
          id: m.id,
          name: m.name || m.id,
          provider: m.provider || null,
          enum: m.enum || null,
          supportsImages: Boolean(m.supportsImages),
          thinking: Boolean(m.thinking),
          tag: m.tag || null,
          maxTokens: typeof m.maxTokens === "number" ? m.maxTokens : null,
        }))
    : [];

  return {
    models,
    defaults: data.defaults && typeof data.defaults === "object" ? { ...data.defaults } : {},
    live: Boolean(data.live),
    desktopActiveModel: typeof data.desktopActiveModel === "string" ? data.desktopActiveModel : null,
    desktopActiveModelName: typeof data.desktopActiveModelName === "string" ? data.desktopActiveModelName : null,
  };
}

/**
 * Resolve a model query/id/name to a canonical slug `id` from /gateway/models.
 * Rejects MODEL_PLACEHOLDER_* values and unknown/ambiguous names.
 */
export function resolveCanonicalModel(query, models) {
  const raw = String(query || "").trim();
  if (!raw) {
    throw new GatewayError("model query is empty", { code: "invalid_model" });
  }
  if (/^MODEL_PLACEHOLDER_/i.test(raw)) {
    throw new GatewayError(
      `invalid model "${raw}": pass canonical model slug id (not MODEL_PLACEHOLDER_*)`,
      { code: "invalid_model" }
    );
  }
  const list = Array.isArray(models) ? models : [];
  if (list.length === 0) {
    throw new GatewayError(`no models available to validate "${raw}"`, { code: "invalid_model" });
  }

  const exactId = list.find((m) => m.id === raw);
  if (exactId) return { id: exactId.id, name: exactId.name || exactId.id, model: exactId };

  const lower = raw.toLowerCase();
  const exactCi = list.filter(
    (m) => m.id.toLowerCase() === lower || String(m.name || "").toLowerCase() === lower
  );
  if (exactCi.length === 1) {
    return { id: exactCi[0].id, name: exactCi[0].name || exactCi[0].id, model: exactCi[0] };
  }

  const partial = list.filter(
    (m) => m.id.toLowerCase().includes(lower) || String(m.name || "").toLowerCase().includes(lower)
  );
  if (partial.length === 1) {
    return { id: partial[0].id, name: partial[0].name || partial[0].id, model: partial[0] };
  }
  if (partial.length > 1) {
    throw new GatewayError(
      `ambiguous model "${raw}": matches ${partial.map((m) => m.id).join(", ")}`,
      { code: "invalid_model" }
    );
  }

  throw new GatewayError(`model not found: "${raw}"`, { code: "invalid_model" });
}

export function normalizeSlashCommands(data = {}) {
  const raw = Array.isArray(data.commands) ? data.commands : [];
  const commands = raw
    .filter((c) => c && typeof c.name === "string" && c.name.trim())
    .map((c) => ({
      name: c.name,
      title: c.title || c.name,
      description: c.description || "",
      icon: c.icon || null,
      kind: c.kind || "system",
      usageCount: typeof c.usageCount === "number" ? c.usageCount : 0,
    }));
  const byLower = new Map(commands.map((c) => [c.name.toLowerCase(), c]));
  return { commands, byLower };
}

/**
 * Build SendUserCascadeMessage `items` from user text + known slash commands.
 * Matches command names case-insensitively while emitting canonical `cmd.name`.
 */
export function buildSendItems(text, slashCommandsMap) {
  const raw = String(text ?? "");
  const m = raw.match(/^\/([a-zA-Z0-9_.:-]+)(?:\s+([\s\S]*))?$/);
  if (m && slashCommandsMap) {
    const lookupKey = m[1].toLowerCase();
    const cmd = slashCommandsMap instanceof Map ? slashCommandsMap.get(lookupKey) : slashCommandsMap[lookupKey];
    if (cmd && cmd.name) {
      const rest = (m[2] || "").trim();
      const items = [{ item: { slashCommand: { info: { name: cmd.name } } } }];
      if (rest) items.push({ text: " " + rest });
      return {
        items,
        isSlash: true,
        slashCommand: cmd,
        display: rest ? `/${cmd.name} ${rest}` : `/${cmd.name}`,
      };
    }
  }
  return {
    items: [{ text: raw }],
    isSlash: false,
    slashCommand: null,
    display: raw,
  };
}

export function normalizeStatusPayload(data = {}) {
  const summary = data.summary || {};
  const upstream = data.upstream || {};
  return {
    status: data.status || "unknown",
    os: data.os || null,
    platform: data.platform || null,
    gatewayId: data.gateway_id || null,
    gatewayName: data.gateway_name || null,
    gatewayVersion: data.gateway_version || null,
    gatewayArch: data.gateway_arch || null,
    upstream: {
      isHealthy: Boolean(upstream.is_healthy),
      is_healthy: Boolean(upstream.is_healthy),
      pid: upstream.pid ?? null,
      port: upstream.port ?? null,
      scheme: upstream.scheme || null,
      discoveredAt: upstream.discovered_at || null,
    },
    summary: {
      runningCount: Number(summary.running_count || 0),
      actionCount: Number(summary.action_count || 0),
      unreadCount: Number(summary.unread_count || 0),
      pendingCount: Number(summary.pending_count || 0),
      errorCount: Number(summary.error_count || 0),
      queuedCount: Number(summary.queued_count || 0),
      totalActive: Number(summary.total_active || 0),
      running_count: Number(summary.running_count || 0),
      action_count: Number(summary.action_count || 0),
      unread_count: Number(summary.unread_count || 0),
      pending_count: Number(summary.pending_count || 0),
      error_count: Number(summary.error_count || 0),
      queued_count: Number(summary.queued_count || 0),
      total_active: Number(summary.total_active || 0),
    },
    unifiedCursor: data.unified_cursor || null,
    unified_cursor: data.unified_cursor || null,
    compat: data.compat || null,
    timestamp: data.timestamp || null,
  };
}

export function formatAge(ts, nowMs = Date.now()) {
  if (!ts) return "";
  const ms = typeof ts === "number" ? ts : Date.parse(ts);
  if (!Number.isFinite(ms)) return "";
  const sec = Math.max(0, Math.floor((nowMs - ms) / 1000));
  if (sec < 60) return `${sec}s ago`;
  if (sec < 3600) return `${Math.floor(sec / 60)}m ago`;
  if (sec < 86400) return `${Math.floor(sec / 3600)}h ago`;
  return `${Math.floor(sec / 86400)}d ago`;
}

export function truncateText(s, maxLen) {
  const str = String(s || "").replace(/\s+/g, " ").trim();
  if (!maxLen || maxLen < 2) return str;
  return str.length > maxLen ? str.slice(0, maxLen - 1) + "…" : str;
}
