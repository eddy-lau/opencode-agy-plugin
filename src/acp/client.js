import { execFile } from "node:child_process";
import { promisify } from "node:util";
import { AcpSessionStore } from "./acp-state.js";
import { AcpTransport } from "./acp-transport.js";
import { GatewayError } from "./errors.js";
import {
  canonicalizePromptSlash,
  normalizeModelsPayload,
  normalizeSlashCommands,
  parseAgyModelsOutput,
  parseAgyUsageOutput,
  resolveCanonicalModel,
} from "./normalize.js";
import { canonicalizePath, redactText, resolveAgyBin, sanitizeAcpChildEnv, toWorkspaceUri } from "./url.js";

const execFileAsync = promisify(execFile);
const VALID_SESSION_ID_RE = /^[A-Za-z0-9][A-Za-z0-9._-]{4,127}$/;

/**
 * Creates a strictly compliant Antigravity CLI client backed solely by the official
 * `agy acp` (Agent Client Protocol, JSON-RPC 2.0 over stdio) server and official
 * `agy models` / `agy conversations clean` CLI subcommands.
 *
 * Works identically in Node 20+ and Bun (pure ESM, zero external dependencies, no Bun.* APIs).
 *
 * @param {{
 *   agyBin?: string,
 *   cwd?: string,
 *   env?: NodeJS.ProcessEnv,
 *   processPerSession?: boolean,
 *   sandbox?: boolean,
 *   dangerouslySkipPermissions?: boolean,
 *   addDirs?: string[],
 *   agent?: string,
 *   logFile?: string,
 *   disableTelemetry?: boolean,
 *   mcpServers?: Array<Record<string, unknown>> | (() => Array<Record<string, unknown>>),
 *   clientName?: string,
 *   clientVersion?: string,
 *   requestTimeoutMs?: number,
 *   spawnFn?: typeof import("node:child_process").spawn,
 *   execFileFn?: (file: string, args: string[], opts?: Record<string, any>) => Promise<{ stdout: string, stderr: string }>,
 *   onWireEvent?: (event: import("./acp-transport.js").AcpWireEvent) => void,
 * }} [options]
 */
