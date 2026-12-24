import { spawn } from "node:child_process";
import { GatewayError, classifyAcpError } from "./errors.js";
import { redactText, resolveAgyBin, sanitizeAcpChildEnv } from "./url.js";

const CLIENT_INFO_VERSION = "0.2.0";

/**
 * @typedef {{
 *   kind: "acp.request" | "acp.response" | "acp.notification" | "acp.server_request" | "acp.server_response" | "acp.lifecycle",
 *   direction: "in" | "out" | "event",
 *   timestamp: string,
 *   id?: string | number | null,
 *   method?: string,
 *   sessionId?: string,
 *   params?: unknown,
 *   result?: unknown,
 *   error?: unknown,
 *   durationMs?: number,
 *   event?: string,
 *   detail?: unknown,
 * }} AcpWireEvent
 */

/**
 * Builds the official `agy acp` CLI argument vector.
 * Only passes `--dangerously-skip-permissions` when explicitly opted in (`dangerouslySkipPermissions: true`).
 *
 * @param {{
 *   processPerSession?: boolean,
 *   sandbox?: boolean,
 *   dangerouslySkipPermissions?: boolean,
 *   addDirs?: string[],
 *   agent?: string,
 *   logFile?: string,
 *   disableTelemetry?: boolean,
 * }} [opts]
 */
export function buildAcpSpawnArgs(opts = {}) {
  const args = ["acp"];
  if (opts.processPerSession) args.push("--process-per-session");
  if (opts.sandbox) args.push("--sandbox");
  if (opts.dangerouslySkipPermissions === true) {
    args.push("--dangerously-skip-permissions");
  }
  if (Array.isArray(opts.addDirs)) {
    for (const dir of opts.addDirs) {
      const clean = String(dir || "").trim();
      if (clean) args.push("--add-dir", clean);
    }
  }
  if (opts.agent && String(opts.agent).trim()) {
    args.push("--agent", String(opts.agent).trim());
  }
  if (opts.logFile && String(opts.logFile).trim()) {
    args.push("--log-file", String(opts.logFile).trim());
  }
  if (opts.disableTelemetry) {
    args.push("--disable-telemetry");
  }
  return args;
}

function extractSessionId(obj) {
  if (!obj || typeof obj !== "object") return undefined;
  if (typeof obj.sessionId === "string" && obj.sessionId) return obj.sessionId;
  return undefined;
}

/**
 * Pure-ESM zero-dependency JSON-RPC 2.0 over stdio transport for `agy acp`.
 * Works identically in Node 20+ and Bun (no Bun.* APIs).
 */
export class AcpTransport {
  /**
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
   *   clientName?: string,
   *   clientVersion?: string,
   *   requestTimeoutMs?: number,
   *   spawnFn?: typeof spawn,
   *   onNotification?: (method: string, params: any) => void,
   *   onServerRequest?: (id: string | number, method: string, params: any) => void | Promise<void>,
   *   onWireEvent?: (event: AcpWireEvent) => void,
   *   onDisconnect?: (reason: string) => void,
   * }} [options]
   */
  constructor(options = {}) {
    this.env = options.env || process.env;
    this.agyBin = resolveAgyBin(options.agyBin, this.env);
    this.cwd = options.cwd || process.cwd();
    this.spawnOptions = {
      processPerSession: Boolean(options.processPerSession),
      sandbox: Boolean(options.sandbox),
      addDirs: options.addDirs,
      agent: options.agent,
      logFile: options.logFile,
      disableTelemetry: Boolean(options.disableTelemetry),
    };
    this.dangerouslySkipPermissions = options.dangerouslySkipPermissions === true;
    this.spawnArgs = buildAcpSpawnArgs({
      ...this.spawnOptions,
      dangerouslySkipPermissions: this.dangerouslySkipPermissions,
    });
    this.clientName = options.clientName || "opencode-agy-plugin";
    this.clientVersion = options.clientVersion || CLIENT_INFO_VERSION;
    this.requestTimeoutMs = options.requestTimeoutMs ?? 30_000;
    this.spawnFn = options.spawnFn || spawn;
    this.onNotification = options.onNotification || null;
    this.onServerRequest = options.onServerRequest || null;
    this.onWireEvent = options.onWireEvent || null;
    this.onDisconnect = options.onDisconnect || null;

    this.proc = null;
    this.initPromise = null;
    this.initialized = false;
    this.closed = false;
    this.nextId = 1;
    this.stdoutBuffer = "";
    this.stderrTail = [];

    /** @type {Map<number, { resolve: Function, reject: Function, method: string, sessionId?: string, startedAt: number, timer: any }>} */
    this.pending = new Map();

    this.agentInfo = null;
    this.agentCapabilities = null;
    this.authMethods = [];
    this.protocolVersion = 1;
  }

