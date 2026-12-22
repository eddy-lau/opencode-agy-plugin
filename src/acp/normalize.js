import { GatewayError } from "./errors.js";
import { basenameFromUri, fileUriToPath } from "./url.js";

export const INTERACTION_TYPES = Object.freeze([
  "run_command",
  "edit_file",
  "fetch_url",
  "permission",
  "approval",
  "ask_question",
  "file_permission",
  "confirm_action",
]);

/**
 * Resolves a human-readable relative age label from an ISO timestamp.
 *
 * @param {string | number | Date | null | undefined} iso
 */
export function formatAge(iso) {
  if (!iso) return "";
  const ms = Date.now() - new Date(iso).getTime();
  if (!Number.isFinite(ms) || ms < 0) return "";
  const s = Math.floor(ms / 1000);
  if (s < 60) return `${s}s`;
  const m = Math.floor(s / 60);
  if (m < 60) return `${m}m`;
  const h = Math.floor(m / 60);
  if (h < 48) return `${h}h`;
  return `${Math.floor(h / 24)}d`;
}

/**
 * Truncates text onto a single line with an ellipsis.
 *
 * @param {string} s
 * @param {number} max
 */
export function truncateText(s, max) {
  const clean = String(s || "").replace(/\s+/g, " ").trim();
  return clean.length > max ? `${clean.slice(0, Math.max(1, max - 1))}…` : clean;
}

/**
 * Normalizes raw status strings into RUNNING / ACTION / ERROR / IDLE.
 *
 * @param {string | null | undefined} rawStatus
 * @param {{ resolvedStatus?: string, needsInput?: boolean, hasError?: boolean, isWorking?: boolean, hasRunningTasks?: boolean }} [hints]
 * @returns {"RUNNING" | "ACTION" | "ERROR" | "IDLE"}
 */
export function normalizeResolvedStatus(rawStatus, hints = {}) {
  const explicit = String(hints.resolvedStatus || "").toUpperCase();
  if (explicit === "RUNNING" || explicit === "ACTION" || explicit === "ERROR" || explicit === "IDLE") {
    return explicit;
  }
  const s = String(rawStatus || "").toUpperCase();
  if (hints.needsInput || s.includes("WAITING") || s.includes("ACTION")) return "ACTION";
  if (hints.isWorking || hints.hasRunningTasks || s.includes("RUNNING")) return "RUNNING";
  if (hints.hasError || s.includes("ERROR") || s.includes("FAILED")) return "ERROR";
  return "IDLE";
}

/**
 * Stable deduplication key for a PendingInteraction.
 *
 * @param {Record<string, any> | null | undefined} pi
 */
export function interactionDedupKey(pi) {
  if (!pi || typeof pi !== "object") return "";
  if (typeof pi.key === "string" && pi.key) return pi.key;
  const type = String(pi.type || "permission");
  const stepIndex = pi.stepIndex ?? "";
  const substepIndex = pi.substepIndex ?? "";
  const trajectoryId = pi.trajectoryId ?? "";
  const target = pi.target ?? "";
  return `${type}:${stepIndex}:${substepIndex}:${trajectoryId || target}`;
}

/**
 * Returns true if a pending interaction should be shown to the user.
 *
 * @param {Record<string, any> | null | undefined} pi
 */
export function isActionableInteraction(pi) {
  if (!pi || typeof pi !== "object") return false;
  const type = String(pi.type || "").trim();
  if (!type) return false;
  return Boolean(
    (Array.isArray(pi.options) && pi.options.length > 0) ||
      (Array.isArray(pi.questions) && pi.questions.length > 0) ||
      pi.hasWriteIn ||
      pi.title ||
      pi.target ||
      pi.description ||
      pi.stepIndex !== undefined
  );
}

/**
 * Normalizes a pending interaction object.
 *
 * @param {Record<string, any> | null | undefined} raw
 * @param {string} [fallbackTrajectoryId]
 */
