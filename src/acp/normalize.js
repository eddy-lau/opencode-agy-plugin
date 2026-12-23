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
        ...(q?.fieldType ? { fieldType: String(q.fieldType) } : {}),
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
    ...(Array.isArray(raw.elicitationFieldSpecs) ? { elicitationFieldSpecs: raw.elicitationFieldSpecs } : {}),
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
 * Infers a normalized quota window tag ("5h", "weekly", "daily", etc.) from
 * an official `agy usage` bucket record.
 *
 * @param {string} windowVal
 * @param {string} id
 * @param {string} name
 */
function inferUsageWindow(windowVal, id, name) {
  const raw = String(windowVal || "").trim().toLowerCase();
  if (raw) return raw;
  const combined = `${id || ""} ${name || ""}`.toLowerCase();
  if (/\b(5h|5-?hour|five\s+hour)\b/.test(combined)) return "5h";
  if (/\b(weekly|7d|week)\b/.test(combined)) return "weekly";
  if (/\b(daily|24h|1d|day)\b/.test(combined)) return "daily";
  return "";
}

/**
 * Strips ANSI escape sequences and spinner carriage-return frames from CLI stdout.
 *
 * @param {string} raw
 */
function stripCliSpinnerAndAnsi(raw) {
  return String(raw || "")
    .replace(/\x1b\[[0-9;?]*[A-Za-z]/g, "")
    .replace(/\r[^\n]*/g, (seg) => seg.split("\r").pop() || "");
}

/**
 * Extracts and parses the JSON object from `agy usage --json` stdout, tolerating
 * any leading spinner/log lines.
 *
 * @param {string} clean
 */
function extractJsonObject(clean) {
  const trimmed = clean.trim();
  if (!trimmed) return null;
  try {
    const direct = JSON.parse(trimmed);
    if (direct && typeof direct === "object") return direct;
  } catch {
    // Fall through to line / brace scan
  }
  const lines = trimmed.split("\n").reverse();
  for (const line of lines) {
    const s = line.trim();
    if (!s.startsWith("{") || !s.endsWith("}")) continue;
    try {
      const parsed = JSON.parse(s);
      if (parsed && typeof parsed === "object") return parsed;
    } catch {
      // continue
    }
  }
  const firstBrace = trimmed.indexOf("{");
  const lastBrace = trimmed.lastIndexOf("}");
  if (firstBrace >= 0 && lastBrace > firstBrace) {
    try {
      const parsed = JSON.parse(trimmed.slice(firstBrace, lastBrace + 1));
      if (parsed && typeof parsed === "object") return parsed;
    } catch {
      // ignore
    }
  }
  return null;
}

/**
 * Normalizes a single quota bucket into a stable DTO.
 *
 * @param {Record<string, any>} raw
 * @param {number} idx
 */
function normalizeUsageBucket(raw, idx) {
  const id = String(raw?.id || `bucket-${idx}`).trim();
  const name = String(raw?.name || id).trim();
  const rawFrac =
    typeof raw?.remaining_fraction === "number"
      ? raw.remaining_fraction
      : typeof raw?.remainingFraction === "number"
        ? raw.remainingFraction
        : Number.NaN;
  const clampedFrac = Number.isFinite(rawFrac) ? Math.max(0, Math.min(1, rawFrac)) : 0;
  const remainingPercent = Math.round(clampedFrac * 100);
  const windowTag = inferUsageWindow(raw?.window, id, name);
  const resetTime = String(raw?.reset_time || raw?.resetTime || "").trim();
  const description = String(raw?.description || "").trim();

  return {
    id,
    name,
    ...(windowTag ? { window: windowTag } : {}),
    remainingFraction: clampedFrac,
    remainingPercent,
    ...(resetTime ? { resetTime } : {}),
    ...(description ? { description } : {}),
  };
}

/**
 * Parses tab-separated fallback lines from `agy usage --json` `.response` or plain text output.
 *
 * @param {string} text
 */
function parseUsageTsvFallback(text) {
  const byGroup = new Map();
  let seq = 0;
  for (const rawLine of String(text || "").split("\n")) {
    const line = rawLine.trim();
    if (!line || /^quota:?$/i.test(line) || /^fetching\b/i.test(line)) continue;
    let parts = line.includes("\t")
      ? line.split("\t").map((p) => p.trim())
      : line.split(/\s{2,}/).map((p) => p.trim());
    parts = parts.filter((p, i) => p.length > 0 || i < 3);
    if (parts.length < 3) continue;
    const groupName = parts[0];
    const bucketName = parts[1];
    const pctMatch = String(parts[2] || "").match(/(\d+(?:\.\d+)?)\s*%/);
    if (!groupName || !bucketName || !pctMatch) continue;
    const pct = Math.max(0, Math.min(100, Number(pctMatch[1])));
    const fraction = pct / 100;
    const resetRaw = (parts[3] || "").trim();
    const resetTime = resetRaw && Number.isFinite(Date.parse(resetRaw)) ? resetRaw : "";
    const win = inferUsageWindow("", "", bucketName);
    const slug = `${groupName}-${win || seq}`.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "");
    seq += 1;

    let group = byGroup.get(groupName);
    if (!group) {
      group = { name: groupName, buckets: [] };
      byGroup.set(groupName, group);
    }
    group.buckets.push({
      id: slug || `bucket-${seq}`,
      name: bucketName,
      ...(win ? { window: win } : {}),
      remainingFraction: fraction,
      remainingPercent: Math.round(pct),
      ...(resetTime ? { resetTime } : {}),
    });
  }
  return [...byGroup.values()];
}

