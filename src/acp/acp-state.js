import path from "node:path";
import { pathToFileURL } from "node:url";
import { normalizePendingInteraction, truncateText } from "./normalize.js";
import { basenameFromUri, canonicalizePath, fileUriToPath, redactText } from "./url.js";

const DEFAULT_SLASH_COMMANDS = [
  { name: "plan", title: "/plan", description: "Plan carefully before executing a task", kind: "system" },
  { name: "compact", title: "/compact", description: "Compact the conversation to free up context", kind: "system" },
  { name: "goal", title: "/goal", description: "Run until the specified goal is completely finished", kind: "system" },
  { name: "grill-me", title: "/grill-me", description: "Interactive design review before implementing", kind: "system" },
  { name: "boost", title: "/boost", description: "Deep thinking and thorough verification mode", kind: "system" },
  { name: "schedule", title: "/schedule", description: "Run an instruction on a schedule or timer", kind: "system" },
  { name: "browser", title: "/browser", description: "Invoke a browser agent for web tasks", kind: "system" },
  { name: "teamwork", title: "/teamwork", description: "Invoke a team of agents to tackle large projects", kind: "system" },
  { name: "learn", title: "/learn", description: "Capture reusable skills or rules from recent work", kind: "system" },
  { name: "btw", title: "/btw", description: "Ask a side question without derailing the current task", kind: "system" },
  { name: "usage", title: "/usage", description: "View session token usage and account quota", kind: "system" },
];

const MAX_TOOL_OUTPUT_CHARS = 16_384;

function extractTextFromContent(content) {
  if (!content) return "";
  if (typeof content === "string") return content;
  if (Array.isArray(content)) {
    return content.map(extractTextFromContent).filter(Boolean).join("\n");
  }
  if (typeof content === "object") {
    if (content.type === "text" && typeof content.text === "string") return content.text;
    if (content.type === "content" && content.content) return extractTextFromContent(content.content);
    if (content.type === "image") {
      const mime = content.mimeType ? String(content.mimeType) : "image";
      return `[Image: ${mime}]`;
    }
    if (content.type === "audio") {
      const mime = content.mimeType ? String(content.mimeType) : "audio";
      return `[Audio: ${mime}]`;
    }
    if (content.type === "resource" && content.resource && typeof content.resource === "object") {
      const uri = content.resource.uri ? String(content.resource.uri) : "";
      const label = uri ? basenameFromUri(uri) || uri : content.resource.mimeType || "resource";
      return `[Resource: ${label}]`;
    }
    if (content.type === "resource_link") {
      const label = content.name || (content.uri ? basenameFromUri(String(content.uri)) : "") || "resource";
      return `[Link: ${label}]`;
    }
    if (content.type === "diff") {
      const p = content.path ? path.basename(String(content.path)) : "file";
      return `diff ${p}`;
    }
    if (typeof content.text === "string") return content.text;
  }
  return "";
}

function summarizePromptBlocks(blocks) {
  const texts = [];
  const mediaLabels = [];
  const imageUrls = [];

  for (const b of Array.isArray(blocks) ? blocks : []) {
    if (!b || typeof b !== "object") continue;
    if (b.type === "text" && typeof b.text === "string") {
      if (b.text) texts.push(b.text);
    } else if (b.type === "image") {
      const mime = String(b.mimeType || "image");
      mediaLabels.push(`[Image: ${mime}]`);
      imageUrls.push(typeof b.uri === "string" && b.uri ? b.uri : `inline:${mime}`);
    } else if (b.type === "audio") {
      mediaLabels.push(`[Audio: ${String(b.mimeType || "audio")}]`);
    } else if (b.type === "resource" && b.resource && typeof b.resource === "object") {
      const uri = typeof b.resource.uri === "string" ? b.resource.uri : "";
      const label = uri ? basenameFromUri(uri) || uri : String(b.resource.mimeType || "file");
      mediaLabels.push(`[Attached: ${label}]`);
    } else if (b.type === "resource_link") {
      const label =
        (typeof b.name === "string" && b.name) ||
        (typeof b.uri === "string" ? basenameFromUri(b.uri) || b.uri : "file");
      mediaLabels.push(`[Attached: ${label}]`);
    }
  }

  const textBody = texts.join("\n\n").trim();
  const display =
    textBody && mediaLabels.length > 0
      ? `${textBody}\n${mediaLabels.join(" ")}`
      : textBody || mediaLabels.join(" ");
  return { display, imageUrls };
}

function extractRawOutputText(rawOutput) {
  if (rawOutput === null || rawOutput === undefined) return "";
  if (typeof rawOutput === "string") return rawOutput;
  if (typeof rawOutput === "object") {
    const parts = [];
    if (typeof rawOutput.stdout === "string" && rawOutput.stdout.trim()) parts.push(rawOutput.stdout);
    if (typeof rawOutput.stderr === "string" && rawOutput.stderr.trim()) parts.push(rawOutput.stderr);
    if (parts.length > 0) return parts.join("\n");
    for (const key of ["output", "text", "content", "result", "message"]) {
      if (typeof rawOutput[key] === "string" && rawOutput[key].trim()) {
        return rawOutput[key];
      }
    }
  }
  return "";
}

function appendBoundedOutput(existing, incoming, maxChars = MAX_TOOL_OUTPUT_CHARS) {
  const clean = redactText(String(incoming || "")).trimEnd();
  if (!clean) return existing;
  if (!existing) {
    return clean.length > maxChars ? `${clean.slice(0, maxChars)}\n… (truncated)` : clean;
  }
  if (existing === clean || existing.endsWith(clean)) return existing;
  if (clean.startsWith(existing)) {
    return clean.length > maxChars ? `${clean.slice(0, maxChars)}\n… (truncated)` : clean;
  }
  const combined = `${existing}\n${clean}`;
  return combined.length > maxChars ? `${combined.slice(0, maxChars)}\n… (truncated)` : combined;
}

function extractFileInfoFromTool(update) {
  const locs = Array.isArray(update?.locations) ? update.locations : [];
  for (const loc of locs) {
    if (loc && typeof loc.path === "string" && loc.path.trim()) {
      const clean = loc.path.trim();
      const fileUri = clean.startsWith("file://")
        ? clean
        : path.isAbsolute(clean)
          ? pathToFileURL(clean).href
          : undefined;
      return {
        fileUri,
        fileName: path.basename(clean),
        startLine: typeof loc.line === "number" ? loc.line : undefined,
        endLine: undefined,
      };
    }
  }

  const input =
    (update?.rawInput && typeof update.rawInput === "object" ? update.rawInput : null) ||
    (update?.args && typeof update.args === "object" ? update.args : null) ||
    {};

  const rawPath =
    input.Path ||
    input.AbsolutePath ||
    input.TargetFile ||
    input.FilePath ||
    input.SearchPath ||
    input.DirectoryPath ||
    input.path ||
    input.file;

  const startLine =
    typeof input.StartLine === "number"
      ? input.StartLine
      : typeof input.startLine === "number"
        ? input.startLine
        : undefined;
  const endLine =
    typeof input.EndLine === "number"
      ? input.EndLine
      : typeof input.endLine === "number"
        ? input.endLine
        : undefined;

  if (typeof rawPath === "string" && rawPath.trim()) {
    const clean = rawPath.trim();
    const fileUri = clean.startsWith("file://")
      ? clean
      : path.isAbsolute(clean)
        ? pathToFileURL(clean).href
        : undefined;
    return {
      fileUri,
      fileName: path.basename(clean),
      startLine,
      endLine,
    };
  }

  return { fileUri: undefined, fileName: undefined, startLine, endLine };
}