export function normalizePendingInteraction(raw, fallbackTrajectoryId = "") {
  if (!raw || typeof raw !== "object") return null;
  if (!isActionableInteraction(raw)) return null;

  const trajectoryId = raw.trajectoryId || fallbackTrajectoryId || "";
  const stepIndex = Number.isFinite(Number(raw.stepIndex)) ? Number(raw.stepIndex) : 0;
  const substepIndex =
    raw.substepIndex !== undefined && raw.substepIndex !== null && Number.isFinite(Number(raw.substepIndex))
      ? Number(raw.substepIndex)
      : 0;

  const options = Array.isArray(raw.options)
    ? raw.options.map((opt, idx) => {
        const text = String(opt?.text ?? opt?.label ?? opt?.name ?? opt?.id ?? `Option ${idx + 1}`);
        const kind = typeof opt?.kind === "string" ? opt.kind : undefined;
        const isDeny =
          Boolean(opt?.isDeny) ||
          kind === "reject_once" ||
          kind === "reject_always" ||
          /\b(deny|reject|decline|cancel)\b/i.test(text);
        return {
          id: String(opt?.id ?? opt?.optionId ?? idx + 1),
          text,
          ...(kind ? { kind } : {}),
          isDeny,
          scope: Number.isFinite(Number(opt?.scope)) ? Number(opt.scope) : isDeny ? 0 : 1,
        };
      })
    : [];

  const questions = Array.isArray(raw.questions)
    ? raw.questions.map((q) => ({
        ...(q?.fieldName ? { fieldName: String(q.fieldName) } : {}),
        question: String(q?.question ?? q?.prompt ?? q?.title ?? ""),
        isMultiSelect: Boolean(q?.isMultiSelect),
        hasWriteIn: Boolean(q?.hasWriteIn ?? q?.allowCustom),
        ...(q?.defaultOptionId ? { defaultOptionId: String(q.defaultOptionId) } : {}),
        options: Array.isArray(q?.options)
          ? q.options.map((opt, idx) => ({
              id: String(opt?.id ?? idx + 1),
              text: String(opt?.text ?? opt?.label ?? opt?.id ?? `Option ${idx + 1}`),
              isDeny: Boolean(opt?.isDeny),
              scope: Number.isFinite(Number(opt?.scope)) ? Number(opt.scope) : 0,
            }))
          : [],
      }))
    : [];

  const normalized = {
    type: String(raw.type || "permission"),
    stepIndex,
    substepIndex,
    trajectoryId,
    title: String(raw.title || ""),
    description: String(raw.description || ""),
    target: String(raw.target || ""),
    toolArguments: String(raw.toolArguments || ""),
    suggestedDirectoryScope: String(raw.suggestedDirectoryScope || ""),
    defaultOptionId: String(raw.defaultOptionId || ""),
    hasWriteIn: Boolean(raw.hasWriteIn),
    writeInLabel: String(raw.writeInLabel || ""),
    isMultiSelect: Boolean(raw.isMultiSelect),
    riskLevel: String(raw.riskLevel || ""),
    riskReason: String(raw.riskReason || ""),
    ...(raw.rpcRequestId !== undefined ? { rpcRequestId: raw.rpcRequestId } : {}),
    ...(raw.toolCallId ? { toolCallId: String(raw.toolCallId) } : {}),
    ...(raw.toolName ? { toolName: String(raw.toolName) } : {}),
    ...(Array.isArray(raw.elicitationFields) ? { elicitationFields: raw.elicitationFields } : {}),
    options,
    questions,
  };

  normalized.key = typeof raw.key === "string" && raw.key ? raw.key : interactionDedupKey(normalized);
  return normalized;
}

/**
 * Normalizes a single message while preserving raw markdown text intact.
 *
 * @param {Record<string, any>} m
 * @param {number} [idx]
 */
export function normalizeMessage(m, idx = 0) {
  const type = String(m?.type || (m?.role === "user" ? "user" : "agent"));
  const text = String(m?.text ?? m?.content ?? "");
  const out = {
    id: String(m?.id ?? `${type}-${idx}`),
    type,
    role: String(m?.role || (type === "user" ? "user" : "assistant")),
    text,
    content: text,
    modelName: m?.modelName || null,
    imageUrls: Array.isArray(m?.imageUrls) ? m.imageUrls.filter(Boolean) : [],
    slashCommands: Array.isArray(m?.slashCommands) ? m.slashCommands : [],
  };

  if (m?.timestamp) out.timestamp = m.timestamp;
  if (m?.toolCount !== undefined) out.toolCount = m.toolCount;
  if (Array.isArray(m?.toolNames)) out.toolNames = m.toolNames;
  if (Array.isArray(m?.toolDetails)) out.toolDetails = m.toolDetails;
  if (m?.focusText) out.focusText = String(m.focusText);
  if (m?.thinking) out.thinking = String(m.thinking);
  if (m?.thinkingDuration !== undefined) out.thinkingDuration = m.thinkingDuration;
  if (m?.stepPlan) out.stepPlan = m.stepPlan;
  if (m?.subagent) out.subagent = m.subagent;
  if (m?.workflow) out.workflow = m.workflow;
  return out;
}