export function createAcpClient(options = {}) {
  const env = options.env || process.env;
  const agyBin = resolveAgyBin(options.agyBin, env);
  const defaultCwd = canonicalizePath(options.cwd || process.cwd());
  const configuredAddDirs = Array.isArray(options.addDirs)
    ? [...new Set(options.addDirs.map((d) => String(d || "").trim()).filter(Boolean).map((d) => canonicalizePath(d)))]
    : [];
  let mcpServersSource = options.mcpServers;
  const execFileFn =
    options.execFileFn ||
    ((file, args, opts) =>
      execFileAsync(file, args, {
        env: sanitizeAcpChildEnv(env),
        maxBuffer: 4 * 1024 * 1024,
        ...opts,
      }));

  const store = new AcpSessionStore();
  /** @type {Map<string, Promise<any>>} */
  const inFlightLoads = new Map();
  /** @type {Map<string, string>} */
  const knownCwdBySession = new Map();
  /** @type {Map<string, string>} */
  const knownTitleBySession = new Map();
  /** @type {Map<string, Set<Promise<any>>>} */
  const activeTurnPromisesBySession = new Map();
  /** @type {Map<string, Promise<any>>} */
  const inFlightStops = new Map();

  let modelsFetchedFromCli = false;
  let cachedUsage = null;
  let cachedUsageAt = 0;
  let inFlightUsage = null;
  let settingsReloadPending = false;
  let settingsReloadInFlight = null;
  let pendingSkipPermissions = null;
  const skipPermissionsListeners = new Set();
  const idleListeners = new Set();

  function isWaitingForPermissionError(err) {
    const msg = String(err?.message || err || "");
    return /waiting for a permission or question answer/i.test(msg);
  }

  function trackActiveTurn(cascadeId, promise) {
    let set = activeTurnPromisesBySession.get(cascadeId);
    if (!set) {
      set = new Set();
      activeTurnPromisesBySession.set(cascadeId, set);
    }
    set.add(promise);
    return () => {
      set.delete(promise);
      if (set.size === 0) activeTurnPromisesBySession.delete(cascadeId);
    };
  }

  function waitForPermissionUnlock(cascadeId, toolCallId, timeoutMs = 400) {
    return new Promise((resolve) => {
      let settled = false;
      let unsub = null;
      let timer = null;
      const done = () => {
        if (settled) return;
        settled = true;
        if (timer) clearTimeout(timer);
        if (unsub) {
          try {
            unsub();
          } catch {
            // ignore
          }
        }
        resolve();
      };

      const isUnlocked = () => {
        const sess = store.sessions.get(cascadeId);
        if (!sess || !sess.isBusy) return true;
        if (toolCallId) {
          const td = sess.toolCallsById.get(toolCallId);
          if (td && (td.status === "failed" || td.status === "cancelled" || td.status === "completed")) {
            return true;
          }
        }
        return false;
      };

      if (isUnlocked()) {
        done();
        return;
      }

      unsub = store.subscribe(cascadeId, () => {
        if (isUnlocked()) done();
      });
      timer = setTimeout(done, timeoutMs);
      timer.unref?.();
    });
  }

  const transport = new AcpTransport({
    agyBin,
    cwd: defaultCwd,
    env,
    processPerSession: Boolean(options.processPerSession),
    sandbox: Boolean(options.sandbox),
    dangerouslySkipPermissions: options.dangerouslySkipPermissions === true,
    addDirs: options.addDirs,
    agent: options.agent,
    logFile: options.logFile,
    disableTelemetry: Boolean(options.disableTelemetry),
    clientName: options.clientName || "opencode-agy-plugin",
    clientVersion: options.clientVersion || "0.2.0",
    requestTimeoutMs: options.requestTimeoutMs ?? 30_000,
    spawnFn: options.spawnFn,
    onWireEvent: options.onWireEvent,
    onNotification(method, params) {
      if (method === "session/update" && params && typeof params === "object") {
        store.applySessionUpdate(params.sessionId || "", params.update);
      }
    },
    onServerRequest(id, method, params) {
      const sessionId = typeof params?.sessionId === "string" ? params.sessionId : "";
      if (method === "session/request_permission") {
        const pi = store.registerPermissionRequest(sessionId, id, params);
        if (!pi) {
          transport.respondResult(id, { outcome: { outcome: "cancelled" } }, { method, sessionId });
        }
        return;
      }
      if (method === "elicitation/create") {
        const pi = store.registerElicitationRequest(sessionId, id, params);
        if (!pi) {
          transport.respondResult(id, { action: "cancel" }, { method, sessionId });
        }
        return;
      }
      transport.respondError(id, -32601, `Unsupported client method: ${method}`, { method, sessionId });
    },
    onDisconnect(reason) {
      store.markDisconnected(reason);
      notifyIdleIfNeeded();
    },
  });

  function resolveSessionCwd(cascadeId, explicitCwd) {
    if (explicitCwd) return canonicalizePath(explicitCwd);
    const live = store.sessions.get(cascadeId)?.cwd;
    if (live) return live;
    const known = knownCwdBySession.get(cascadeId);
    if (known) return known;
    return defaultCwd;
  }

  function resolveSessionMcpServers() {
    let raw = [];
    if (typeof mcpServersSource === "function") {
      try {
        const res = mcpServersSource();
        if (Array.isArray(res)) raw = res;
      } catch {
        raw = [];
      }
    } else if (Array.isArray(mcpServersSource)) {
      raw = mcpServersSource;
    }
    if (raw.length === 0) return [];
    const caps = transport.agentCapabilities || {};
    const supportsHttp = Boolean(caps.mcpCapabilities?.http ?? caps.mcp_capabilities?.http ?? true);
    return raw.filter((s) => {
      if (!s || typeof s !== "object") return false;
      if (s.type === "http" && !supportsHttp) return false;
      return true;
    });
  }

  function resolveAdditionalDirectories(primaryCwd, extraDirs) {
    const caps = transport.agentCapabilities || {};
    const sessionCaps = caps.sessionCapabilities || caps.session_capabilities || {};
    if (!sessionCaps.additionalDirectories) return undefined;
    const raw = Array.isArray(extraDirs) ? extraDirs : configuredAddDirs;
    const filtered = raw
      .map((d) => String(d || "").trim())
      .filter(Boolean)
      .map((d) => canonicalizePath(d))
      .filter((d) => d !== primaryCwd);
    const unique = [...new Set(filtered)];
    return unique.length > 0 ? unique : undefined;
  }

  function supportsSessionResume() {
    const caps = transport.agentCapabilities || {};
    const sessionCaps = caps.sessionCapabilities || caps.session_capabilities || {};
    return Boolean(sessionCaps.resume);
  }

  function hasAnyBusySession() {
    for (const sess of store.sessions.values()) {
      if (sess.isBusy || sess.restarting || sess.pendingPermissions.length > 0) return true;
    }
    return false;
  }

  function hasActiveTurns() {
    return activeTurnPromisesBySession.size > 0 || hasAnyBusySession();
  }

  function notifyIdleIfNeeded() {
    if (idleListeners.size === 0 || hasActiveTurns()) return;
    for (const fn of [...idleListeners]) {
      try {
        fn();
      } catch {
        // ignore observer errors
      }
    }
  }

  function onIdle(listener) {
    if (typeof listener !== "function") return () => {};
    idleListeners.add(listener);
    return () => {
      idleListeners.delete(listener);
    };
  }

  function setWireEventListener(listener) {
    transport.setWireEventListener(listener);
  }

  function setMcpServersSource(source) {
    mcpServersSource = source;
  }

  function hasOtherBusySession(excludeCascadeId) {
    for (const [id, sess] of store.sessions.entries()) {
      if (id === excludeCascadeId) continue;
      if (sess.isBusy || sess.restarting || sess.pendingPermissions.length > 0) return true;
    }
    return false;
  }

  function notifySkipPermissionsChanged(event) {
    for (const fn of [...skipPermissionsListeners]) {
      try {
        fn(event);
      } catch {
        // ignore observer errors
      }
    }
  }

  async function maybeApplyPendingRestart() {
    if (settingsReloadInFlight) return;
    if (pendingSkipPermissions === null && !settingsReloadPending) return;
    if (hasAnyBusySession()) return;

    if (pendingSkipPermissions !== null) {
      const targetSkip = pendingSkipPermissions;
      pendingSkipPermissions = null;
      settingsReloadPending = false; // restart reloads settings.json too
      const job = (async () => {
        const res = await transport.setDangerouslySkipPermissions(targetSkip);
        await transport.ensureConnected();
        notifySkipPermissionsChanged({
          skipPermissions: Boolean(res?.skipPermissions ?? targetSkip),
          restarted: Boolean(res?.restarted),
        });
      })()
        .catch(() => {})
        .finally(() => {
          if (settingsReloadInFlight === job) settingsReloadInFlight = null;
        });
      settingsReloadInFlight = job;
      await job;
      return;
    }

    settingsReloadPending = false;
    const job = transport
      .restart("settings.json permissions updated")
      .catch(() => {})
      .finally(() => {
        if (settingsReloadInFlight === job) settingsReloadInFlight = null;
      });
    settingsReloadInFlight = job;
    await job;
  }

  function scheduleSettingsReload() {
    settingsReloadPending = true;
    void maybeApplyPendingRestart().catch(() => {});
  }

  function getPendingDangerouslySkipPermissions() {
    return pendingSkipPermissions;
  }

  function scheduleDangerouslySkipPermissions(enabled) {
    const next = Boolean(enabled);
    if (transport.dangerouslySkipPermissions === next) {
      pendingSkipPermissions = null;
      return;
    }
    pendingSkipPermissions = next;
    void maybeApplyPendingRestart().catch(() => {});
  }

  function onSkipPermissionsChanged(listener) {
    if (typeof listener !== "function") return () => {};
    skipPermissionsListeners.add(listener);
    return () => {
      skipPermissionsListeners.delete(listener);
    };
  }

  /**
   * Explicitly switches the owned `agy acp` subprocess to Google's official
   * `--dangerously-skip-permissions` flag in response to a user clicking
   * `⚠ Dangerously skip permissions` inside a permission prompt.
   *
   * When only this session is active, cancels the blocked turn cleanly,
   * restarts `agy acp --dangerously-skip-permissions` immediately, resumes the
   * conversation via fast `session/resume`, and sends `"Continue."` so every
   * remaining command in the current task runs with zero further prompts.
   *
   * If another session on the shared subprocess is actively running, falls back
   * safely to approving this single action (`allow_once`) and scheduling the
   * restart for when all sessions become idle.
   */
  async function enableDangerouslySkipPermissionsNow({
    cascadeId,
    interaction,
    optionId = "",
    scope = 1,
    continueText = "Continue.",
  } = {}) {
    if (!cascadeId) {
      throw new GatewayError("cascadeId is required", { code: "invalid_params" });
    }

    if (transport.dangerouslySkipPermissions) {
      await submitInteraction({
        cascadeId,
        interaction,
        optionId,
        allow: true,
        scope,
        skipped: false,
      });
      return { ok: true, immediate: false, scheduled: false, skipPermissions: true };
    }

    // Don't interrupt another active session sharing this subprocess
    if (hasOtherBusySession(cascadeId)) {
      await submitInteraction({
        cascadeId,
        interaction,
        optionId,
        allow: true,
        scope,
        skipped: false,
      });
      scheduleDangerouslySkipPermissions(true);
      return { ok: true, immediate: false, scheduled: true, skipPermissions: false };
    }

    store.setSessionRestarting(cascadeId, true);
    try {
      // 1. Cancel the pending permission on the old non-skip subprocess (so the blocked command does not run twice)
      await submitInteraction({
        cascadeId,
        interaction,
        skipped: true,
      });

      // 2. Stop the in-flight turn on the old subprocess cleanly
      await stopCascade(cascadeId).catch(() => {});

      // 3. Immediately restart `agy acp` with official `--dangerously-skip-permissions`
      pendingSkipPermissions = null;
      settingsReloadPending = false;
      const res = await transport.setDangerouslySkipPermissions(true);
      await transport.ensureConnected();
      notifySkipPermissionsChanged({
        skipPermissions: Boolean(res?.skipPermissions ?? true),
        restarted: Boolean(res?.restarted),
      });

      // 4. Resume the exact same conversation on the restarted subprocess and continue immediately
      const sent = await sendMessage({
        cascadeId,
        text: continueText,
        waitForCompletion: false,
      });
      return {
        ok: true,
        immediate: true,
        scheduled: false,
        skipPermissions: Boolean(res?.skipPermissions ?? true),
        turnPromise: sent.turnPromise,
      };
    } finally {
      store.setSessionRestarting(cascadeId, false);
      notifyIdleIfNeeded();
    }
  }

  async function ensureSessionLoaded(cascadeId, { cwd, forceReload = false, preferResume = false } = {}) {
    if (settingsReloadInFlight) {
      await settingsReloadInFlight;
    } else if ((settingsReloadPending || pendingSkipPermissions !== null) && !hasAnyBusySession()) {
      await maybeApplyPendingRestart();
    }
    const existing = store.sessions.get(cascadeId);
    if (existing?.loaded && (!forceReload || existing.isBusy)) {
      return existing;
    }

    const activeLoad = inFlightLoads.get(cascadeId);
    if (activeLoad) {
      await activeLoad;
      return store.sessions.get(cascadeId);
    }

    const targetCwd = resolveSessionCwd(cascadeId, cwd);
    const knownTitle = knownTitleBySession.get(cascadeId);
    const loadPromise = (async () => {
      try {
        await transport.ensureConnected();
        const mcpServers = resolveSessionMcpServers();
        const additionalDirectories = resolveAdditionalDirectories(targetCwd);
        const baseParams = {
          sessionId: cascadeId,
          cwd: targetCwd,
          mcpServers,
          ...(additionalDirectories ? { additionalDirectories } : {}),
        };

        // Fast path: `session/resume` reopens an existing session without replaying full history over stdio.
        if (preferResume && !forceReload && supportsSessionResume()) {
          try {
            const res = await transport.request("session/resume", baseParams, { timeoutMs: 30_000 });
            knownCwdBySession.set(cascadeId, targetCwd);
            if (knownTitle) {
              store.ensureSession(cascadeId, { cwd: targetCwd, title: knownTitle });
            }
            return store.finishSessionResume(cascadeId, res);
          } catch (err) {
            // Fall back cleanly to `session/load` if agent doesn't implement `session/resume`
            if (err?.rpcCode !== -32601) {
              throw err;
            }
          }
        }

        store.beginSessionLoad(cascadeId, { cwd: targetCwd, ...(knownTitle ? { title: knownTitle } : {}) });
        try {
          const res = await transport.request("session/load", baseParams, { timeoutMs: 60_000 });
          knownCwdBySession.set(cascadeId, targetCwd);
          return store.finishSessionLoad(cascadeId, res);
        } catch (err) {
          store.failSessionLoad(cascadeId);
          throw err;
        }
      } finally {
        if (inFlightLoads.get(cascadeId) === loadPromise) {
          inFlightLoads.delete(cascadeId);
        }
      }
    })();

    inFlightLoads.set(cascadeId, loadPromise);
    return loadPromise;
  }

  function buildPromptContentBlocks(promptText, promptBlocks, slashMap) {
    const rawBlocks = Array.isArray(promptBlocks) && promptBlocks.length > 0 ? promptBlocks : null;
    if (rawBlocks) {
      let slashInfo = { isSlash: false, commandName: null, text: "", display: "" };
      let canonicalizedFirstText = false;
      const out = rawBlocks.map((b) => {
        if (!canonicalizedFirstText && b && typeof b === "object" && b.type === "text" && typeof b.text === "string") {
          canonicalizedFirstText = true;
          const built = canonicalizePromptSlash(b.text, slashMap);
          slashInfo = built;
          return { ...b, text: built.text };
        }
        return b;
      });
      return {
        blocks: out,
        text: slashInfo.text || String(promptText ?? ""),
        isSlash: slashInfo.isSlash,
        display: slashInfo.display || String(promptText ?? ""),
      };
    }

    const built = canonicalizePromptSlash(String(promptText ?? ""), slashMap);
    return {
      blocks: built.text ? [{ type: "text", text: built.text }] : [],
      text: built.text,
      isSlash: built.isSlash,
      display: built.display,
    };
  }

  function coerceElicitationValue(rawVal, spec) {
    const str = String(rawVal ?? "").trim();
    const fieldType = String(spec?.type || "string").toLowerCase();
    if (fieldType === "boolean") {
      if (/^(true|yes|y|1)$/i.test(str)) return true;
      if (/^(false|no|n|0)$/i.test(str)) return false;
      return Boolean(str);
    }
    if (fieldType === "integer" || fieldType === "number") {
      const n = Number(str);
      if (Number.isFinite(n)) {
        return fieldType === "integer" ? Math.trunc(n) : n;
      }
      return str;
    }
    const candidates = spec?.oneOfValues || spec?.enumValues;
    if (Array.isArray(candidates)) {
      const exact = candidates.find((v) => String(v) === str);
      if (exact !== undefined) return exact;
    }
    return str;
  }

  function startPromptTurn(
    cascadeId,
    promptText,
    { allowRetryAfterCancel = false, allowRetryOnSteerUnlock = false, promptBlocks = null } = {}
  ) {
    const blocks =
      Array.isArray(promptBlocks) && promptBlocks.length > 0
        ? promptBlocks
        : promptText
          ? [{ type: "text", text: String(promptText) }]
          : [];
    store.recordUserPrompt(cascadeId, promptText, blocks);
    let untrack = () => {};

    const sendRequest = () =>
      transport.request(
        "session/prompt",
        {
          sessionId: cascadeId,
          prompt: blocks,
        },
        { timeoutMs: null }
      );

    const turnPromise = (async () => {
      try {
        const res = await sendRequest();
        store.finishPromptTurn(cascadeId, {
          stopReason: res?.stopReason || "end_turn",
          usage: res?.usage || null,
        });
        void maybeApplyPendingRestart().catch(() => {});
        return res;
      } catch (err) {
        if (allowRetryOnSteerUnlock && isWaitingForPermissionError(err)) {
          await new Promise((r) => {
            const t = setTimeout(r, 150);
            t.unref?.();
          });
          try {
            const retryRes = await sendRequest();
            store.finishPromptTurn(cascadeId, {
              stopReason: retryRes?.stopReason || "end_turn",
              usage: retryRes?.usage || null,
            });
            void maybeApplyPendingRestart().catch(() => {});
            return retryRes;
          } catch (retryErr) {
            store.finishPromptTurn(cascadeId, { error: retryErr });
            void maybeApplyPendingRestart().catch(() => {});
            throw retryErr;
          }
        }

        if (allowRetryAfterCancel && isWaitingForPermissionError(err)) {
          // Detach self from active-turn tracking before stopCascade awaits prior turns
          untrack();
          await stopCascade(cascadeId).catch(() => {});
          untrack = trackActiveTurn(cascadeId, turnPromise);
          try {
            const retryRes = await sendRequest();
            store.finishPromptTurn(cascadeId, {
              stopReason: retryRes?.stopReason || "end_turn",
              usage: retryRes?.usage || null,
            });
            void maybeApplyPendingRestart().catch(() => {});
            return retryRes;
          } catch (retryErr) {
            store.finishPromptTurn(cascadeId, { error: retryErr });
            void maybeApplyPendingRestart().catch(() => {});
            throw retryErr;
          }
        }

        store.finishPromptTurn(cascadeId, { error: err });
        void maybeApplyPendingRestart().catch(() => {});
        throw err;
      } finally {
        untrack();
        notifyIdleIfNeeded();
      }
    })();

    untrack = trackActiveTurn(cascadeId, turnPromise);
    // Prevent unhandled rejection when caller uses watcher-driven streaming
    turnPromise.catch(() => {});
    return turnPromise;
  }

  async function getStatus() {
    const init = await transport.ensureConnected();
    const summary = store.getSummaryCounts();
    const caps = init.agentCapabilities || {};
    return {
      status: "connected",
      transport: "acp",
      agyBin,
      gateway: {
        name: init.agentInfo?.name || "Antigravity ACP Server",
        version: init.agentInfo?.version || "",
      },
      upstream: {
        isHealthy: true,
        connected: true,
        protocolVersion: init.protocolVersion,
        agentName: init.agentInfo?.name || "Antigravity ACP Server",
        agentVersion: init.agentInfo?.version || "",
        tier: store.tier,
        authMethods: init.authMethods || [],
        canLogout: Boolean(caps.auth?.logout),
      },
      summary,
      skipPermissions: Boolean(transport.dangerouslySkipPermissions),
      unifiedCursorCascadeId: null,
      raw: init,
    };
  }

  async function authenticate({ methodId, apiKey } = {}) {
    const cleanMethod = String(methodId || "").trim();
    if (!cleanMethod) {
      throw new GatewayError("methodId is required for authenticate", { code: "invalid_params" });
    }
    const params = {
      methodId: cleanMethod,
      ...(apiKey && String(apiKey).trim() ? { _meta: { apiKey: String(apiKey).trim() } } : {}),
    };
    const res = await transport.request("authenticate", params, { timeoutMs: 120_000 });
    return { ok: true, methodId: cleanMethod, result: res || {} };
  }

  async function logout() {
    const init = await transport.ensureConnected();
    const canLogout = Boolean(init.agentCapabilities?.auth?.logout);
    if (!canLogout) {
      throw new GatewayError("ACP server does not advertise auth.logout capability", { code: "rpc_error" });
    }
    await transport.request("logout", {}, { timeoutMs: 15_000 });
    store.tier = null;
    cachedUsage = null;
    cachedUsageAt = 0;
    return { ok: true };
  }

  function getDangerouslySkipPermissions() {
    return Boolean(transport.dangerouslySkipPermissions);
  }

  async function setDangerouslySkipPermissions(enabled) {
    const next = Boolean(enabled);
    pendingSkipPermissions = null;
    if (settingsReloadInFlight) {
      await settingsReloadInFlight;
    }
    if (transport.dangerouslySkipPermissions === next) {
      await transport.ensureConnected();
      return { skipPermissions: next, restarted: false };
    }
    for (const sess of store.sessions.values()) {
      if (sess.isBusy) {
        throw new GatewayError(
          "Cannot toggle --dangerously-skip-permissions while an agy turn is still running. Wait for it to finish or stop it first.",
          { code: "busy", status: 409, cascadeId: sess.id }
        );
      }
    }
    const res = await transport.setDangerouslySkipPermissions(next);
    await transport.ensureConnected();
    return res;
  }

  async function listSessions(opts = {}) {
    const params = {};
    if (opts.cwd) {
      params.cwd = canonicalizePath(opts.cwd);
    }
    const res = await transport.request("session/list", params);
    const rawList = Array.isArray(res?.sessions) ? res.sessions : [];
    const sessions = rawList
      .filter((s) => s && typeof s.sessionId === "string" && s.sessionId.trim())
      .map((s) => {
        if (s.cwd) knownCwdBySession.set(s.sessionId, canonicalizePath(s.cwd));
        if (typeof s.title === "string" && s.title.trim() && s.title.trim() !== "Untitled") {
          knownTitleBySession.set(s.sessionId, s.title.trim());
        }
        const existing = store.sessions.get(s.sessionId);
        if (existing) {
          if (s.cwd && !existing.cwd) existing.cwd = canonicalizePath(s.cwd);
          if (s.title && existing.title === "Untitled") existing.title = s.title;
        }
        return store.toSessionSummary(s);
      });

    sessions.sort((a, b) => String(b.lastModifiedTime || "").localeCompare(String(a.lastModifiedTime || "")));
    return sessions;
  }

  async function getMessages(cascadeId, opts = {}) {
    if (!cascadeId) {
      throw new GatewayError("cascadeId is required", { code: "invalid_params" });
    }
    await ensureSessionLoaded(cascadeId, { cwd: opts.cwd, forceReload: Boolean(opts.forceReload) });
    const snap = store.getSnapshot(cascadeId, { limit: opts.limit });
    if (!snap) {
      throw new GatewayError(`Session not found: ${cascadeId}`, { code: "not_found", status: 404, cascadeId });
    }
    return snap;
  }

  async function getSlashCommands() {
    return normalizeSlashCommands(store.availableCommands);
  }

  async function getSlashCommandMap() {
    const cmds = await getSlashCommands();
    const map = new Map();
    for (const c of cmds) {
      if (c.name) map.set(c.name.toLowerCase(), c);
    }
    return map;
  }

  async function getModels(opts = {}) {
    if (!opts.force && store.availableModels.length > 0) {
      return normalizeModelsPayload({
        models: store.availableModels,
        defaults: {},
        desktopActiveModel: store.defaultModelId,
        desktopActiveModelName: store.defaultModelName,
      });
    }

    if (opts.force || !modelsFetchedFromCli) {
      try {
        const { stdout } = await execFileFn(agyBin, ["models"], { timeout: 15_000 });
        const parsed = parseAgyModelsOutput(stdout);
        if (parsed.length > 0) {
          store.availableModels = parsed;
          modelsFetchedFromCli = true;
        }
      } catch (err) {
        if (store.availableModels.length === 0) {
          throw new GatewayError(
            `Failed to list models via \`${agyBin} models\`: ${redactText(err?.message || String(err))}`,
            { code: "unreachable", cause: err }
          );
        }
      }
    }

    return normalizeModelsPayload({
      models: store.availableModels,
      defaults: {},
      desktopActiveModel: store.defaultModelId,
      desktopActiveModelName: store.defaultModelName,
    });
  }

  async function resolveModel(query, opts = {}) {
    const { models } = await getModels({ force: opts.force });
    return resolveCanonicalModel(query, models);
  }

  async function getUsage(opts = {}) {
    const force = Boolean(opts.force);
    const cacheTtlMs =
      typeof opts.cacheTtlMs === "number" && Number.isFinite(opts.cacheTtlMs) && opts.cacheTtlMs >= 0
        ? opts.cacheTtlMs
        : 60_000;

    if (!force && cachedUsage && Date.now() - cachedUsageAt < cacheTtlMs) {
      return { ...cachedUsage, cached: true };
    }

    if (inFlightUsage && !force) {
      return inFlightUsage;
    }

    const job = (async () => {
      try {
        const { stdout } = await execFileFn(agyBin, ["usage", "--json"], { timeout: 15_000 });
        const parsed = parseAgyUsageOutput(stdout);
        cachedUsage = parsed;
        cachedUsageAt = Date.now();
        return { ...parsed, cached: false };
      } catch (err) {
        if (err instanceof GatewayError) throw err;
        const msg = redactText(err?.stderr || err?.message || String(err));
        const isAuth = /auth|login|sign\s*in|unauthenticated|credential/i.test(msg);
        throw new GatewayError(`Failed to fetch usage via \`${agyBin} usage --json\`: ${msg}`, {
          code: isAuth ? "auth_required" : "unreachable",
          cause: err,
        });
      } finally {
        if (inFlightUsage === job) inFlightUsage = null;
      }
    })();

    inFlightUsage = job;
    return job;
  }

  async function getModes() {
    if (store.availableModes.length > 0) {
      return [...store.availableModes];
    }
    return [
      { id: "default", name: "Default", description: "Ask before edits and commands, per your permission settings." },
      { id: "accept-edits", name: "Accept edits", description: "Approve file edits in the workspace without asking." },
      { id: "auto", name: "Auto", description: "Approve edits and safe commands; ask before irreversible actions." },
      { id: "plan", name: "Plan", description: "Plan carefully before executing a task." },
    ];
  }

  async function setMode(cascadeId, modeId) {
    if (!cascadeId || !modeId) {
      throw new GatewayError("cascadeId and modeId are required", { code: "invalid_params" });
    }
    await ensureSessionLoaded(cascadeId, { preferResume: true });
    await transport.request("session/set_mode", { sessionId: cascadeId, modeId });
    const sess = store.sessions.get(cascadeId);
    if (sess) {
      sess.currentModeId = modeId;
      store._emitUpdate(cascadeId);
    }
    return { cascadeId, modeId };
  }

  async function setModel(cascadeId, modelId) {
    if (!cascadeId || !modelId) {
      throw new GatewayError("cascadeId and modelId are required", { code: "invalid_params" });
    }
    await ensureSessionLoaded(cascadeId, { preferResume: true });
    await transport.request("session/set_model", { sessionId: cascadeId, modelId });
    const sess = store.sessions.get(cascadeId);
    if (sess) {
      sess.currentModelId = modelId;
      store._emitUpdate(cascadeId);
    }
    return { cascadeId, modelId };
  }

  async function setConfigOption(cascadeId, configId, value) {
    if (!cascadeId || !configId) {
      throw new GatewayError("cascadeId and configId are required", { code: "invalid_params" });
    }
    await ensureSessionLoaded(cascadeId, { preferResume: true });
    const res = await transport.request("session/set_config_option", {
      sessionId: cascadeId,
      configId,
      value,
    });
    if (Array.isArray(res?.configOptions)) {
      store.applySessionUpdate(cascadeId, {
        sessionUpdate: "config_option_update",
        configOptions: res.configOptions,
      });
    } else if (configId === "thought_level") {
      const sess = store.sessions.get(cascadeId);
      if (sess) {
        sess.currentThoughtLevel = String(value);
        store._emitUpdate(cascadeId);
      }
    }
    return res;
  }

  function getThoughtLevelOptions(cascadeId) {
    return store.getThoughtLevelInfo(cascadeId);
  }

  async function createSession({ workspaceDir, prompt = "", promptBlocks, model, mode, thoughtLevel, additionalDirectories, waitForCompletion = false } = {}) {
    if (settingsReloadInFlight) {
      await settingsReloadInFlight;
    } else if ((settingsReloadPending || pendingSkipPermissions !== null) && !hasAnyBusySession()) {
      await maybeApplyPendingRestart();
    }
    await transport.ensureConnected();
    const canonicalDir = canonicalizePath(workspaceDir || defaultCwd);
    const workspaceUri = toWorkspaceUri(canonicalDir);
    const trimmedPrompt = String(prompt ?? "").trim();
    const mcpServers = resolveSessionMcpServers();
    const extraDirs = resolveAdditionalDirectories(canonicalDir, additionalDirectories);

    const created = await transport.request("session/new", {
      cwd: canonicalDir,
      mcpServers,
      ...(extraDirs ? { additionalDirectories: extraDirs } : {}),
    });

    const sessionId = String(created?.sessionId || "").trim();
    if (!sessionId) {
      throw new GatewayError("agy acp session/new did not return a sessionId", { code: "rpc_error" });
    }

    knownCwdBySession.set(sessionId, canonicalDir);
    store.applySessionCreated(sessionId, { cwd: canonicalDir }, created);

    if (mode && String(mode).trim()) {
      try {
        await setMode(sessionId, String(mode).trim());
      } catch (err) {
        err.cascadeId = sessionId;
        throw err;
      }
    }

    const explicitModel = model && String(model).trim() && String(model).trim() !== "default" ? String(model).trim() : null;
    if (explicitModel) {
      try {
        await setModel(sessionId, explicitModel);
      } catch (err) {
        err.cascadeId = sessionId;
        throw err;
      }
    }

    if (thoughtLevel && String(thoughtLevel).trim()) {
      try {
        await setConfigOption(sessionId, "thought_level", String(thoughtLevel).trim());
      } catch {
        // Non-fatal if the selected model doesn't support thought_level effort variants
      }
    }

    const firstText =
      Array.isArray(promptBlocks) && promptBlocks.length > 0
        ? String(promptBlocks.find((b) => b && b.type === "text" && typeof b.text === "string")?.text || "").trim()
        : trimmedPrompt;
    const slashMap = firstText.startsWith("/") ? await getSlashCommandMap() : null;
    const built = buildPromptContentBlocks(trimmedPrompt, promptBlocks, slashMap);

    let turnPromise = null;
    if (built.blocks.length > 0) {
      turnPromise = startPromptTurn(sessionId, built.text, { promptBlocks: built.blocks });
      if (waitForCompletion) {
        await turnPromise;
      }
    }

    return {
      cascadeId: sessionId,
      trajectoryId: sessionId,
      workspaceUri,
      model: explicitModel,
      mode: store.sessions.get(sessionId)?.currentModeId || "default",
      isSlash: built.isSlash,
      display: built.display,
      clientMessageId: `acp-${Date.now().toString(36)}`,
      ...(turnPromise ? { turnPromise } : {}),
    };
  }

  async function forkSession({ cascadeId, cwd, cursorId, additionalDirectories } = {}) {
    if (!cascadeId) {
      throw new GatewayError("cascadeId is required", { code: "invalid_params" });
    }
    if (settingsReloadInFlight) {
      await settingsReloadInFlight;
    } else if ((settingsReloadPending || pendingSkipPermissions !== null) && !hasAnyBusySession()) {
      await maybeApplyPendingRestart();
    }
    await transport.ensureConnected();
    const targetCwd = resolveSessionCwd(cascadeId, cwd);
    const mcpServers = resolveSessionMcpServers();
    const extraDirs = resolveAdditionalDirectories(targetCwd, additionalDirectories);
    const params = {
      sessionId: cascadeId,
      cwd: targetCwd,
      mcpServers,
      ...(extraDirs ? { additionalDirectories: extraDirs } : {}),
      ...(cursorId ? { cursorId: String(cursorId) } : {}),
    };
    const forked = await transport.request("session/fork", params, { timeoutMs: 60_000 });
    const newSessionId = String(forked?.sessionId || "").trim();
    if (!newSessionId) {
      throw new GatewayError("agy acp session/fork did not return a sessionId", { code: "rpc_error", cascadeId });
    }
    const parentSess = store.sessions.get(cascadeId);
    const parentTitle = (parentSess?.title && parentSess.title !== "Untitled" ? parentSess.title : null) || knownTitleBySession.get(cascadeId) || null;
    knownCwdBySession.set(newSessionId, targetCwd);
    if (parentTitle) knownTitleBySession.set(newSessionId, parentTitle);
    store.applySessionCreated(
      newSessionId,
      {
        cwd: targetCwd,
        ...(parentTitle ? { title: parentTitle } : {}),
      },
      forked
    );
    const createdSess = store.sessions.get(newSessionId);
    return {
      cascadeId: newSessionId,
      sourceCascadeId: cascadeId,
      trajectoryId: newSessionId,
      workspaceUri: toWorkspaceUri(targetCwd),
      model: createdSess?.currentModelId || parentSess?.currentModelId || null,
      mode: createdSess?.currentModeId || parentSess?.currentModeId || "default",
    };
  }

  async function sendMessage({ cascadeId, text, promptBlocks, model, mode, thoughtLevel, cwd, waitForCompletion = false } = {}) {
    if (!cascadeId) {
      throw new GatewayError("cascadeId is required", { code: "invalid_params" });
    }
    const activeStop = inFlightStops.get(cascadeId);
    if (activeStop) {
      await activeStop.catch(() => {});
    }
    const sess = await ensureSessionLoaded(cascadeId, { cwd, preferResume: true });
    const wasBusy = Boolean(sess?.isBusy);

    const explicitMode = mode && String(mode).trim() ? String(mode).trim() : null;
    if (explicitMode && explicitMode !== sess?.currentModeId) {
      await setMode(cascadeId, explicitMode);
    }

    const explicitModel = model && String(model).trim() && String(model).trim() !== "default" ? String(model).trim() : null;
    if (explicitModel && explicitModel !== sess?.currentModelId) {
      await setModel(cascadeId, explicitModel);
    }

    const explicitThought = thoughtLevel && String(thoughtLevel).trim() ? String(thoughtLevel).trim() : null;
    if (explicitThought && explicitThought !== sess?.currentThoughtLevel) {
      try {
        await setConfigOption(cascadeId, "thought_level", explicitThought);
      } catch {
        // Non-fatal if model doesn't expose thought_level
      }
    }

    const rawText = String(text ?? "");
    const firstText =
      Array.isArray(promptBlocks) && promptBlocks.length > 0
        ? String(promptBlocks.find((b) => b && b.type === "text" && typeof b.text === "string")?.text || "").trim()
        : rawText.trim();
    const slashMap = firstText.startsWith("/") ? await getSlashCommandMap() : null;
    const built = buildPromptContentBlocks(rawText, promptBlocks, slashMap);

    const turnPromise = startPromptTurn(cascadeId, built.text, {
      allowRetryAfterCancel: true,
      promptBlocks: built.blocks,
    });
    if (waitForCompletion) {
      await turnPromise;
    }

    return {
      cascadeId,
      queued: wasBusy,
      deliveryStrategy: null,
      model: explicitModel,
      isSlash: built.isSlash,
      display: built.display,
      items: [],
      clientMessageId: `acp-${Date.now().toString(36)}`,
      turnPromise,
    };
  }

  async function steerSession({ cascadeId, text = "", promptBlocks } = {}) {
    if (!cascadeId) {
      throw new GatewayError("cascadeId is required", { code: "invalid_params" });
    }
    const sess = store.sessions.get(cascadeId);
    if (!sess || !sess.isBusy) {
      return { steered: false, reason: "idle" };
    }
    if (sess.pendingPermissions.length > 0) {
      return { steered: false, reason: "waiting_permission" };
    }

    const rawText = String(text ?? "");
    const firstText =
      Array.isArray(promptBlocks) && promptBlocks.length > 0
        ? String(promptBlocks.find((b) => b && b.type === "text" && typeof b.text === "string")?.text || "").trim()
        : rawText.trim();
    const slashMap = firstText.startsWith("/") ? await getSlashCommandMap() : null;
    const built = buildPromptContentBlocks(rawText, promptBlocks, slashMap);
    if (built.blocks.length === 0) {
      return { steered: false, reason: "empty" };
    }

    const turnPromise = startPromptTurn(cascadeId, built.text, {
      promptBlocks: built.blocks,
    });
    return {
      steered: true,
      turnPromise,
    };
  }

  async function submitInteraction({
    cascadeId,
    interaction,
    optionId,
    allow,
    writeInResponse = "",
    skipped = false,
    questionResponses,
  } = {}) {
    if (!cascadeId) {
      throw new GatewayError("cascadeId is required", { code: "invalid_params" });
    }

    const pending = store.takePendingPermission(cascadeId, {
      rpcRequestId: interaction?.rpcRequestId,
      key: interaction?.key,
    });

    if (!pending) {
      return { ok: true, alreadyResolved: true };
    }

    if (pending.kind === "elicitation") {
      if (skipped || allow === false) {
        transport.respondResult(
          pending.rpcRequestId,
          { action: allow === false ? "decline" : "cancel" },
          { method: "elicitation/create", sessionId: cascadeId }
        );
        return { ok: true };
      }

      const content = {};
      const fields = pending.interaction?.elicitationFields || [];
      const fieldSpecs = pending.interaction?.elicitationFieldSpecs || [];
      if (Array.isArray(questionResponses) && fields.length > 0) {
        for (let i = 0; i < fields.length; i++) {
          const resp = questionResponses[i];
          if (!resp || resp.skipped) continue;
          const spec = fieldSpecs[i] || {};
          const selectedIds = Array.isArray(resp.selectedOptionIds)
            ? resp.selectedOptionIds.map((v) => String(v ?? "").trim()).filter(Boolean)
            : [];
          const writeIn = typeof resp.writeInResponse === "string" ? resp.writeInResponse.trim() : "";

          if (spec.type === "array") {
            if (selectedIds.length > 0) {
              const itemSpec = {
                type: spec.itemType || "string",
                enumValues: spec.enumValues,
                oneOfValues: spec.oneOfValues,
              };
              content[fields[i]] = selectedIds.map((id) => coerceElicitationValue(id, itemSpec));
            }
            if (writeIn) {
              if (spec.writeInFieldName) {
                content[spec.writeInFieldName] = writeIn;
              } else if (selectedIds.length === 0) {
                content[fields[i]] = [writeIn];
              }
            }
          } else if (spec.writeInFieldName) {
            if (selectedIds.length > 0) {
              content[fields[i]] = coerceElicitationValue(selectedIds[0], spec);
            }
            if (writeIn) {
              content[spec.writeInFieldName] = writeIn;
            }
          } else {
            const val = writeIn || selectedIds[0] || "";
            if (val !== "") {
              content[fields[i]] = coerceElicitationValue(val, spec);
            }
          }
        }
      } else if (writeInResponse) {
        const spec = fieldSpecs[0] || {};
        if (spec.writeInFieldName) {
          content[spec.writeInFieldName] = String(writeInResponse).trim();
        } else {
          content[fields[0] || "response"] = coerceElicitationValue(writeInResponse, spec);
        }
      }

      transport.respondResult(
        pending.rpcRequestId,
        { action: "accept", content },
        { method: "elicitation/create", sessionId: cascadeId }
      );
      return { ok: true };
    }

    // Standard ACP `session/request_permission` response
    if (skipped) {
      transport.respondResult(
        pending.rpcRequestId,
        { outcome: { outcome: "cancelled" } },
        { method: "session/request_permission", sessionId: cascadeId }
      );
      return { ok: true };
    }

    const opts = pending.interaction?.options || [];
    let chosenId = "";

    if (optionId && opts.some((o) => o.id === optionId)) {
      chosenId = String(optionId);
    } else if (allow === true) {
      chosenId = opts.find((o) => !o.isDeny)?.id || opts[0]?.id || "";
    } else if (allow === false) {
      chosenId = opts.find((o) => o.isDeny)?.id || "";
    }

    const result = chosenId
      ? { outcome: { outcome: "selected", optionId: chosenId } }
      : { outcome: { outcome: "cancelled" } };

    transport.respondResult(pending.rpcRequestId, result, {
      method: "session/request_permission",
      sessionId: cascadeId,
    });

    const steerText = String(writeInResponse || "").trim();
    if (steerText) {
      await waitForPermissionUnlock(cascadeId, pending.interaction?.toolCallId, 400);
      startPromptTurn(cascadeId, steerText, { allowRetryOnSteerUnlock: true });
    }
    return { ok: true };
  }

  async function proceedPlan({ cascadeId, proceedArtifactUri = "", model, restoreMode = "default" } = {}) {
    if (!cascadeId) {
      throw new GatewayError("cascadeId is required", { code: "invalid_params" });
    }
    // In ACP, plan execution proceeds via an explicit user message (and exiting plan mode if active).
    const sess = store.sessions.get(cascadeId);
    if (sess?.currentModeId === "plan") {
      try {
        const nextMode = restoreMode && restoreMode !== "plan" ? restoreMode : "default";
        await setMode(cascadeId, nextMode);
      } catch {
        // non-fatal
      }
    }
    const res = await sendMessage({
      cascadeId,
      text: "Proceed with the plan.",
      model,
    });
    return {
      cascadeId,
      proceedArtifactUri,
      clientMessageId: res.clientMessageId,
    };
  }

  async function stopCascade(cascadeId) {
    if (!cascadeId) {
      throw new GatewayError("cascadeId is required", { code: "invalid_params" });
    }
    const existingStop = inFlightStops.get(cascadeId);
    if (existingStop) {
      return existingStop;
    }

    const stopPromise = (async () => {
      const sess = store.sessions.get(cascadeId);
      const activeTurns = [...(activeTurnPromisesBySession.get(cascadeId) || [])];
      const wasBusy = Boolean(sess?.isBusy || (sess?.pendingPermissions?.length || 0) > 0 || activeTurns.length > 0);

      // Cancel any open server permission requests cleanly first
      const drained = store.drainPendingPermissions(cascadeId);
      for (const entry of drained) {
        try {
          if (entry.kind === "elicitation") {
            transport.respondResult(
              entry.rpcRequestId,
              { action: "cancel" },
              { method: "elicitation/create", sessionId: cascadeId }
            );
          } else {
            transport.respondResult(
              entry.rpcRequestId,
              { outcome: { outcome: "cancelled" } },
              { method: "session/request_permission", sessionId: cascadeId }
            );
          }
        } catch {
          // ignore write errors if process already exited
        }
      }

      if (transport.isConnected()) {
        try {
          await transport.notify("session/cancel", { sessionId: cascadeId });
        } catch {
          // ignore if already disconnected
        }
      }

      // Wait briefly for in-flight session/prompt RPCs to settle so the next turn never races with cancellation
      if (activeTurns.length > 0) {
        await Promise.race([
          Promise.allSettled(activeTurns),
          new Promise((resolve) => {
            const t = setTimeout(resolve, 3_000);
            t.unref?.();
          }),
        ]);
      }

      const state = store.getSnapshot(cascadeId);
      return {
        stoppedConversationIds: wasBusy ? [cascadeId] : [],
        state,
      };
    })().finally(() => {
      if (inFlightStops.get(cascadeId) === stopPromise) {
        inFlightStops.delete(cascadeId);
      }
      notifyIdleIfNeeded();
    });

    inFlightStops.set(cascadeId, stopPromise);
    return stopPromise;
  }

  async function closeSession(cascadeId) {
    if (!cascadeId) return { cascadeId, closed: false };
    const sess = store.sessions.get(cascadeId);
    if (sess?.loaded && transport.isConnected()) {
      try {
        await transport.request("session/close", { sessionId: cascadeId }, { timeoutMs: 5_000 });
      } catch {
        // ignore if already closed
      }
    }
    store.markSessionClosed(cascadeId);
    notifyIdleIfNeeded();
    return { cascadeId, closed: true };
  }

  async function deleteSession(cascadeId) {
    if (!cascadeId || !VALID_SESSION_ID_RE.test(String(cascadeId))) {
      throw new GatewayError(`Invalid session ID for deletion: "${cascadeId}"`, {
        code: "invalid_params",
        cascadeId: cascadeId || null,
      });
    }

    await stopCascade(cascadeId).catch(() => {});
    await closeSession(cascadeId).catch(() => {});

    try {
      await execFileFn(agyBin, ["conversations", "clean", "--yes", cascadeId], { timeout: 15_000 });
    } catch (err) {
      throw new GatewayError(
        `Failed to delete conversation via \`${agyBin} conversations clean\`: ${redactText(err?.message || String(err))}`,
        { code: "rpc_error", cascadeId, cause: err }
      );
    }

    knownCwdBySession.delete(cascadeId);
    knownTitleBySession.delete(cascadeId);
    store.markSessionDeleted(cascadeId, "deleted via agy conversations clean");
    notifyIdleIfNeeded();
    return { cascadeId, deleted: true };
  }

  function subscribeSession(cascadeId, listener) {
    return store.subscribe(cascadeId, listener);
  }

  function onCommandsChanged(listener) {
    return store.onCommandsChanged(listener);
  }

  function getCachedSnapshot(cascadeId, opts = {}) {
    return store.getSnapshot(cascadeId, opts);
  }

  function isConnected() {
    return transport.isConnected();
  }

  function isClosed() {
    return transport.isClosed();
  }

  function terminateSync() {
    transport.terminateSync();
  }

  /**
   * Reopens a closed or crashed `agy acp` subprocess (preserving current flags
   * such as `--dangerously-skip-permissions`) and optionally resumes `cascadeId`.
   *
   * @param {{ cascadeId?: string, cwd?: string }} [opts]
   */
  async function reconnect({ cascadeId, cwd } = {}) {
    await transport.reopen();
    if (cascadeId) {
      const sess = await ensureSessionLoaded(cascadeId, { cwd, preferResume: true });
      if (sess) {
        sess.lastError = null;
        store._emitUpdate(cascadeId);
      }
    }
    return {
      ok: true,
      connected: transport.isConnected(),
      skipPermissions: Boolean(transport.dangerouslySkipPermissions),
      cascadeId: cascadeId || null,
    };
  }

  async function close() {
    pendingSkipPermissions = null;
    settingsReloadPending = false;
    skipPermissionsListeners.clear();
    idleListeners.clear();
    await transport.close();
  }

  return {
    agyBin,
    transport: "acp",
    isConnected,
    isClosed,
    reconnect,
    hasActiveTurns,
    onIdle,
    setWireEventListener,
    setMcpServersSource,
    terminateSync,
    getDangerouslySkipPermissions,
    getPendingDangerouslySkipPermissions,
    setDangerouslySkipPermissions,
    scheduleDangerouslySkipPermissions,
    enableDangerouslySkipPermissionsNow,
    onSkipPermissionsChanged,
    scheduleSettingsReload,
    getStatus,
    authenticate,
    logout,
    listSessions,
    getMessages,
    getCachedSnapshot,
    getModels,
    resolveModel,
    getUsage,
    getModes,
    setMode,
    setModel,
    setConfigOption,
    getThoughtLevelOptions,
    getSlashCommands,
    getSlashCommandMap,
    onCommandsChanged,
    createSession,
    forkSession,
    sendMessage,
    steerSession,
    submitInteraction,
    proceedPlan,
    stopCascade,
    closeSession,
    deleteSession,
    subscribeSession,
    close,
    dispose: close,
  };
}

/**
 * Compatibility alias for `createAcpClient`.
 * Existing consumers importing `createGatewayClient` seamlessly run on official `agy acp`.
 */
export const createGatewayClient = createAcpClient;