  emitWire(event) {
    if (!this.onWireEvent) return;
    try {
      this.onWireEvent({
        timestamp: new Date().toISOString(),
        ...event,
      });
    } catch {
      // never break protocol handling due to observer errors
    }
  }

  setWireEventListener(listener) {
    this.onWireEvent = typeof listener === "function" ? listener : null;
  }

  isConnected() {
    return Boolean(this.proc && !this.proc.killed && this.initialized && !this.closed);
  }

  isClosed() {
    return Boolean(this.closed);
  }

  /**
   * Best-effort synchronous SIGTERM for `process.on("exit")` cleanup so no
   * child `agy acp` process outlives the host process.
   */
  terminateSync() {
    const child = this.proc;
    if (child && !child.killed) {
      try {
        child.kill("SIGTERM");
      } catch {
        // ignore
      }
    }
  }

  /**
   * Ensures the `agy acp` subprocess is running and ACP `initialize` has succeeded.
   */
  async ensureConnected() {
    if (this.closed) {
      throw new GatewayError("ACP client has been closed", { code: "unreachable" });
    }
    if (this.initialized && this.proc && !this.proc.killed) {
      return {
        protocolVersion: this.protocolVersion,
        agentInfo: this.agentInfo,
        agentCapabilities: this.agentCapabilities,
        authMethods: this.authMethods,
      };
    }
    if (this.initPromise) {
      return this.initPromise;
    }

    this.initPromise = this._spawnAndInitialize();
    try {
      return await this.initPromise;
    } catch (err) {
      this.initPromise = null;
      throw err;
    }
  }

  async _spawnAndInitialize() {
    this.stdoutBuffer = "";
    this.stderrTail = [];
    let child;
    try {
      child = this.spawnFn(this.agyBin, this.spawnArgs, {
        cwd: this.cwd,
        env: sanitizeAcpChildEnv(this.env),
        stdio: ["pipe", "pipe", "pipe"],
      });
    } catch (err) {
      throw new GatewayError(
        `Failed to launch \`${this.agyBin} ${this.spawnArgs.join(" ")}\`: ${redactText(err?.message || String(err))}`,
        { code: "unreachable", cause: err }
      );
    }

    this.proc = child;
    this.emitWire({
      kind: "acp.lifecycle",
      direction: "event",
      event: "spawn",
      detail: { command: this.agyBin, args: this.spawnArgs, pid: child.pid ?? null },
    });

    child.stdout?.setEncoding?.("utf8");
    child.stderr?.setEncoding?.("utf8");

    child.stdout?.on("data", (chunk) => {
      if (this.proc !== child) return;
      this._handleStdoutChunk(typeof chunk === "string" ? chunk : chunk.toString("utf8"));
    });

    child.stderr?.on("data", (chunk) => {
      if (this.proc !== child) return;
      const text = redactText(typeof chunk === "string" ? chunk : chunk.toString("utf8")).trim();
      if (!text) return;
      for (const line of text.split(/\r?\n/)) {
        const trimmed = line.trim();
        if (!trimmed) continue;
        this.stderrTail.push(trimmed);
        if (this.stderrTail.length > 20) this.stderrTail.shift();
      }
      this.emitWire({
        kind: "acp.lifecycle",
        direction: "event",
        event: "stderr",
        detail: { message: text.slice(0, 1000) },
      });
    });

    child.on("error", (err) => {
      if (this.proc !== child) return;
      const msg =
        err?.code === "ENOENT"
          ? `Antigravity CLI binary not found: \`${this.agyBin}\` (install Antigravity CLI or set AGY_BIN / --agy)`
          : `agy acp process error: ${redactText(err?.message || String(err))}`;
      this.emitWire({
        kind: "acp.lifecycle",
        direction: "event",
        event: "error",
        error: msg,
      });
      this._handleProcessDown(msg, err);
    });

    child.on("exit", (code, signal) => {
      if (this.proc !== child) return;
      const tail = this.stderrTail.length ? ` — ${this.stderrTail[this.stderrTail.length - 1]}` : "";
      const reason = `agy acp exited (code=${code ?? "null"}, signal=${signal ?? "null"})${tail}`;
      this.emitWire({
        kind: "acp.lifecycle",
        direction: "event",
        event: "exit",
        detail: { code, signal, stderr: this.stderrTail.slice(-5) },
      });
      this._handleProcessDown(reason);
    });

    const initResult = await this._sendRequestInternal(
      "initialize",
      {
        protocolVersion: 1,
        // Advertise structured form elicitation only; intentionally omit `fs` and `terminal`
        // so Antigravity (`agy`) retains 100% tool execution ownership (strict UI-only boundary).
        clientCapabilities: {
          elicitation: {
            form: {},
          },
        },
        clientInfo: {
          name: this.clientName,
          version: this.clientVersion,
        },
      },
      { timeoutMs: this.requestTimeoutMs }
    );

    this.protocolVersion = initResult?.protocolVersion ?? 1;
    this.agentInfo = initResult?.agentInfo || { name: "Antigravity ACP Server", version: "" };
    this.agentCapabilities = initResult?.agentCapabilities || {};
    this.authMethods = Array.isArray(initResult?.authMethods) ? initResult.authMethods : [];
    this.initialized = true;

    this.emitWire({
      kind: "acp.lifecycle",
      direction: "event",
      event: "initialized",
      detail: {
        protocolVersion: this.protocolVersion,
        agentInfo: this.agentInfo,
      },
    });

    return {
      protocolVersion: this.protocolVersion,
      agentInfo: this.agentInfo,
      agentCapabilities: this.agentCapabilities,
      authMethods: this.authMethods,
    };
  }