function inferToolSummary(update, fileInfo) {
  const input =
    (update?.rawInput && typeof update.rawInput === "object" ? update.rawInput : null) ||
    (update?.args && typeof update.args === "object" ? update.args : null) ||
    {};

  if (typeof update?.title === "string" && update.title.trim()) {
    return update.title.trim();
  }
  if (typeof input.CommandLine === "string" && input.CommandLine.trim()) {
    return input.CommandLine.trim();
  }
  if (typeof input.toolSummary === "string" && input.toolSummary.trim()) {
    return input.toolSummary.trim();
  }
  if (typeof input.Query === "string" && input.Query.trim()) {
    return input.Query.trim();
  }
  if (typeof input.Url === "string" && input.Url.trim()) {
    return input.Url.trim();
  }
  if (fileInfo?.fileName) {
    return fileInfo.fileName;
  }
  return String(update?.name || update?.kind || "tool");
}

function inferPermissionType(toolCall) {
  const name = String(toolCall?.name || "").toLowerCase();
  const kind = String(toolCall?.kind || "").toLowerCase();
  if (kind === "execute" || name.includes("command") || name.includes("shell") || name.includes("terminal")) {
    return "run_command";
  }
  if (kind === "edit" || name.includes("edit") || name.includes("write")) {
    return "edit_file";
  }
  if (kind === "read" || name === "read_file" || name === "view_file") {
    return "read_file";
  }
  if (kind === "fetch" || name.includes("url") || name.includes("web")) {
    return "fetch_url";
  }
  return "permission";
}

function extractPermissionTarget(toolCall) {
  const input =
    (toolCall?.rawInput && typeof toolCall.rawInput === "object" ? toolCall.rawInput : null) ||
    (toolCall?.args && typeof toolCall.args === "object" ? toolCall.args : null) ||
    {};
  if (typeof input.CommandLine === "string" && input.CommandLine.trim()) return input.CommandLine.trim();
  if (typeof input.Path === "string" && input.Path.trim()) return input.Path.trim();
  if (typeof input.TargetFile === "string" && input.TargetFile.trim()) return input.TargetFile.trim();
  if (typeof input.Url === "string" && input.Url.trim()) return input.Url.trim();
  if (Array.isArray(toolCall?.locations) && toolCall.locations[0]?.path) {
    return String(toolCall.locations[0].path);
  }
  return typeof toolCall?.title === "string" ? toolCall.title.trim() : "";
}

function mapAcpPermissionToInteraction(sessionId, rpcRequestId, stepIndex, params) {
  const toolCall = params?.toolCall || {};
  const rawOptions = Array.isArray(params?.options) ? params.options : [];
  const options = rawOptions.map((opt) => {
    const kind = String(opt?.kind || "").toLowerCase();
    const isDeny = kind === "reject_once" || kind === "reject_always";
    const scope = kind === "allow_always" ? 2 : kind === "allow_once" ? 1 : 0;
    return {
      id: String(opt?.optionId ?? ""),
      text: String(opt?.name || opt?.optionId || ""),
      kind,
      isDeny,
      scope,
    };
  });

  const defaultOpt = options.find((o) => !o.isDeny) || options[0] || null;
  const type = inferPermissionType(toolCall);
  const target = extractPermissionTarget(toolCall);
  const toolName = String(toolCall?.name || toolCall?.kind || "action");
  const rawArgs = toolCall?.rawInput || toolCall?.args;
  let toolArguments = "";
  if (rawArgs && typeof rawArgs === "object") {
    try {
      toolArguments = truncateText(redactText(JSON.stringify(rawArgs)), 400);
    } catch {
      toolArguments = "";
    }
  }

  const title =
    type === "run_command"
      ? "Allow running command?"
      : type === "edit_file"
        ? `Allow editing ${target ? path.basename(target) : "file"}?`
        : type === "read_file"
          ? `Allow reading ${target ? path.basename(target) : "file"}?`
          : `Allow ${toolName}?`;

  const description =
    typeof toolCall?.title === "string" && toolCall.title.trim() && toolCall.title.trim() !== target
      ? toolCall.title.trim()
      : "";

  const normalized = normalizePendingInteraction(
    {
      type,
      stepIndex,
      substepIndex: 0,
      trajectoryId: sessionId,
      title,
      description,
      target,
      toolName,
      toolArguments,
      options,
      defaultOptionId: defaultOpt?.id || "",
    },
    sessionId
  );

  if (!normalized) return null;
  // Attach ACP-specific correlation fields cleanly
  return {
    ...normalized,
    rpcRequestId,
    toolCallId: typeof toolCall?.toolCallId === "string" ? toolCall.toolCallId : "",
    key: `acp_perm:${sessionId}:${String(rpcRequestId)}:${toolCall?.toolCallId || stepIndex}`,
  };
}

function extractSchemaChoiceOptions(spec) {
  if (!spec || typeof spec !== "object") {
    return { options: [], enumValues: [], oneOfValues: [] };
  }
  const oneOf = Array.isArray(spec.oneOf) ? spec.oneOf : [];
  const anyOf = Array.isArray(spec.anyOf) ? spec.anyOf : [];
  const taggedChoices = oneOf.length > 0 ? oneOf : anyOf;
  const enumVals = Array.isArray(spec.enum) ? spec.enum : [];
  const enumNames = Array.isArray(spec.enumNames) ? spec.enumNames : [];

  if (taggedChoices.length > 0) {
    const valid = taggedChoices.filter((item) => item && typeof item === "object" && item.const !== undefined);
    if (valid.length > 0) {
      return {
        options: valid.map((item) => ({
          id: String(item.const),
          text: String(item.title || item.const),
          isDeny: false,
          scope: 0,
        })),
        enumValues: [],
        oneOfValues: valid.map((item) => item.const),
      };
    }
  }

  if (enumVals.length > 0) {
    return {
      options: enumVals.map((val, idx) => ({
        id: String(val),
        text: String(enumNames[idx] || val),
        isDeny: false,
        scope: 0,
      })),
      enumValues: enumVals,
      oneOfValues: [],
    };
  }

  return { options: [], enumValues: [], oneOfValues: [] };
}