/**
 * Normalizes a `MessagesPayload` object.
 *
 * @param {Record<string, any>} raw
 * @param {{ fallbackTrajectoryId?: string }} [opts]
 */
export function normalizeMessagesPayload(raw, opts = {}) {
  const cascadeId = String(raw?.cascadeId || raw?.sessionId || "");
  const trajectoryId = String(raw?.trajectoryId || opts.fallbackTrajectoryId || cascadeId);
  const rawStatus = String(raw?.rawStatus || raw?.status || "");
  const isWorking = Boolean(raw?.isWorking ?? raw?.isBusy);
  const runningTaskCount = Number.isFinite(Number(raw?.runningTaskCount)) ? Number(raw.runningTaskCount) : isWorking ? 1 : 0;
  const hasRunningSubagents = Boolean(raw?.hasRunningSubagents);
  const canProceed = Boolean(raw?.canProceed);
  const proceedArtifactUri = raw?.proceedArtifactUri ? String(raw.proceedArtifactUri) : null;

  const pendingInteraction = normalizePendingInteraction(raw?.pendingInteraction, trajectoryId);
  const isBusy = Boolean(
    isWorking ||
      runningTaskCount > 0 ||
      hasRunningSubagents ||
      rawStatus.toUpperCase().includes("RUNNING")
  );
  const hasError = Boolean(raw?.hasError || raw?.errorMessage || rawStatus.toUpperCase().includes("ERROR"));
  const resolvedStatus = normalizeResolvedStatus(rawStatus, {
    resolvedStatus: raw?.resolvedStatus,
    needsInput: Boolean(pendingInteraction || canProceed),
    hasError,
    isWorking: isBusy,
  });

  const messages = Array.isArray(raw?.messages) ? raw.messages.map((m, i) => normalizeMessage(m, i)) : [];

  return {
    cascadeId,
    trajectoryId,
    title: String(raw?.title || "Untitled").trim() || "Untitled",
    status: resolvedStatus,
    resolvedStatus,
    rawStatus,
    isWorking,
    isBusy,
    hasRunningSubagents,
    runningTaskCount,
    hasError,
    errorMessage: raw?.errorMessage ? String(raw.errorMessage) : null,
    historyEpoch: String(raw?.historyEpoch || "acp-0"),
    incremental: Boolean(raw?.incremental),
    totalMessages: Number.isFinite(Number(raw?.totalMessages)) ? Number(raw.totalMessages) : messages.length,
    totalSteps: Number.isFinite(Number(raw?.totalSteps)) ? Number(raw.totalSteps) : messages.length,
    hasMore: Boolean(raw?.hasMore),
    canProceed,
    proceedArtifactUri,
    messages,
    pendingInteraction,
    queuedMessages: Array.isArray(raw?.queuedMessages) ? raw.queuedMessages : [],
    contextMeter: raw?.contextMeter && typeof raw.contextMeter === "object" ? raw.contextMeter : null,
    activePlan: raw?.activePlan && typeof raw.activePlan === "object" ? raw.activePlan : null,
    ...(raw?.currentModelId ? { currentModelId: String(raw.currentModelId) } : {}),
    ...(raw?.currentModeId ? { currentModeId: String(raw.currentModeId) } : {}),
  };
}

/**
 * Merges an incremental message slice into an existing message list by `id`.
 *
 * @param {Array<Record<string, any>>} existing
 * @param {Array<Record<string, any>>} incoming
 */
export function mergeIncrementalMessages(existing, incoming) {
  const out = Array.isArray(existing) ? [...existing] : [];
  const indexById = new Map();
  for (let i = 0; i < out.length; i++) {
    if (out[i]?.id) indexById.set(out[i].id, i);
  }
  for (let i = 0; i < (incoming || []).length; i++) {
    const norm = normalizeMessage(incoming[i], out.length + i);
    if (norm.id && indexById.has(norm.id)) {
      out[indexById.get(norm.id)] = norm;
    } else {
      indexById.set(norm.id, out.length);
      out.push(norm);
    }
  }
  return out;
}