  _handleProcessDown(reason, cause) {
    this.proc = null;
    this.initialized = false;
    this.initPromise = null;
    const err = new GatewayError(reason, { code: "unreachable", cause });
    for (const [, entry] of this.pending) {
      if (entry.timer) clearTimeout(entry.timer);
      entry.reject(err);
    }
    this.pending.clear();
    if (!this.closed && this.onDisconnect) {
      try {
        this.onDisconnect(reason);
      } catch {
        // ignore listener failure
      }
    }
  }

  _handleStdoutChunk(text) {
    this.stdoutBuffer += text;
    let idx;
    while ((idx = this.stdoutBuffer.indexOf("\n")) >= 0) {
      const line = this.stdoutBuffer.slice(0, idx).replace(/\r$/, "").trim();
      this.stdoutBuffer = this.stdoutBuffer.slice(idx + 1);
      if (!line) continue;
      let msg;
      try {
        msg = JSON.parse(line);
      } catch {
        // Ignore stray non-JSON diagnostic lines on stdout
        continue;
      }
      this._handleMessage(msg);
    }
  }

  _handleMessage(msg) {
    if (!msg || typeof msg !== "object") return;

    const hasId = msg.id !== undefined && msg.id !== null;
    const hasMethod = typeof msg.method === "string" && msg.method.length > 0;

    // 1. Server -> Client request (e.g. session/request_permission, elicitation/create)
    if (hasId && hasMethod) {
      const sessionId = extractSessionId(msg.params);
      this.emitWire({
        kind: "acp.server_request",
        direction: "in",
        id: msg.id,
        method: msg.method,
        sessionId,
        params: msg.params,
      });

      if (this.onServerRequest) {
        Promise.resolve(this.onServerRequest(msg.id, msg.method, msg.params)).catch((err) => {
          this.respondError(msg.id, -32603, redactText(err?.message || "Client handler failed"), {
            method: msg.method,
            sessionId,
          });
        });
      } else {
        this.respondError(msg.id, -32601, `Unsupported client method: ${msg.method}`, {
          method: msg.method,
          sessionId,
        });
      }
      return;
    }

    // 2. Response to a Client -> Server request
    if (hasId && !hasMethod) {
      const pending = this.pending.get(msg.id);
      if (!pending) return;
      this.pending.delete(msg.id);
      if (pending.timer) clearTimeout(pending.timer);
      const durationMs = Date.now() - pending.startedAt;
      const sessionId = pending.sessionId || extractSessionId(msg.result);

      this.emitWire({
        kind: "acp.response",
        direction: "in",
        id: msg.id,
        method: pending.method,
        sessionId,
        result: msg.error ? undefined : msg.result,
        error: msg.error || undefined,
        durationMs,
      });

      if (msg.error) {
        pending.reject(classifyAcpError(msg.error, { method: pending.method, cascadeId: sessionId }));
      } else {
        pending.resolve(msg.result);
      }
      return;
    }

    // 3. Server -> Client notification (e.g. session/update)
    if (hasMethod) {
      const sessionId = extractSessionId(msg.params);
      this.emitWire({
        kind: "acp.notification",
        direction: "in",
        method: msg.method,
        sessionId,
        params: msg.params,
      });
      if (this.onNotification) {
        try {
          this.onNotification(msg.method, msg.params);
        } catch {
          // isolate notification handler errors
        }
      }
    }
  }