function findCompanionChoiceQuestionIndex(questions, fieldSpecs, fieldName, spec, requiredSet) {
  if (requiredSet.has(fieldName)) return -1;
  const fieldType = String(spec.type || "string").toLowerCase();
  if (fieldType !== "string") return -1;
  const ownChoices = extractSchemaChoiceOptions(spec);
  if (ownChoices.options.length > 0) return -1;

  // 1. Direct naming convention from `agy acp`: `<parent>_other` (or `_custom` / `_text`)
  const suffixMatch = fieldName.match(/^(.+)_(other|custom|text)$/i);
  if (suffixMatch) {
    const baseName = suffixMatch[1];
    const idx = fieldSpecs.findIndex(
      (fs, i) => fs.name === baseName && !fs.writeInFieldName && (questions[i]?.options?.length || 0) > 0
    );
    if (idx !== -1) return idx;
  }

  // 2. Description convention from `agy acp`: "Optional free-form answer to: <question>"
  const desc = String(spec.description || "").trim();
  const descMatch = desc.match(/^optional free-form answer to:\s*(.+)$/i);
  if (descMatch) {
    const targetText = descMatch[1].trim().toLowerCase();
    for (let i = questions.length - 1; i >= 0; i--) {
      if (fieldSpecs[i]?.writeInFieldName) continue;
      if ((questions[i]?.options?.length || 0) === 0) continue;
      if (String(questions[i]?.question || "").trim().toLowerCase() === targetText) {
        return i;
      }
    }
  }

  return -1;
}

function mapAcpElicitationToInteraction(sessionId, rpcRequestId, stepIndex, params) {
  const message = String(params?.message || "Agent requested input").trim();
  const schema = params?.requestedSchema || {};
  const props = schema?.properties && typeof schema.properties === "object" ? schema.properties : {};
  const requiredSet = new Set(Array.isArray(schema?.required) ? schema.required.map(String) : []);
  const questions = [];
  const fieldSpecs = [];

  for (const [fieldName, fieldSpec] of Object.entries(props)) {
    const spec = fieldSpec && typeof fieldSpec === "object" ? fieldSpec : {};
    const companionIdx = findCompanionChoiceQuestionIndex(questions, fieldSpecs, fieldName, spec, requiredSet);
    if (companionIdx !== -1) {
      questions[companionIdx].hasWriteIn = true;
      fieldSpecs[companionIdx].writeInFieldName = fieldName;
      continue;
    }

    const fieldType = String(spec.type || "string").toLowerCase();
    const isArray = fieldType === "array";
    const itemsSpec = isArray && spec.items && typeof spec.items === "object" ? spec.items : null;
    const itemType = itemsSpec ? String(itemsSpec.type || "string").toLowerCase() : undefined;
    const choiceInfo = isArray ? extractSchemaChoiceOptions(itemsSpec) : extractSchemaChoiceOptions(spec);

    let options = choiceInfo.options;
    let isMultiSelect = isArray && options.length > 0;

    if (!isArray && options.length === 0 && fieldType === "boolean") {
      options = [
        { id: "true", text: "Yes", isDeny: false, scope: 0 },
        { id: "false", text: "No", isDeny: false, scope: 0 },
      ];
    }

    const defaultOptionId =
      spec.default !== undefined && spec.default !== null ? String(spec.default) : undefined;

    questions.push({
      fieldName,
      fieldType,
      question: String(spec.description || spec.title || fieldName),
      isMultiSelect,
      hasWriteIn: options.length === 0,
      ...(defaultOptionId ? { defaultOptionId } : {}),
      options,
    });
    fieldSpecs.push({
      name: fieldName,
      type: fieldType,
      ...(itemType ? { itemType } : {}),
      ...(choiceInfo.enumValues.length > 0 ? { enumValues: choiceInfo.enumValues } : {}),
      ...(choiceInfo.oneOfValues.length > 0 ? { oneOfValues: choiceInfo.oneOfValues } : {}),
    });
  }

  const normalized = normalizePendingInteraction(
    {
      type: "ask_question",
      stepIndex,
      substepIndex: 0,
      trajectoryId: sessionId,
      title: truncateText(message, 80),
      description: message,
      hasWriteIn: questions.length === 0,
      questions,
    },
    sessionId
  );

  if (!normalized) return null;
  return {
    ...normalized,
    rpcRequestId,
    elicitationFields: questions.map((q) => q.fieldName),
    elicitationFieldSpecs: fieldSpecs,
    key: `acp_elicit:${sessionId}:${String(rpcRequestId)}`,
  };
}

/**
 * In-memory live state accumulator for official `agy acp` sessions.
 * Converts ACP notifications & server requests into normalized snapshots
 * consumed by `opencode-agy-plugin`.
 */
export class AcpSessionStore {
  constructor() {
    /** @type {Map<string, any>} */
    this.sessions = new Map();
    /** @type {Map<string, Set<(event: any) => void>>} */
    this.subscribers = new Map();

    /** @type {Array<{ id: string, name: string, provider: string, supportsImages: boolean, thinking: boolean, tag: string, maxTokens?: number }>} */
    this.availableModels = [];
    this.defaultModelId = null;
    this.defaultModelName = null;
    /** @type {Array<{ id: string, name: string, description: string }>} */
    this.availableModes = [];
    this.defaultModeId = "default";
    /** @type {Array<{ name: string, title: string, description: string, kind: string }>} */
    this.availableCommands = [...DEFAULT_SLASH_COMMANDS];
    this.hasLiveCommands = false;
    this._commandsSignature = this._computeCommandsSignature(this.availableCommands);
    /** @type {Set<(commands: Array<{ name: string, title: string, description: string, kind: string }>) => void>} */
    this.commandListeners = new Set();
    /** @type {Array<Record<string, any>>} */
    this.lastConfigOptions = [];
    this.tier = null;
  }

  _computeCommandsSignature(commands) {
    return (Array.isArray(commands) ? commands : [])
      .map((c) => `${c.name}\u0000${c.description || ""}`)
      .join("\n");
  }

  /**
   * Subscribes to live ACP `available_commands_update` catalog changes.
   *
   * @param {(commands: Array<{ name: string, title: string, description: string, kind: string }>) => void} listener
   */
  onCommandsChanged(listener) {
    this.commandListeners.add(listener);
    return () => {
      this.commandListeners.delete(listener);
    };
  }