/**
 * Normalizes a models payload, stripping any accidental email/account metadata.
 *
 * @param {Record<string, any>} raw
 */
export function normalizeModelsPayload(raw) {
  const rawModels = Array.isArray(raw?.models) ? raw.models : [];
  const models = rawModels
    .filter((m) => m && (m.id || m.modelId))
    .map((m) => {
      const id = String(m.id || m.modelId).trim();
      const lower = id.toLowerCase();
      return {
        id,
        name: String(m.name || id).trim(),
        provider: String(
          m.provider || (lower.includes("claude") ? "anthropic" : lower.includes("gemini") ? "google" : "antigravity")
        ),
        supportsImages: m.supportsImages !== false,
        thinking: Boolean(m.thinking ?? (/-(low|medium|high|xhigh|max)$/.test(lower) || lower.includes("orchestrator"))),
        tag: String(m.tag || ""),
        ...(typeof m.maxTokens === "number" ? { maxTokens: m.maxTokens } : { maxTokens: 1_048_576 }),
      };
    });

  return {
    models,
    defaults: raw?.defaults && typeof raw.defaults === "object" ? { ...raw.defaults } : {},
    desktopActiveModel: raw?.desktopActiveModel ? String(raw.desktopActiveModel) : null,
    desktopActiveModelName: raw?.desktopActiveModelName ? String(raw.desktopActiveModelName) : null,
  };
}

/**
 * Parses stdout of official `agy models` into normalized model records.
 * Handles both piped tab-separated (`<id>\t<name>`) and TTY space-aligned output,
 * stripping ANSI escape sequences and spinner carriage returns.
 *
 * @param {string} stdout
 */