  _writeFrame(frame) {
    if (!this.proc?.stdin || this.proc.stdin.destroyed || !this.proc.stdin.writable) {
      throw new GatewayError("agy acp stdin is not writable", { code: "unreachable" });
    }
    const line = `${JSON.stringify(frame)}\n`;
    this.proc.stdin.write(line);
  }

  /**
   * Sends a JSON-RPC request after ensuring the ACP subprocess is initialized.
   *
   * @param {string} method
   * @param {Record<string, unknown>} [params]
   * @param {{ timeoutMs?: number | null, signal?: AbortSignal }} [opts]
   */
  async request(method, params = {}, opts = {}) {
    await this.ensureConnected();
    return this._sendRequestInternal(method, params, opts);
  }

  _sendRequestInternal(method, params = {}, opts = {}) {
    const id = this.nextId++;
    const sessionId = extractSessionId(params);
    const timeoutMs = opts.timeoutMs === undefined ? this.requestTimeoutMs : opts.timeoutMs;
    const startedAt = Date.now();

    return new Promise((resolve, reject) => {
      let timer = null;
      if (typeof timeoutMs === "number" && timeoutMs > 0) {
        timer = setTimeout(() => {
          if (!this.pending.has(id)) return;
          this.pending.delete(id);
          reject(new GatewayError(`ACP request timed out (${method} after ${timeoutMs}ms)`, { code: "timeout" }));
        }, timeoutMs);
        timer.unref?.();
      }

      if (opts.signal) {
        if (opts.signal.aborted) {
          if (timer) clearTimeout(timer);
          reject(new GatewayError(`ACP request aborted (${method})`, { code: "aborted" }));
          return;
        }
        const onAbort = () => {
          if (!this.pending.has(id)) return;
          this.pending.delete(id);
          if (timer) clearTimeout(timer);
          reject(new GatewayError(`ACP request aborted (${method})`, { code: "aborted" }));
        };
        opts.signal.addEventListener("abort", onAbort, { once: true });
      }

      this.pending.set(id, { resolve, reject, method, sessionId, startedAt, timer });

      const frame = { jsonrpc: "2.0", id, method, params };
      this.emitWire({
        kind: "acp.request",
        direction: "out",
        id,
        method,
        sessionId,
        params,
      });

      try {
        this._writeFrame(frame);
      } catch (err) {
        this.pending.delete(id);
        if (timer) clearTimeout(timer);
        reject(err);
      }
    });
  }

  /**
   * Sends a Client -> Server JSON-RPC notification (no id, e.g. `session/cancel`).
   *
   * @param {string} method
   * @param {Record<string, unknown>} [params]
   */
  async notify(method, params = {}) {
    await this.ensureConnected();
    const sessionId = extractSessionId(params);
    const frame = { jsonrpc: "2.0", method, params };
    this.emitWire({
      kind: "acp.notification",
      direction: "out",
      method,
      sessionId,
      params,
    });
    this._writeFrame(frame);
  }