  /**
   * Subscribes to live updates for a single session.
   * Events: `{ type: "update", snapshot }` | `{ type: "deleted", cascadeId, reason }` | `{ type: "error", cascadeId, error }`
   *
   * @param {string} sessionId
   * @param {(event: any) => void} listener
   */
  subscribe(sessionId, listener) {
    let set = this.subscribers.get(sessionId);
    if (!set) {
      set = new Set();
      this.subscribers.set(sessionId, set);
    }
    set.add(listener);
    return () => {
      const cur = this.subscribers.get(sessionId);
      if (!cur) return;
      cur.delete(listener);
      if (cur.size === 0) this.subscribers.delete(sessionId);
    };
  }

  _emit(sessionId, event) {
    const set = this.subscribers.get(sessionId);
    if (!set || set.size === 0) return;
    for (const fn of [...set]) {
      try {
        fn(event);
      } catch {
        // isolate subscriber errors
      }
    }
  }

  _emitUpdate(sessionId) {
    const snap = this.getSnapshot(sessionId);
    if (snap) {
      this._emit(sessionId, { type: "update", snapshot: snap });
    }
  }

  ensureSession(sessionId, meta = {}) {
    let sess = this.sessions.get(sessionId);
    if (!sess) {
      const cwd = meta.cwd ? canonicalizePath(meta.cwd) : null;
      sess = {
        sessionId,
        cwd,
        title: meta.title || "Untitled",
        updatedAt: meta.updatedAt || new Date().toISOString(),
        createdAt: meta.createdAt || meta.updatedAt || new Date().toISOString(),
        loaded: false,
        loading: false,
        epochCounter: 0,
        historyEpoch: "acp-0",
        seqCounter: 0,
        stepCounter: 0,
        activePromptCount: 0,
        isBusy: false,
        restarting: false,
        lastError: null,
        currentModelId: null,
        currentModeId: this.defaultModeId || "default",
        configOptions: [],
        contextMeter: null,
        activePlan: null,
        messages: [],
        activeMsgType: null,
        activeMsgId: null,
        toolCallsById: new Map(),
        toolMsgIdByToolCallId: new Map(),
        pendingPermissions: [],
        lastOptimisticUserText: null,
      };
      this.sessions.set(sessionId, sess);
    } else {
      if (meta.cwd && !sess.cwd) sess.cwd = canonicalizePath(meta.cwd);
      if (meta.title && meta.title !== "Untitled") sess.title = meta.title;
      if (meta.updatedAt) sess.updatedAt = meta.updatedAt;
    }
    return sess;
  }

  /**
   * Absorbs models, modes, configOptions, and tier returned by `session/new`,
   * `session/load`, or `session/resume`.
   */
  applySessionMeta(sessionId, result) {
    const sess = this.ensureSession(sessionId);
    if (!result || typeof result !== "object") return sess;

    if (result.models && typeof result.models === "object") {
      const avail = Array.isArray(result.models.availableModels) ? result.models.availableModels : [];
      if (avail.length > 0) {
        this.availableModels = avail
          .filter((m) => m && typeof m.modelId === "string" && m.modelId.trim())
          .map((m) => normalizeAcpModelEntry(m.modelId, m.name || m.modelId));
      }
      if (typeof result.models.currentModelId === "string" && result.models.currentModelId) {
        sess.currentModelId = result.models.currentModelId;
        if (!this.defaultModelId) {
          this.defaultModelId = result.models.currentModelId;
          const match = this.availableModels.find((m) => m.id === this.defaultModelId);
          this.defaultModelName = match?.name || this.defaultModelId;
        }
      }
    }

    if (result.modes && typeof result.modes === "object") {
      const availModes = Array.isArray(result.modes.availableModes) ? result.modes.availableModes : [];
      if (availModes.length > 0) {
        this.availableModes = availModes
          .filter((m) => m && typeof m.id === "string")
          .map((m) => ({
            id: m.id,
            name: String(m.name || m.id),
            description: String(m.description || ""),
          }));
      }
      if (typeof result.modes.currentModeId === "string" && result.modes.currentModeId) {
        sess.currentModeId = result.modes.currentModeId;
      }
    }

    if (Array.isArray(result.configOptions)) {
      sess.configOptions = result.configOptions;
      if (result.configOptions.length > 0) {
        this.lastConfigOptions = result.configOptions;
      }
      for (const opt of result.configOptions) {
        if ((opt?.id === "thought_level" || opt?.category === "thought_level") && typeof opt.currentValue === "string") {
          sess.currentThoughtLevel = opt.currentValue;
        }
      }
    }

    if (result._meta?.antigravity?.tier) {
      this.tier = result._meta.antigravity.tier;
    }

    return sess;
  }

  finishSessionResume(sessionId, result) {
    const sess = this.applySessionMeta(sessionId, result);
    sess.loading = false;
    sess.loaded = true;
    this._emitUpdate(sessionId);
    return sess;
  }

  getThoughtLevelInfo(sessionId) {
    const sess = sessionId ? this.sessions.get(sessionId) : null;
    const configs =
      Array.isArray(sess?.configOptions) && sess.configOptions.length > 0
        ? sess.configOptions
        : this.lastConfigOptions;
    const found = configs.find((opt) => opt && (opt.id === "thought_level" || opt.category === "thought_level"));
    if (found && Array.isArray(found.options) && found.options.length > 0) {
      return {
        available: true,
        currentValue:
          typeof sess?.currentThoughtLevel === "string"
            ? sess.currentThoughtLevel
            : typeof found.currentValue === "string"
              ? found.currentValue
              : "",
        options: found.options
          .filter((o) => o && typeof o.value === "string")
          .map((o) => ({
            value: String(o.value),
            name: String(o.name || o.value),
            ...(typeof o.description === "string" && o.description ? { description: o.description } : {}),
          })),
      };
    }
    return {
      available: false,
      currentValue: typeof sess?.currentThoughtLevel === "string" ? sess.currentThoughtLevel : "",
      options: [
        { value: "low", name: "Low" },
        { value: "medium", name: "Medium" },
        { value: "high", name: "High" },
        { value: "xhigh", name: "Extra" },
      ],
    };
  }

  beginSessionLoad(sessionId, meta = {}) {
    const sess = this.ensureSession(sessionId, meta);
    sess.loading = true;
    sess.messages = [];
    sess.activeMsgType = null;
    sess.activeMsgId = null;
    sess.toolCallsById.clear();
    sess.toolMsgIdByToolCallId.clear();
    sess.stepCounter = 0;
    sess.seqCounter = 0;
    sess.lastError = null;
    return sess;
  }

  finishSessionLoad(sessionId, result) {
    const sess = this.applySessionMeta(sessionId, result);
    sess.loading = false;
    sess.loaded = true;
    this._emitUpdate(sessionId);
    return sess;
  }

  failSessionLoad(sessionId) {
    const sess = this.sessions.get(sessionId);
    if (sess) sess.loading = false;
  }

  applySessionCreated(sessionId, meta, result) {
    const sess = this.ensureSession(sessionId, meta);
    sess.loaded = true;
    sess.loading = false;
    this.applySessionMeta(sessionId, result);
    this._emitUpdate(sessionId);
    return sess;
  }