/**
 * Parses stdout of official `agy usage --json` (or plain `agy usage` fallback)
 * into a normalized account quota usage payload.
 *
 * @param {string} stdout
 * @param {Date} [now]
 */
export function parseAgyUsageOutput(stdout, now = new Date()) {
  const clean = stripCliSpinnerAndAnsi(stdout);
  const fetchedAt = now instanceof Date && Number.isFinite(now.getTime()) ? now.toISOString() : new Date().toISOString();
  const parsed = extractJsonObject(clean);

  if (parsed) {
    const data =
      parsed?.command?.data && typeof parsed.command.data === "object"
        ? parsed.command.data
        : parsed?.data && typeof parsed.data === "object"
          ? parsed.data
          : parsed;

    const description = typeof data?.description === "string" && data.description.trim() ? data.description.trim() : "";
    const rawGroups = Array.isArray(data?.groups) ? data.groups : [];
    const groups = rawGroups
      .filter((g) => g && typeof g === "object" && Array.isArray(g.buckets))
      .map((g, gIdx) => {
        const name = String(g.name || `Group ${gIdx + 1}`).trim();
        const gDesc = typeof g.description === "string" && g.description.trim() ? g.description.trim() : "";
        const buckets = g.buckets
          .filter((b) => b && typeof b === "object")
          .map((b, bIdx) => normalizeUsageBucket(b, bIdx));
        return {
          name,
          ...(gDesc ? { description: gDesc } : {}),
          buckets,
        };
      })
      .filter((g) => g.buckets.length > 0);

    if (groups.length > 0) {
      return {
        groups,
        ...(description ? { description } : {}),
        fetchedAt,
      };
    }

    if (typeof parsed.response === "string" && parsed.response.trim()) {
      const tsvGroups = parseUsageTsvFallback(parsed.response);
      if (tsvGroups.length > 0) {
        return {
          groups: tsvGroups,
          ...(description ? { description } : {}),
          fetchedAt,
        };
      }
    }

    if (parsed.status && String(parsed.status).toUpperCase() !== "SUCCESS") {
      const errMsg = String(parsed.error || parsed.message || parsed.response || `agy usage returned ${parsed.status}`).trim();
      throw new GatewayError(errMsg, {
        code: /auth|login|sign\s*in|unauthenticated/i.test(errMsg) ? "auth_required" : "rpc_error",
      });
    }

    return {
      groups: [],
      ...(description ? { description } : {}),
      fetchedAt,
    };
  }

  const fallbackGroups = parseUsageTsvFallback(clean);
  if (fallbackGroups.length > 0) {
    return {
      groups: fallbackGroups,
      fetchedAt,
    };
  }

  throw new GatewayError("Unable to parse `agy usage --json` output", {
    code: "rpc_error",
  });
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

function splitDiffLines(text) {
  if (!text) return [];
  const normalized = String(text).replace(/\r\n/g, "\n");
  const lines = normalized.split("\n");
  if (lines.length > 0 && lines[lines.length - 1] === "") {
    lines.pop();
  }
  return lines;
}

/**
 * Computes a compact unified diff between `oldText` and `newText` without external dependencies.
 * Gracefully degrades to a bounded hunk summary on very large changed blocks so latency stays tiny.
 *
 * @param {string} filePath
 * @param {string | null | undefined} oldText
 * @param {string | null | undefined} newText
 * @param {{ contextLines?: number, maxOutputLines?: number }} [opts]
 */
export function formatUnifiedDiff(filePath, oldText, newText, opts = {}) {
  const contextLines = Math.max(0, Math.min(8, Number.isFinite(opts.contextLines) ? opts.contextLines : 3));
  const maxOutputLines = Math.max(20, Math.min(500, Number.isFinite(opts.maxOutputLines) ? opts.maxOutputLines : 120));
  const label = String(filePath || "file").trim().replace(/^\/+/, "") || "file";

  const isNewFile = oldText === null || oldText === undefined;
  const oldLines = isNewFile ? [] : splitDiffLines(oldText);
  const newLines = splitDiffLines(newText ?? "");

  if (!isNewFile && oldLines.length === newLines.length && oldLines.every((l, i) => l === newLines[i])) {
    return "";
  }

  const out = [
    `--- ${isNewFile ? "/dev/null" : `a/${label}`}`,
    `+++ b/${label}`,
  ];

  // Trim identical prefix & suffix before computing line edits
  let prefix = 0;
  const minLen = Math.min(oldLines.length, newLines.length);
  while (prefix < minLen && oldLines[prefix] === newLines[prefix]) {
    prefix += 1;
  }

  let suffix = 0;
  while (
    suffix < minLen - prefix &&
    oldLines[oldLines.length - 1 - suffix] === newLines[newLines.length - 1 - suffix]
  ) {
    suffix += 1;
  }

  const midOld = oldLines.slice(prefix, oldLines.length - suffix);
  const midNew = newLines.slice(prefix, newLines.length - suffix);

  /** @type {Array<{ type: " " | "-" | "+", line: string, oldIdx: number, newIdx: number }>} */
  const ops = [];
  for (let i = 0; i < prefix; i++) {
    ops.push({ type: " ", line: oldLines[i], oldIdx: i + 1, newIdx: i + 1 });
  }

  const MAX_LCS_CELLS = 200_000;
  if (midOld.length === 0) {
    for (let j = 0; j < midNew.length; j++) {
      ops.push({ type: "+", line: midNew[j], oldIdx: prefix + 1, newIdx: prefix + j + 1 });
    }
  } else if (midNew.length === 0) {
    for (let i = 0; i < midOld.length; i++) {
      ops.push({ type: "-", line: midOld[i], oldIdx: prefix + i + 1, newIdx: prefix + 1 });
    }
  } else if (midOld.length * midNew.length <= MAX_LCS_CELLS) {
    const m = midOld.length;
    const n = midNew.length;
    const dp = new Int32Array((m + 1) * (n + 1));
    const stride = n + 1;
    for (let i = m - 1; i >= 0; i--) {
      const row = i * stride;
      const nextRow = (i + 1) * stride;
      for (let j = n - 1; j >= 0; j--) {
        if (midOld[i] === midNew[j]) {
          dp[row + j] = dp[nextRow + j + 1] + 1;
        } else {
          const down = dp[nextRow + j];
          const right = dp[row + j + 1];
          dp[row + j] = down >= right ? down : right;
        }
      }
    }
    let i = 0;
    let j = 0;
    while (i < m && j < n) {
      if (midOld[i] === midNew[j]) {
        ops.push({ type: " ", line: midOld[i], oldIdx: prefix + i + 1, newIdx: prefix + j + 1 });
        i += 1;
        j += 1;
      } else if (dp[(i + 1) * stride + j] >= dp[i * stride + j + 1]) {
        ops.push({ type: "-", line: midOld[i], oldIdx: prefix + i + 1, newIdx: prefix + j + 1 });
        i += 1;
      } else {
        ops.push({ type: "+", line: midNew[j], oldIdx: prefix + i + 1, newIdx: prefix + j + 1 });
        j += 1;
      }
    }
    while (i < m) {
      ops.push({ type: "-", line: midOld[i], oldIdx: prefix + i + 1, newIdx: prefix + j + 1 });
      i += 1;
    }
    while (j < n) {
      ops.push({ type: "+", line: midNew[j], oldIdx: prefix + i + 1, newIdx: prefix + j + 1 });
      j += 1;
    }
  } else {
    // Fast bounded fallback for huge changed sections
    for (let i = 0; i < midOld.length; i++) {
      ops.push({ type: "-", line: midOld[i], oldIdx: prefix + i + 1, newIdx: prefix + 1 });
    }
    for (let j = 0; j < midNew.length; j++) {
      ops.push({ type: "+", line: midNew[j], oldIdx: prefix + midOld.length + 1, newIdx: prefix + j + 1 });
    }
  }

  for (let k = 0; k < suffix; k++) {
    const oi = oldLines.length - suffix + k;
    const ni = newLines.length - suffix + k;
    ops.push({ type: " ", line: oldLines[oi], oldIdx: oi + 1, newIdx: ni + 1 });
  }

  // Group changed operations into unified hunks with `contextLines` surrounding context
  const changeIndices = [];
  for (let idx = 0; idx < ops.length; idx++) {
    if (ops[idx].type !== " ") changeIndices.push(idx);
  }
  if (changeIndices.length === 0) return "";

  /** @type {Array<[number, number]>} */
  const ranges = [];
  let rStart = Math.max(0, changeIndices[0] - contextLines);
  let rEnd = Math.min(ops.length - 1, changeIndices[0] + contextLines);
  for (let c = 1; c < changeIndices.length; c++) {
    const nextStart = Math.max(0, changeIndices[c] - contextLines);
    const nextEnd = Math.min(ops.length - 1, changeIndices[c] + contextLines);
    if (nextStart <= rEnd + 1) {
      rEnd = Math.max(rEnd, nextEnd);
    } else {
      ranges.push([rStart, rEnd]);
      rStart = nextStart;
      rEnd = nextEnd;
    }
  }
  ranges.push([rStart, rEnd]);

  let truncated = false;
  let remainingLines = 0;
  for (const [start, end] of ranges) {
    const slice = ops.slice(start, end + 1);
    const oldCount = slice.filter((o) => o.type !== "+").length;
    const newCount = slice.filter((o) => o.type !== "-").length;
    const oldStart = oldCount === 0 ? Math.max(0, (slice[0]?.oldIdx ?? 1) - 1) : slice.find((o) => o.type !== "+")?.oldIdx ?? 1;
    const newStart = newCount === 0 ? Math.max(0, (slice[0]?.newIdx ?? 1) - 1) : slice.find((o) => o.type !== "-")?.newIdx ?? 1;

    if (out.length >= maxOutputLines) {
      truncated = true;
      remainingLines += slice.length + 1;
      continue;
    }
    out.push(`@@ -${oldStart},${oldCount} +${newStart},${newCount} @@`);
    for (const op of slice) {
      if (out.length >= maxOutputLines) {
        truncated = true;
        remainingLines += 1;
        continue;
      }
      out.push(`${op.type}${op.line}`);
    }
  }

  if (truncated) {
    out.push(`... (${remainingLines} more diff line${remainingLines === 1 ? "" : "s"} omitted)`);
  }
  return out.join("\n");
}