  /**
   * Responds to a Server -> Client JSON-RPC request (e.g. `session/request_permission`).
   *
   * @param {string | number} id
   * @param {unknown} result
   * @param {{ method?: string, sessionId?: string }} [meta]
   */
  respondResult(id, result, meta = {}) {
    const frame = { jsonrpc: "2.0", id, result };
    this.emitWire({
      kind: "acp.server_response",
      direction: "out",
      id,
      method: meta.method || "session/request_permission",
      sessionId: meta.sessionId,
      result,
    });
    this._writeFrame(frame);
  }

  /**
   * Sends a JSON-RPC error response to a Server -> Client request.
   *
   * @param {string | number} id
   * @param {number} code
   * @param {string} message
   * @param {{ method?: string, sessionId?: string }} [meta]
   */
  respondError(id, code, message, meta = {}) {
    const error = { code, message };
    const frame = { jsonrpc: "2.0", id, error };
    this.emitWire({
      kind: "acp.server_response",
      direction: "out",
      id,
      method: meta.method,
      sessionId: meta.sessionId,
      error,
    });
    try {
      this._writeFrame(frame);
    } catch {
      // ignore if transport already closed
    }
  }

  async _stopChildProcess(reason) {
    const child = this.proc;
    this.proc = null;
    this.initialized = false;
    this.initPromise = null;

    const closeErr = new GatewayError(reason, { code: "aborted" });
    for (const [, entry] of this.pending) {
      if (entry.timer) clearTimeout(entry.timer);
      entry.reject(closeErr);
    }
    this.pending.clear();

    if (child) {
      await new Promise((resolve) => {
        let settled = false;
        const done = () => {
          if (settled) return;
          settled = true;
          clearTimeout(killTimer);
          resolve();
        };

        const killTimer = setTimeout(() => {
          try {
            child.kill("SIGKILL");
          } catch {
            // ignore
          }
          done();
        }, 1500);
        killTimer.unref?.();

        child.once("exit", done);
        try {
          child.stdin?.end?.();
        } catch {
          // ignore
        }
        try {
          if (!child.killed) child.kill("SIGTERM");
        } catch {
          done();
        }
      });
    }

    if (this.onDisconnect) {
      try {
        this.onDisconnect(reason);
      } catch {
        // ignore observer errors
      }
    }
  }

  /**
   * Reconfigures `--dangerously-skip-permissions` on the single owned `agy acp` subprocess.
   * Stops the active subprocess (if running) so the next `ensureConnected()` spawns with the new flag.
   *
   * @param {boolean} enabled
   */
  async setDangerouslySkipPermissions(enabled) {
    if (this.closed) {
      throw new GatewayError("ACP client has been closed", { code: "unreachable" });
    }
    const next = Boolean(enabled);
    if (this.dangerouslySkipPermissions === next) {
      return { skipPermissions: next, restarted: false };
    }
    this.dangerouslySkipPermissions = next;
    this.spawnArgs = buildAcpSpawnArgs({
      ...this.spawnOptions,
      dangerouslySkipPermissions: next,
    });
    if (this.proc && !this.proc.killed) {
      await this._stopChildProcess("Reconfiguring agy acp permissions");
      return { skipPermissions: next, restarted: true };
    }
    return { skipPermissions: next, restarted: false };
  }

  /**
   * Restarts the single owned `agy acp` subprocess using the current spawn flags
   * (e.g. after updating `~/.gemini/antigravity-cli/settings.json`).
   *
   * @param {string} [reason]
   */
  async restart(reason = "Restarting agy acp") {
    if (this.closed) return;
    if (this.proc && !this.proc.killed) {
      await this._stopChildProcess(reason);
    }
    await this.ensureConnected();
  }

  /**
   * Reopens a closed or disconnected transport using the current spawn flags
   * (preserving `--dangerously-skip-permissions`, `--add-dir`, etc.).
   */
  async reopen() {
    if (this.closed) {
      this.closed = false;
    }
    if (this.proc && this.proc.killed) {
      this.proc = null;
      this.initialized = false;
      this.initPromise = null;
    }
    return this.ensureConnected();
  }

  /**
   * Gracefully shuts down the owned `agy acp` subprocess.
   */
  async close() {
    if (this.closed) return;
    this.closed = true;
    await this._stopChildProcess("ACP transport closed");
  }
}