  recordUserPrompt(sessionId, text, promptBlocks = null) {
    const sess = this.ensureSession(sessionId);
    const blockSummary = Array.isArray(promptBlocks) && promptBlocks.length > 0 ? summarizePromptBlocks(promptBlocks) : null;
    const clean = String(text || blockSummary?.display || "");
    const imageUrls = blockSummary?.imageUrls || [];
    sess.lastError = null;
    sess.activePromptCount += 1;
    sess.isBusy = true;
    sess.updatedAt = new Date().toISOString();
    sess.activeMsgType = null;
    sess.activeMsgId = null;

    if (clean || imageUrls.length > 0) {
      const msgId = `user-${++sess.seqCounter}`;
      sess.stepCounter += 1;
      sess.lastOptimisticUserText = clean;
      sess.messages.push({
        id: msgId,
        type: "user",
        role: "user",
        text: clean,
        content: clean,
        modelName: null,
        imageUrls,
        slashCommands: extractSlashCommandMeta(clean),
      });
    }

    this._emitUpdate(sessionId);
    return sess;
  }

  finishPromptTurn(sessionId, { stopReason = null, usage = null, error = null } = {}) {
    const sess = this.sessions.get(sessionId);
    if (!sess) return null;

    sess.activePromptCount = Math.max(0, sess.activePromptCount - 1);
    sess.isBusy = sess.activePromptCount > 0;
    sess.updatedAt = new Date().toISOString();
    sess.activeMsgType = null;
    sess.activeMsgId = null;

    if (usage && typeof usage === "object") {
      this._mergeTurnUsage(sess, usage);
    }

    if (error && !sess.restarting) {
      const errText = redactText(error?.message || String(error));
      sess.lastError = errText;
      sess.messages.push({
        id: `err-${++sess.seqCounter}`,
        type: "error",
        role: "system",
        text: errText,
        content: errText,
      });
      this._emit(sessionId, { type: "error", cascadeId: sessionId, error });
    } else if (stopReason === "cancelled") {
      // Mark any still-running tool calls as cancelled cleanly
      for (const td of sess.toolCallsById.values()) {
        if (td.status === "pending" || td.status === "in_progress") {
          td.status = "cancelled";
        }
      }
      this._refreshAllToolMessages(sess);
    }

    // If no prompt is running anymore, no permission request can still be blocking this turn
    if (!sess.isBusy && sess.pendingPermissions.length > 0) {
      sess.pendingPermissions = [];
    }

    this._emitUpdate(sessionId);
    return sess;
  }

  _mergeTurnUsage(sess, usage) {
    const prev = sess.contextMeter || {};
    const num = (v) => (typeof v === "number" && Number.isFinite(v) ? v : undefined);
    const inputTokens = num(usage.inputTokens);
    const outputTokens = num(usage.outputTokens);
    const cacheReadTokens = num(usage.cachedReadTokens ?? usage.cacheReadTokens);
    const cacheWriteTokens = num(usage.cachedWriteTokens ?? usage.cacheWriteTokens);
    const thinkingTokens = num(usage.thoughtTokens ?? usage.thinkingTokens);
    const totalTokens = num(usage.totalTokens);

    sess.contextMeter = {
      ...prev,
      ...(inputTokens !== undefined ? { inputTokens } : {}),
      ...(outputTokens !== undefined ? { outputTokens } : {}),
      ...(cacheReadTokens !== undefined ? { cacheReadTokens } : {}),
      ...(cacheWriteTokens !== undefined ? { cacheWriteTokens } : {}),
      ...(thinkingTokens !== undefined ? { thinkingTokens } : {}),
      ...(totalTokens !== undefined ? { totalTokens } : {}),
    };
  }