export function parseAgyModelsOutput(stdout) {
  // Strip ANSI escape codes and carriage-return spinner frames
  const clean = String(stdout || "")
    .replace(/\x1b\[[0-9;?]*[A-Za-z]/g, "")
    .replace(/\r[^\n]*/g, (seg) => {
      const last = seg.split("\r").pop() || "";
      return last;
    });

  const models = [];
  const seen = new Set();

  for (const rawLine of clean.split("\n")) {
    const line = rawLine.trim();
    if (!line) continue;
    if (/^fetching\b/i.test(line) || /^usage:/i.test(line) || /^available\b/i.test(line)) continue;

    let id = "";
    let name = "";
    if (line.includes("\t")) {
      const parts = line.split("\t").map((p) => p.trim()).filter(Boolean);
      id = parts[0] || "";
      name = parts.slice(1).join(" ") || id;
    } else {
      const m = line.match(/^([a-zA-Z0-9][a-zA-Z0-9._-]{2,})\s{2,}(.+)$/);
      if (!m) continue;
      id = m[1].trim();
      name = m[2].trim();
    }

    if (!id || seen.has(id) || /^MODEL_PLACEHOLDER_/i.test(id)) continue;
    seen.add(id);
    const lower = id.toLowerCase();
    models.push({
      id,
      name: name || id,
      provider: lower.includes("claude") ? "anthropic" : lower.includes("gemini") ? "google" : "antigravity",
      supportsImages: true,
      thinking: /-(low|medium|high|xhigh|max)$/.test(lower) || lower.includes("orchestrator"),
      tag: "",
      maxTokens: 1_048_576,
    });
  }

  return models;
}

/**
 * Resolves a user model query against canonical model IDs.
 * Rejects placeholder enum strings (e.g. `MODEL_PLACEHOLDER_M*`).
 *
 * @param {string} query
 * @param {Array<{ id: string, name?: string }>} models
 */
export function resolveCanonicalModel(query, models) {
  const q = String(query || "").trim();
  if (!q) {
    throw new GatewayError("Model query cannot be empty", { code: "invalid_model" });
  }
  if (/^MODEL_PLACEHOLDER_/i.test(q)) {
    throw new GatewayError(
      `Invalid model "${q}": use a canonical model slug ID (e.g. gemini-4-neon-high), not an internal placeholder`,
      { code: "invalid_model" }
    );
  }
  const list = Array.isArray(models) ? models : [];
  if (list.length === 0) {
    throw new GatewayError("No models available from Antigravity CLI", { code: "invalid_model" });
  }

  const lower = q.toLowerCase();
  const exactId = list.find((m) => m.id.toLowerCase() === lower);
  if (exactId) return exactId;

  const exactName = list.find((m) => String(m.name || "").toLowerCase() === lower);
  if (exactName) return exactName;

  const subMatches = list.filter(
    (m) => m.id.toLowerCase().includes(lower) || String(m.name || "").toLowerCase().includes(lower)
  );
  if (subMatches.length === 1) return subMatches[0];
  if (subMatches.length > 1) {
    const preview = subMatches
      .slice(0, 5)
      .map((m) => m.id)
      .join(", ");
    throw new GatewayError(
      `Ambiguous model "${q}" (${subMatches.length} matches: ${preview}${subMatches.length > 5 ? ", …" : ""})`,
      { code: "invalid_model" }
    );
  }

  throw new GatewayError(
    `Unknown model "${q}". Run /model (or \`agy models\`) to see canonical model IDs.`,
    { code: "invalid_model" }
  );
}

/**
 * Normalizes a slash command list.
 *
 * @param {Record<string, any>} raw
 */
export function normalizeSlashCommands(raw) {
  const list = Array.isArray(raw) ? raw : Array.isArray(raw?.commands) ? raw.commands : [];
  return list
    .filter((c) => c && (c.name || c.title))
    .map((c) => {
      const name = String(c.name || c.title).trim().replace(/^\/+/, "");
      return {
        name,
        title: String(c.title || `/${name}`),
        description: String(c.description || ""),
        kind: String(c.kind || "system"),
      };
    });
}

/**
 * Parses a prompt for a known slash command and canonicalizes its casing.
 *
 * @param {string} text
 * @param {Map<string, { name: string, kind?: string }> | null | undefined} slashCommandMap
 */
export function canonicalizePromptSlash(text, slashCommandMap) {
  const raw = String(text ?? "");
  const trimmed = raw.trim();
  if (trimmed.startsWith("/") && slashCommandMap && slashCommandMap.size > 0) {
    const m = trimmed.match(/^\/([^\s]+)(?:\s+([\s\S]*))?$/);
    if (m) {
      const found = slashCommandMap.get(m[1].toLowerCase());
      if (found) {
        const canonicalName = found.name || m[1];
        const rest = m[2] || "";
        const normalized = rest ? `/${canonicalName} ${rest}` : `/${canonicalName}`;
        return {
          isSlash: true,
          commandName: canonicalName,
          text: normalized,
          display: normalized,
        };
      }
    }
  }
  return {
    isSlash: false,
    commandName: null,
    text: raw,
    display: raw,
  };
}

/**
 * Normalizes a raw ACP session/list entry into a SessionSummary.
 *
 * @param {{ sessionId?: string, id?: string, cwd?: string, title?: string, updatedAt?: string }} raw
 */
export function normalizeSessionSummary(raw) {
  const id = String(raw?.sessionId || raw?.id || "").trim();
  const cwd = raw?.cwd ? fileUriToPath(raw.cwd) || raw.cwd : null;
  const repoName = cwd ? basenameFromUri(cwd) : null;
  return {
    id,
    cascadeId: id,
    trajectoryId: id,
    title: String(raw?.title || "Untitled").trim() || "Untitled",
    status: "IDLE",
    resolvedStatus: "IDLE",
    rawStatus: "ACP_IDLE",
    needsInput: false,
    actionKind: null,
    isWorking: false,
    hasRunningTasks: false,
    hasError: false,
    errorMessage: null,
    isUnread: false,
    triageBucket: null,
    workspaceName: repoName,
    repoName,
    currentBranch: null,
    environmentKind: "local",
    stepCount: 0,
    lastModifiedTime: String(raw?.updatedAt || ""),
    createdTime: String(raw?.updatedAt || ""),
    workspaces: cwd ? [{ path: cwd, gitRoot: null, branchName: null, uri: `file://${encodeURI(cwd)}` }] : [],
    workspaceUris: cwd ? [`file://${encodeURI(cwd)}`] : [],
    paths: cwd ? [cwd] : [],
  };
}
