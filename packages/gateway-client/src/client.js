import { GatewayError, createHttpError, createUnreachableError } from "./errors.js";
import {
  buildSendItems,
  normalizeMessagesPayload,
  normalizeModelsPayload,
  normalizeSlashCommands,
  normalizeStatusPayload,
  resolveCanonicalModel,
  summariesToSessions,
} from "./normalize.js";
import { redactUrl, resolveGatewayUrl, toWorkspaceUri } from "./url.js";
import { openGatewayWebSocket } from "./ws.js";

const CACHE_TTL_MS = 120_000;

export function createClientMessageId(prefix = "mgy") {
  const rand = Math.random().toString(36).slice(2, 8);
  const rand2 = Math.random().toString(36).slice(2, 6);
  return `${prefix}-${Date.now()}-${rand}${rand2}`;
}

export function createGatewayClient(options = {}) {
  const baseUrl = resolveGatewayUrl(options.gatewayUrl, options.env);
  const origin = new URL(baseUrl).origin;
  const interactionSource = options.interactionSource || "mgy-gateway-client";
  const userAgent = options.userAgent || interactionSource;
  const fetchImpl = options.fetchImpl || globalThis.fetch;
  const wsOpenFn = options.wsOpenFn || openGatewayWebSocket;
  const nowFn = options.nowFn || Date.now;

  let modelsCache = null;
  let modelsCacheAt = 0;
  let slashCache = null;
  let slashCacheAt = 0;

  async function requestJson(pathname, reqOpts = {}) {
    const url = pathname.startsWith("http://") || pathname.startsWith("https://")
      ? pathname
      : `${baseUrl}${pathname}`;
    const headers = { ...(reqOpts.headers || {}) };
    if (reqOpts.body !== undefined && !headers["Content-Type"]) {
      headers["Content-Type"] = "application/json";
    }

    let resp;
    try {
      resp = await fetchImpl(url, { ...reqOpts, headers });
    } catch (err) {
      throw createUnreachableError(url, err);
    }

    const text = await resp.text();
    let data = null;
    if (text) {
      try {
        data = JSON.parse(text);
      } catch {
        data = null;
      }
    }

    if (!resp.ok) {
      const rawMsg =
        (data && (data.error?.message || data.error || data.message)) ||
        (text ? text.slice(0, 300) : `HTTP ${resp.status}`);
      const msg = typeof rawMsg === "string" ? rawMsg : JSON.stringify(rawMsg);
      throw createHttpError(resp.status, msg, { url, data });
    }

    return data;
  }

  function rpc(method, body = {}, headers = {}) {
    return requestJson(`/api/exa.language_server_pb.LanguageServerService/${method}`, {
      method: "POST",
      headers: { "Connect-Protocol-Version": "1", ...headers },
      body: JSON.stringify(body),
    });
  }

  async function getStatus() {
    const raw = await requestJson("/gateway/status");
    return normalizeStatusPayload(raw);
  }

  async function listSessions({ includeArchived = false } = {}) {
    const headers = includeArchived ? {} : { "X-Exclude-Archived": "1" };
    const raw = await rpc("GetAllCascadeTrajectories", {}, headers);
    return summariesToSessions(raw);
  }

  async function getMessages(cascadeId, opts = {}) {
    if (!cascadeId) {
      throw new GatewayError("cascadeId is required", { code: "invalid_input" });
    }
    const qs = new URLSearchParams({ cascadeId });
    if (opts.afterOffset !== undefined && opts.afterOffset !== null) {
      // Gateway ignores `limit` when `afterOffset` is supplied; omit `limit` to be explicit.
      qs.set("afterOffset", String(Math.max(0, Math.floor(opts.afterOffset))));
    } else {
      const limit = opts.limit ?? 50;
      qs.set("limit", String(Math.max(1, Math.floor(limit))));
      if (opts.offset !== undefined && opts.offset !== null) {
        qs.set("offset", String(Math.max(0, Math.floor(opts.offset))));
      }
    }
    const raw = await requestJson(`/gateway/cascade/messages?${qs.toString()}`);
    return normalizeMessagesPayload(raw, {
      fallbackTrajectoryId: opts.fallbackTrajectoryId || "",
    });
  }

  async function getModels({ force = false } = {}) {
    const now = nowFn();
    if (!force && modelsCache && now - modelsCacheAt < CACHE_TTL_MS) {
      return modelsCache;
    }
    const raw = await requestJson("/gateway/models");
    modelsCache = normalizeModelsPayload(raw);
    modelsCacheAt = now;
    return modelsCache;
  }

  async function resolveModel(query, { force = false } = {}) {
    const { models } = await getModels({ force });
    return resolveCanonicalModel(query, models);
  }

  async function getSlashCommands({ force = false } = {}) {
    const now = nowFn();
    if (!force && slashCache && now - slashCacheAt < CACHE_TTL_MS) {
      return slashCache;
    }
    try {
      const raw = await requestJson("/gateway/slash-commands");
      slashCache = normalizeSlashCommands(raw);
      slashCacheAt = now;
    } catch (err) {
      if (!slashCache) {
        slashCache = { commands: [], byLower: new Map() };
        slashCacheAt = now;
      } else {
        throw err;
      }
    }
    return slashCache;
  }

  async function buildItems(text) {
    const { byLower } = await getSlashCommands();
    return buildSendItems(text, byLower);
  }

  async function createSession({
    workspaceDir,
    workspaceUri: explicitWorkspaceUri,
    prompt = "",
    model,
    clientMessageId,
  } = {}) {
    const workspaceUri = explicitWorkspaceUri || toWorkspaceUri(workspaceDir || ".");
    let canonicalModel;
    if (model !== undefined && model !== null && String(model).trim() !== "") {
      const resolved = await resolveModel(model);
      canonicalModel = resolved.id;
    }

    const trimmedPrompt = String(prompt ?? "");
    const built = trimmedPrompt.trim()
      ? await buildItems(trimmedPrompt)
      : { items: [], isSlash: false, slashCommand: null, display: "" };

    const createMsgId = clientMessageId || createClientMessageId("mgy-new");
    const newBody = {
      workspaceUri,
      prompt: built.isSlash ? "" : trimmedPrompt,
      ...(canonicalModel ? { model: canonicalModel } : {}),
    };

    const data = await requestJson("/gateway/cascade/new", {
      method: "POST",
      headers: { "X-Client-Message-Id": createMsgId },
      body: JSON.stringify(newBody),
    });

    const cascadeId = data?.cascadeId;
    if (!cascadeId) {
      throw new GatewayError(data?.error || "failed to create session", {
        code: "gateway_error",
        data,
      });
    }

    if (built.isSlash) {
      let followUpMsgId = createClientMessageId("mgy-slash");
      if (followUpMsgId === createMsgId) {
        followUpMsgId = `${followUpMsgId}-2`;
      }
      try {
        await rpc(
          "SendUserCascadeMessage",
          {
            cascadeId,
            items: built.items,
            ...(canonicalModel ? { model: canonicalModel } : {}),
          },
          { "X-Client-Message-Id": followUpMsgId }
        );
      } catch (err) {
        if (err && typeof err === "object") {
          err.cascadeId = cascadeId;
        }
        throw err;
      }
    }

    return {
      cascadeId,
      workspaceUri,
      model: canonicalModel || null,
      isSlash: built.isSlash,
      display: built.display,
      clientMessageId: createMsgId,
    };
  }

  async function sendMessage({
    cascadeId,
    text = "",
    items: explicitItems,
    model,
    deliveryStrategy,
    queueIfBusy = "auto",
    isBusy,
    clientMessageId,
  } = {}) {
    if (!cascadeId) {
      throw new GatewayError("cascadeId is required", { code: "invalid_input" });
    }

    let canonicalModel;
    if (model !== undefined && model !== null && String(model).trim() !== "") {
      const resolved = await resolveModel(model);
      canonicalModel = resolved.id;
    }

    const built = Array.isArray(explicitItems)
      ? { items: explicitItems, isSlash: false, slashCommand: null, display: String(text || "") }
      : await buildItems(text);

    let effectiveStrategy;
    if (typeof deliveryStrategy === "number") {
      effectiveStrategy = deliveryStrategy;
    } else if (queueIfBusy === true || queueIfBusy === "queue") {
      effectiveStrategy = 2; // WHEN_IDLE
    } else if (queueIfBusy === "auto") {
      let currentlyBusy = typeof isBusy === "boolean" ? isBusy : false;
      if (isBusy === undefined) {
        try {
          const latest = await getMessages(cascadeId, { limit: 1 });
          currentlyBusy = latest.isBusy;
        } catch {
          currentlyBusy = false;
        }
      }
      if (currentlyBusy) effectiveStrategy = 2;
    }

    const msgId = clientMessageId || createClientMessageId("mgy-msg");
    const payload = {
      cascadeId,
      items: built.items,
      ...(canonicalModel ? { model: canonicalModel } : {}),
      ...(effectiveStrategy !== undefined ? { deliveryStrategy: effectiveStrategy } : {}),
    };

    await rpc("SendUserCascadeMessage", payload, { "X-Client-Message-Id": msgId });

    return {
      cascadeId,
      queued: effectiveStrategy === 2,
      deliveryStrategy: effectiveStrategy ?? null,
      model: canonicalModel || null,
      isSlash: built.isSlash,
      display: built.display,
      items: built.items,
      clientMessageId: msgId,
    };
  }

  async function submitInteraction({
    cascadeId,
    trajectoryId,
    interaction,
    stepIndex,
    substepIndex,
    type,
    optionId = "",
    allow = false,
    scope = 0,
    target,
    writeInResponse = "",
    skipped = false,
    questionResponses,
    source,
  } = {}) {
    if (!cascadeId) {
      throw new GatewayError("cascadeId is required", { code: "invalid_input" });
    }
    const resolvedTrajectoryId = trajectoryId || interaction?.trajectoryId || "";
    const resolvedStepIndex = stepIndex ?? interaction?.stepIndex ?? 0;
    const resolvedSubstepIndex = substepIndex ?? interaction?.substepIndex ?? 0;
    const resolvedType = type || interaction?.type || "approval";
    const resolvedTarget = target ?? interaction?.target ?? "";

    const body = {
      cascadeId,
      trajectoryId: resolvedTrajectoryId,
      stepIndex: resolvedStepIndex,
      substepIndex: resolvedSubstepIndex,
      type: resolvedType,
      optionId: String(optionId ?? ""),
      allow: Boolean(allow),
      scope: Number(scope ?? 0),
      target: String(resolvedTarget ?? ""),
      writeInResponse: String(writeInResponse ?? ""),
      skipped: Boolean(skipped),
      ...(Array.isArray(questionResponses) ? { questionResponses } : {}),
    };

    const data = await requestJson("/gateway/cascade/interaction", {
      method: "POST",
      headers: { "X-Mgy-Interaction-Source": source || interactionSource },
      body: JSON.stringify(body),
    });

    if (data && data.status === "error") {
      throw new GatewayError(data.error || "interaction submission failed", {
        code: "gateway_error",
        data,
      });
    }

    return data || { ok: true };
  }

  async function proceedPlan({ cascadeId, proceedArtifactUri, model, clientMessageId } = {}) {
    if (!cascadeId) {
      throw new GatewayError("cascadeId is required", { code: "invalid_input" });
    }
    let artifactUri = proceedArtifactUri;
    if (!artifactUri) {
      const snap = await getMessages(cascadeId, { limit: 1 });
      artifactUri = snap.proceedArtifactUri;
    }
    if (!artifactUri) {
      throw new GatewayError("no proceedArtifactUri available for this session", {
        code: "invalid_input",
      });
    }

    let canonicalModel;
    if (model !== undefined && model !== null && String(model).trim() !== "") {
      const resolved = await resolveModel(model);
      canonicalModel = resolved.id;
    }

    const msgId = clientMessageId || createClientMessageId("mgy-proceed");
    await rpc(
      "SendUserCascadeMessage",
      {
        cascadeId,
        ...(canonicalModel ? { model: canonicalModel } : {}),
        items: [],
        artifactComments: [
          {
            artifactUri,
            scope: { case: "fullFile", value: {} },
            approvalStatus: 1,
            comment: "",
          },
        ],
      },
      { "X-Client-Message-Id": msgId }
    );

    return { cascadeId, proceedArtifactUri: artifactUri, clientMessageId: msgId };
  }

  async function dismissProceed({ cascadeId, totalSteps } = {}) {
    if (!cascadeId) {
      throw new GatewayError("cascadeId is required", { code: "invalid_input" });
    }
    return requestJson("/gateway/cascade/proceed/dismiss", {
      method: "POST",
      body: JSON.stringify({
        cascadeId,
        ...(typeof totalSteps === "number" ? { totalSteps } : {}),
      }),
    });
  }

  async function stopCascade(cascadeId) {
    if (!cascadeId) {
      throw new GatewayError("cascadeId is required", { code: "invalid_input" });
    }
    const data = await rpc("ForceStopCascadeTree", { conversationId: cascadeId });
    let state = null;
    try {
      state = await getMessages(cascadeId, { limit: 1 });
    } catch {
      state = null;
    }
    return {
      stoppedConversationIds: Array.isArray(data?.stoppedConversationIds)
        ? data.stoppedConversationIds
        : [],
      state,
    };
  }

  async function stopTask({ cascadeId, stepIndex, taskId } = {}) {
    if (!cascadeId) {
      throw new GatewayError("cascadeId is required", { code: "invalid_input" });
    }
    return requestJson("/gateway/cascade/task/stop", {
      method: "POST",
      body: JSON.stringify({
        cascadeId,
        stepIndex,
        taskId: taskId || `task-${stepIndex}`,
      }),
    });
  }

  async function deleteSession(cascadeId) {
    if (!cascadeId) {
      throw new GatewayError("cascadeId is required", { code: "invalid_input" });
    }
    await rpc("DeleteCascadeTrajectory", { cascadeId });
    return { cascadeId, deleted: true };
  }

  async function getWsTicket() {
    try {
      const data = await requestJson("/api/v1/auth/ws-ticket", { method: "POST" });
      return data?.ticket || null;
    } catch {
      return null;
    }
  }

  async function openCascadeStream(cascadeId, handlers = {}) {
    const ticket = await getWsTicket();
    const qs = new URLSearchParams({
      cascadeId,
      format: "messages",
      progress: "1",
      retry: "1",
    });
    if (ticket) qs.set("ticket", ticket);
    const wsBase = baseUrl.replace(/^http(s?):/, "ws$1:");
    const wsUrl = `${wsBase}/gateway/cascade/stream?${qs.toString()}`;
    return wsOpenFn(wsUrl, {
      ...handlers,
      origin,
      userAgent,
    });
  }

  return {
    baseUrl,
    origin,
    redactedBaseUrl: redactUrl(baseUrl),
    requestJson,
    rpc,
    getStatus,
    listSessions,
    getMessages,
    getModels,
    resolveModel,
    getSlashCommands,
    buildItems,
    createSession,
    sendMessage,
    submitInteraction,
    proceedPlan,
    dismissProceed,
    stopCascade,
    stopTask,
    deleteSession,
    getWsTicket,
    openCascadeStream,
  };
}