  /**
   * Processes a single ACP `session/update` notification payload.
   *
   * @param {string} sessionId
   * @param {Record<string, any>} update
   */
  applySessionUpdate(sessionId, update) {
    if (!update || typeof update !== "object") return;
    const kind = String(update.sessionUpdate || "");

    if (kind === "available_commands_update") {
      const list = Array.isArray(update.availableCommands) ? update.availableCommands : [];
      if (list.length > 0) {
        const nextCommands = list
          .filter((c) => c && typeof c.name === "string" && c.name.trim())
          .map((c) => {
            const name = String(c.name).trim().replace(/^\/+/, "");
            return {
              name,
              title: `/${name}`,
              description: String(c.description || "").trim(),
              kind: "system",
            };
          });
        if (nextCommands.length > 0) {
          this.availableCommands = nextCommands;
          this.hasLiveCommands = true;
          const nextSig = this._computeCommandsSignature(nextCommands);
          if (nextSig !== this._commandsSignature) {
            this._commandsSignature = nextSig;
            for (const fn of [...this.commandListeners]) {
              try {
                fn([...nextCommands]);
              } catch {
                // isolate listener errors
              }
            }
          }
        }
      }
      return;
    }

    if (!sessionId) return;
    const sess = this.ensureSession(sessionId);
    sess.updatedAt = new Date().toISOString();

    switch (kind) {
      case "user_message_chunk": {
        const chunk = extractTextFromContent(update.content);
        if (!chunk) break;
        // Deduplicate if server echoes the user message we just optimistically recorded
        if (!sess.loading && sess.lastOptimisticUserText && sess.lastOptimisticUserText === chunk) {
          sess.lastOptimisticUserText = null;
          break;
        }
        sess.lastOptimisticUserText = null;
        if (sess.activeMsgType === "user" && sess.messages.length > 0) {
          const tail = sess.messages[sess.messages.length - 1];
          tail.text += chunk;
          tail.content = tail.text;
        } else {
          const msgId = `user-${++sess.seqCounter}`;
          sess.stepCounter += 1;
          sess.messages.push({
            id: msgId,
            type: "user",
            role: "user",
            text: chunk,
            content: chunk,
            modelName: null,
            imageUrls: [],
            slashCommands: extractSlashCommandMeta(chunk),
          });
          sess.activeMsgType = "user";
          sess.activeMsgId = msgId;
        }
        break;
      }

      case "agent_thought_chunk": {
        const chunk = extractTextFromContent(update.content);
        if (!chunk) break;
        const incomingId = typeof update.messageId === "string" ? update.messageId : null;
        if (
          sess.activeMsgType === "thinking" &&
          sess.messages.length > 0 &&
          (!incomingId || sess.activeMsgId === `thought:${incomingId}`)
        ) {
          const tail = sess.messages[sess.messages.length - 1];
          tail.text += chunk;
          tail.content = tail.text;
          tail.thinking = tail.text;
        } else {
          const msgId = incomingId ? `thought:${incomingId}` : `thought-${++sess.seqCounter}`;
          sess.stepCounter += 1;
          sess.messages.push({
            id: msgId,
            type: "thinking",
            role: "assistant",
            text: chunk,
            content: chunk,
            thinking: chunk,
            modelName: this._modelNameFor(sess.currentModelId),
          });
          sess.activeMsgType = "thinking";
          sess.activeMsgId = msgId;
        }
        break;
      }

      case "agent_message_chunk": {
        const chunk = extractTextFromContent(update.content);
        if (!chunk) break;
        const incomingId = typeof update.messageId === "string" ? update.messageId : null;
        if (
          sess.activeMsgType === "agent" &&
          sess.messages.length > 0 &&
          (!incomingId || sess.activeMsgId === `agent:${incomingId}`)
        ) {
          const tail = sess.messages[sess.messages.length - 1];
          tail.text += chunk;
          tail.content = tail.text;
        } else {
          const msgId = incomingId ? `agent:${incomingId}` : `agent-${++sess.seqCounter}`;
          sess.stepCounter += 1;
          sess.messages.push({
            id: msgId,
            type: "agent",
            role: "assistant",
            text: chunk,
            content: chunk,
            modelName: this._modelNameFor(sess.currentModelId),
          });
          sess.activeMsgType = "agent";
          sess.activeMsgId = msgId;
        }
        break;
      }

      case "tool_call":
      case "tool_call_update": {
        this._applyToolCallUpdate(sess, update);
        break;
      }

      case "plan": {
        const entries = Array.isArray(update.entries) ? update.entries : [];
        const items = entries.map((e) => {
          const st = String(e?.status || "pending").toLowerCase();
          return {
            text: String(e?.content || e?.title || "").trim(),
            status: st === "completed" || st === "done" ? "done" : st === "in_progress" ? "in_progress" : "pending",
          };
        });
        const doneCount = items.filter((i) => i.status === "done").length;
        sess.activePlan = {
          items,
          doneCount,
          totalCount: items.length,
        };
        const existingPlan = [...sess.messages].reverse().find((m) => m.type === "step_plan");
        if (existingPlan && sess.activeMsgType === "step_plan") {
          existingPlan.stepPlan = { items };
        } else {
          const msgId = `plan-${++sess.seqCounter}`;
          sess.stepCounter += 1;
          sess.messages.push({
            id: msgId,
            type: "step_plan",
            role: "assistant",
            text: `plan ${doneCount}/${items.length}`,
            content: `plan ${doneCount}/${items.length}`,
            stepPlan: { items },
          });
          sess.activeMsgType = "step_plan";
          sess.activeMsgId = msgId;
        }
        break;
      }

      case "session_info_update": {
        if (typeof update.title === "string" && update.title.trim()) {
          sess.title = update.title.trim();
        }
        if (typeof update.updatedAt === "string" && update.updatedAt.trim()) {
          sess.updatedAt = update.updatedAt.trim();
        }
        break;
      }

      case "usage_update": {
        const used = typeof update.used === "number" && Number.isFinite(update.used) ? update.used : undefined;
        const size = typeof update.size === "number" && Number.isFinite(update.size) ? update.size : undefined;
        const prev = sess.contextMeter || {};
        const nextUsed = used ?? prev.usedTokens;
        const nextMax = size ?? prev.maxTokens;
        const pct =
          typeof nextUsed === "number" && typeof nextMax === "number" && nextMax > 0
            ? (nextUsed / nextMax) * 100
            : prev.percentage;
        sess.contextMeter = {
          ...prev,
          ...(nextUsed !== undefined ? { usedTokens: nextUsed } : {}),
          ...(nextMax !== undefined ? { maxTokens: nextMax } : {}),
          ...(pct !== undefined ? { percentage: pct, isOverflow: pct >= 95 } : {}),
        };
        const turnUsage = update._meta?.antigravity?.turnUsage;
        if (turnUsage && typeof turnUsage === "object") {
          this._mergeTurnUsage(sess, turnUsage);
        }
        break;
      }

      case "current_mode_update": {
        if (typeof update.currentModeId === "string" && update.currentModeId) {
          sess.currentModeId = update.currentModeId;
        }
        break;
      }

      case "config_option_update": {
        if (Array.isArray(update.configOptions)) {
          sess.configOptions = update.configOptions;
          if (update.configOptions.length > 0) {
            this.lastConfigOptions = update.configOptions;
          }
          for (const opt of update.configOptions) {
            if (opt?.id === "mode" && typeof opt.currentValue === "string") {
              sess.currentModeId = opt.currentValue;
            }
            if (
              (opt?.id === "thought_level" || opt?.category === "thought_level") &&
              typeof opt.currentValue === "string"
            ) {
              sess.currentThoughtLevel = opt.currentValue;
            }
          }
        }
        break;
      }

      default:
        break;
    }

    if (!sess.loading) {
      this._emitUpdate(sessionId);
    }
  }

  _applyToolCallUpdate(sess, update) {
    const toolCallId = String(update.toolCallId || `tc-${++sess.seqCounter}`);
    let record = sess.toolCallsById.get(toolCallId);
    const fileInfo = extractFileInfoFromTool(update);
    const isNew = !record;

    if (!record) {
      sess.stepCounter += 1;
      record = {
        toolCallId,
        stepIndex: sess.stepCounter,
        name: String(update.name || update.kind || "tool"),
        kind: String(update.kind || "other"),
        status: String(update.status || "in_progress"),
        summary: inferToolSummary(update, fileInfo),
        fileUri: fileInfo.fileUri,
        fileName: fileInfo.fileName,
        startLine: fileInfo.startLine,
        endLine: fileInfo.endLine,
        startedAt: Date.now(),
        duration: undefined,
        outputText: "",
        diffsByPath: new Map(),
      };
      sess.toolCallsById.set(toolCallId, record);
    } else {
      if (typeof update.name === "string" && update.name) record.name = update.name;
      if (typeof update.kind === "string" && update.kind) record.kind = update.kind;
      if (typeof update.status === "string" && update.status) {
        record.status = update.status;
        if (
          (update.status === "completed" || update.status === "failed" || update.status === "cancelled") &&
          record.duration === undefined
        ) {
          record.duration = Math.max(0, Date.now() - record.startedAt);
        }
      }
      const nextSummary = inferToolSummary(update, fileInfo);
      if (nextSummary && nextSummary !== "tool") record.summary = nextSummary;
      if (fileInfo.fileUri) record.fileUri = fileInfo.fileUri;
      if (fileInfo.fileName) record.fileName = fileInfo.fileName;
      if (fileInfo.startLine !== undefined) record.startLine = fileInfo.startLine;
      if (fileInfo.endLine !== undefined) record.endLine = fileInfo.endLine;
    }

    // Parse ACP tool call content blocks (`diff`, `content`/`text`) and fallback `rawOutput`.
    const contentItems = Array.isArray(update.content) ? update.content : [];
    let sawContentText = false;
    for (const item of contentItems) {
      if (!item || typeof item !== "object") continue;
      if (item.type === "diff") {
        const diffPath = typeof item.path === "string" ? item.path.trim() : record.fileName || "file";
        const oldText = typeof item.oldText === "string" ? item.oldText : null;
        const newText = typeof item.newText === "string" ? item.newText : "";
        record.diffsByPath.set(diffPath, { path: diffPath, oldText, newText });
        if (!record.fileUri && diffPath && path.isAbsolute(diffPath)) {
          record.fileUri = pathToFileURL(diffPath).href;
        }
        if (!record.fileName && diffPath) {
          record.fileName = path.basename(diffPath);
        }
      } else if (item.type === "content" && item.content) {
        const chunk = extractTextFromContent(item.content);
        if (chunk) {
          sawContentText = true;
          record.outputText = appendBoundedOutput(record.outputText, chunk);
        }
      } else if (item.type === "text" && typeof item.text === "string" && item.text) {
        sawContentText = true;
        record.outputText = appendBoundedOutput(record.outputText, item.text);
      }
    }

    if (!sawContentText && update.rawOutput !== undefined && update.rawOutput !== null) {
      const rawText = extractRawOutputText(update.rawOutput);
      if (rawText) {
        record.outputText = appendBoundedOutput(record.outputText, rawText);
      }
    }

    // Attach to existing tools message if this tool call was already placed, or if tail is a tools message
    const existingMsgId = sess.toolMsgIdByToolCallId.get(toolCallId);
    let targetMsg = existingMsgId ? sess.messages.find((m) => m.id === existingMsgId) : null;

    if (!targetMsg && isNew && sess.activeMsgType === "tools" && sess.messages.length > 0) {
      targetMsg = sess.messages[sess.messages.length - 1];
    }

    if (!targetMsg) {
      const msgId = `tools-${++sess.seqCounter}`;
      targetMsg = {
        id: msgId,
        type: "tools",
        role: "assistant",
        text: "",
        content: "",
        toolCount: 0,
        toolNames: [],
        toolDetails: [],
        _toolCallIds: [],
        focusText: "",
      };
      sess.messages.push(targetMsg);
      sess.activeMsgType = "tools";
      sess.activeMsgId = msgId;
    }

    if (!targetMsg._toolCallIds.includes(toolCallId)) {
      targetMsg._toolCallIds.push(toolCallId);
      sess.toolMsgIdByToolCallId.set(toolCallId, targetMsg.id);
    }

    this._refreshToolMessage(sess, targetMsg);
  }

  _refreshToolMessage(sess, msg) {
    const details = [];
    const names = [];
    for (const id of msg._toolCallIds || []) {
      const td = sess.toolCallsById.get(id);
      if (!td) continue;
      names.push(td.name);
      const diffs = td.diffsByPath && td.diffsByPath.size > 0 ? [...td.diffsByPath.values()] : undefined;
      details.push({
        toolCallId: td.toolCallId,
        stepIndex: td.stepIndex,
        name: td.name,
        kind: td.kind,
        status: td.status,
        summary: td.summary,
        ...(td.fileUri ? { fileUri: td.fileUri } : {}),
        ...(td.fileName ? { fileName: td.fileName } : {}),
        ...(td.startLine !== undefined ? { startLine: td.startLine } : {}),
        ...(td.endLine !== undefined ? { endLine: td.endLine } : {}),
        ...(td.duration !== undefined ? { duration: td.duration } : {}),
        ...(td.outputText ? { output: td.outputText } : {}),
        ...(diffs ? { diffs } : {}),
      });
    }
    msg.toolDetails = details;
    msg.toolNames = names;
    msg.toolCount = details.length;
    const latest = details[details.length - 1];
    const unique = [...new Set(names)].slice(0, 4).join(", ");
    msg.text =
      details.length === 1 && latest?.summary
        ? `${latest.name}: ${truncateText(latest.summary, 120)}`
        : `ran ${details.length} tool${details.length === 1 ? "" : "s"}${unique ? ` (${unique})` : ""}`;
    msg.content = msg.text;
    msg.focusText = latest && details.length > 1 ? truncateText(latest.summary, 80) : "";
  }

  _refreshAllToolMessages(sess) {
    for (const msg of sess.messages) {
      if (msg.type === "tools") this._refreshToolMessage(sess, msg);
    }
  }

  registerPermissionRequest(sessionId, rpcRequestId, params) {
    const sess = this.ensureSession(sessionId);
    sess.stepCounter += 1;
    const interaction = mapAcpPermissionToInteraction(sessionId, rpcRequestId, sess.stepCounter, params);
    if (!interaction) return null;
    sess.pendingPermissions.push({
      kind: "permission",
      rpcRequestId,
      params,
      interaction,
    });
    this._emitUpdate(sessionId);
    return interaction;
  }

  registerElicitationRequest(sessionId, rpcRequestId, params) {
    const sess = this.ensureSession(sessionId);
    sess.stepCounter += 1;
    const interaction = mapAcpElicitationToInteraction(sessionId, rpcRequestId, sess.stepCounter, params);
    if (!interaction) return null;
    sess.pendingPermissions.push({
      kind: "elicitation",
      rpcRequestId,
      params,
      interaction,
    });
    this._emitUpdate(sessionId);
    return interaction;
  }

  /**
   * Pops the matching pending permission/elicitation entry for a session.
   *
   * @param {string} sessionId
   * @param {{ rpcRequestId?: string | number, key?: string }} [match]
   */
  takePendingPermission(sessionId, match = {}) {
    const sess = this.sessions.get(sessionId);
    if (!sess || sess.pendingPermissions.length === 0) return null;

    let idx = 0;
    if (match.rpcRequestId !== undefined && match.rpcRequestId !== null) {
      const found = sess.pendingPermissions.findIndex((p) => p.rpcRequestId === match.rpcRequestId);
      if (found >= 0) idx = found;
    } else if (match.key) {
      const found = sess.pendingPermissions.findIndex((p) => p.interaction?.key === match.key);
      if (found >= 0) idx = found;
    }

    const [entry] = sess.pendingPermissions.splice(idx, 1);
    this._emitUpdate(sessionId);
    return entry || null;
  }

  /**
   * Drains all pending permission requests for a session (used on cancel/close).
   *
   * @param {string} sessionId
   */
  drainPendingPermissions(sessionId) {
    const sess = this.sessions.get(sessionId);
    if (!sess || sess.pendingPermissions.length === 0) return [];
    const drained = sess.pendingPermissions.splice(0, sess.pendingPermissions.length);
    this._emitUpdate(sessionId);
    return drained;
  }

  markSessionClosed(sessionId) {
    const sess = this.sessions.get(sessionId);
    if (!sess) return;
    sess.loaded = false;
    sess.loading = false;
    sess.isBusy = false;
    sess.activePromptCount = 0;
    sess.pendingPermissions = [];
  }

  markSessionDeleted(sessionId, reason = "deleted") {
    this.sessions.delete(sessionId);
    this._emit(sessionId, { type: "deleted", cascadeId: sessionId, reason });
  }

  markDisconnected(reason) {
    for (const [sessionId, sess] of this.sessions) {
      sess.loaded = false;
      sess.loading = false;
      if (sess.restarting) {
        sess.isBusy = false;
        sess.activePromptCount = 0;
        sess.pendingPermissions = [];
        continue;
      }
      if (sess.isBusy || sess.pendingPermissions.length > 0) {
        sess.isBusy = false;
        sess.activePromptCount = 0;
        sess.pendingPermissions = [];
        sess.lastError = reason;
        this._emit(sessionId, { type: "error", cascadeId: sessionId, error: new Error(reason) });
        this._emitUpdate(sessionId);
      }
    }
  }

  _modelNameFor(modelId) {
    if (!modelId) return null;
    const found = this.availableModels.find((m) => m.id === modelId);
    return found?.name || modelId;
  }

  /**
   * Builds a normalized `MessagesPayload` snapshot for a session.
   *
   * @param {string} sessionId
   * @param {{ limit?: number }} [opts]
   */
  setSessionRestarting(sessionId, restarting) {
    const sess = this.ensureSession(sessionId);
    sess.restarting = Boolean(restarting);
    if (!sess.restarting) {
      this._emitUpdate(sessionId);
    }
  }

  getSnapshot(sessionId, opts = {}) {
    const sess = this.sessions.get(sessionId);
    if (!sess) return null;

    const pending = sess.pendingPermissions[0]?.interaction || null;
    const isBusy = Boolean(sess.isBusy || sess.restarting);
    const hasError = Boolean(sess.lastError && !isBusy && !pending);
    const resolvedStatus = pending ? "ACTION" : isBusy ? "RUNNING" : hasError ? "ERROR" : "IDLE";

    const allMessages = sess.messages.map((m) => {
      const { _toolCallIds, ...clean } = m;
      return clean;
    });

    const totalMessages = allMessages.length;
    const limit = typeof opts.limit === "number" && opts.limit > 0 ? opts.limit : 0;
    const hasMore = limit > 0 && totalMessages > limit;
    const sliced = hasMore ? allMessages.slice(totalMessages - limit) : allMessages;

    return {
      cascadeId: sessionId,
      trajectoryId: sessionId,
      title: sess.title || "Untitled",
      status: resolvedStatus,
      resolvedStatus,
      rawStatus: isBusy ? "ACP_TURN_RUNNING" : "ACP_IDLE",
      isWorking: isBusy,
      isBusy,
      hasRunningSubagents: false,
      runningTaskCount: isBusy ? 1 : 0,
      hasError,
      errorMessage: sess.lastError || null,
      historyEpoch: sess.historyEpoch,
      incremental: false,
      totalMessages,
      totalSteps: sess.stepCounter || totalMessages,
      hasMore,
      canProceed: false,
      proceedArtifactUri: null,
      messages: sliced,
      pendingInteraction: pending,
      queuedMessages: [],
      contextMeter: sess.contextMeter ? { ...sess.contextMeter } : null,
      activePlan: sess.activePlan ? { ...sess.activePlan } : null,
      currentModelId: sess.currentModelId,
      currentModeId: sess.currentModeId,
      currentThoughtLevel: sess.currentThoughtLevel || null,
    };
  }

  /**
   * Merges an ACP `session/list` entry with any live in-memory state.
   *
   * @param {{ sessionId: string, cwd?: string, title?: string, updatedAt?: string }} raw
   */
  toSessionSummary(raw) {
    const id = String(raw?.sessionId || "").trim();
    const live = this.sessions.get(id);
    const cwd = raw?.cwd ? fileUriToPath(raw.cwd) || canonicalizePath(raw.cwd) : live?.cwd || null;
    const paths = cwd ? [cwd] : [];
    const workspaceUris = cwd ? [pathToFileURL(cwd).href] : [];
    const repoName = cwd ? basenameFromUri(cwd) : null;

    const pending = live?.pendingPermissions?.[0]?.interaction || null;
    const isBusy = Boolean(live?.isBusy || live?.restarting);
    const hasError = Boolean(live?.lastError && !isBusy && !pending);
    const resolvedStatus = pending ? "ACTION" : isBusy ? "RUNNING" : hasError ? "ERROR" : "IDLE";

    return {
      id,
      cascadeId: id,
      trajectoryId: id,
      title: live?.title && live.title !== "Untitled" ? live.title : String(raw?.title || "Untitled").trim() || "Untitled",
      status: resolvedStatus,
      resolvedStatus,
      rawStatus: isBusy ? "ACP_TURN_RUNNING" : "ACP_IDLE",
      needsInput: Boolean(pending),
      actionKind: pending ? pending.type : null,
      isWorking: isBusy,
      hasRunningTasks: isBusy,
      hasError,
      errorMessage: live?.lastError || null,
      isUnread: Boolean(pending),
      triageBucket: pending ? "pending" : isBusy ? "running" : null,
      workspaceName: repoName,
      repoName,
      currentBranch: null,
      environmentKind: "local",
      stepCount: live?.stepCounter || 0,
      lastModifiedTime: live?.updatedAt || raw?.updatedAt || "",
      createdTime: live?.createdAt || raw?.updatedAt || "",
      workspaces: cwd ? [{ path: cwd, gitRoot: null, branchName: null, uri: workspaceUris[0] }] : [],
      workspaceUris,
      paths,
    };
  }

  getSummaryCounts() {
    const counts = { total: this.sessions.size, running: 0, action: 0, error: 0, idle: 0 };
    for (const sess of this.sessions.values()) {
      if (sess.pendingPermissions.length > 0) counts.action += 1;
      else if (sess.isBusy) counts.running += 1;
      else if (sess.lastError) counts.error += 1;
      else counts.idle += 1;
    }
    return counts;
  }
}

export function normalizeAcpModelEntry(modelId, name) {
  const id = String(modelId || "").trim();
  const displayName = String(name || id).trim();
  const lower = id.toLowerCase();
  const provider = lower.includes("claude") ? "anthropic" : lower.includes("gemini") ? "google" : "antigravity";
  const thinking = /-(low|medium|high|xhigh|max)$/.test(lower) || lower.includes("orchestrator");
  return {
    id,
    name: displayName,
    provider,
    supportsImages: true,
    thinking,
    tag: "",
    maxTokens: 1_048_576,
  };
}

function extractSlashCommandMeta(text) {
  const m = String(text || "").trim().match(/^\/([A-Za-z0-9_.:-]+)(?:\s|$)/);
  return m ? [{ name: m[1] }] : [];
}
