import fs from "node:fs";
import net from "node:net";
import path from "node:path";
import { DEFAULT_GATEWAY_URL } from "@mgy-toolkit/gateway-client";

export const HERDR_AGENT = "mgy-cli";
export const HERDR_SOURCE = "mgy-cli";

export function defaultHerdrSeqFile(env = process.env) {
  const base = env.XDG_CONFIG_HOME || path.join(env.HOME || "", ".config");
  return path.join(base, "mgy-cli", "herdr-seq");
}

/**
 * Write seq atomically via temp file + rename so concurrent readers never observe partial bytes.
 */
export function writeSeqAtomic(seqFile, seq) {
  const dir = path.dirname(seqFile);
  fs.mkdirSync(dir, { recursive: true });
  const tmp = `${seqFile}.${process.pid}.${Date.now()}.${Math.random().toString(36).slice(2, 7)}.tmp`;
  fs.writeFileSync(tmp, String(seq), "utf8");
  fs.renameSync(tmp, seqFile);
}

export function buildResumeArgv(cascadeId, { gatewayUrl, gatewayExplicit = false, workspaceDir, dirExplicit = false } = {}) {
  if (!cascadeId) return null;
  const argv = ["mgy-cli", "--attach", cascadeId];
  const normalizedGw = typeof gatewayUrl === "string" ? gatewayUrl.replace(/\/+$/, "") : "";
  if (gatewayExplicit || (normalizedGw && normalizedGw !== DEFAULT_GATEWAY_URL)) {
    if (normalizedGw) argv.push("--gateway", normalizedGw);
  }
  if (dirExplicit && workspaceDir) {
    argv.push("--dir", workspaceDir);
  }
  return argv;
}

/**
 * Create a serialized, lazy-seq Herdr reporter matching herdr-agent-state.js behavior:
 * - Lazy seq init (never touches ~/.config/mgy-cli/herdr-seq until an actual report is sent).
 * - Atomic seq persistence via temp file + rename.
 * - Serialized socket writes in a promise chain (no dropped or reordered seqs).
 * - Request ID prefix aligned to `mgy-cli`.
 * - Awaited release() for clean shutdown on /quit, rl.close, SIGTERM, SIGHUP.
 */
export function createHerdrReporter(options = {}) {
  const env = options.env || process.env;
  const seqFile = options.seqFile || defaultHerdrSeqFile(env);
  const createConnection = options.createConnection || net.createConnection;
  const timeoutMs = options.timeoutMs ?? 500;
  const nowFn = options.nowFn || Date.now;

  let seqValue = null;
  let chain = Promise.resolve();
  let lastState = null;
  let released = false;

  const resumeContext = {
    gatewayUrl: options.gatewayUrl || DEFAULT_GATEWAY_URL,
    gatewayExplicit: Boolean(options.gatewayExplicit),
    workspaceDir: options.workspaceDir || null,
    dirExplicit: Boolean(options.dirExplicit),
  };

  function enabled() {
    return env.HERDR_ENV === "1" && Boolean(env.HERDR_SOCKET_PATH) && Boolean(env.HERDR_PANE_ID);
  }

  function nextSeq() {
    if (seqValue === null) {
      let persisted = 0;
      try {
        persisted = parseInt(fs.readFileSync(seqFile, "utf8").trim(), 10) || 0;
      } catch {}
      seqValue = Math.max(nowFn() * 1000, persisted + 1);
    } else {
      seqValue += 1;
    }
    try {
      writeSeqAtomic(seqFile, seqValue);
    } catch {}
    return seqValue;
  }

  function sendOnce(method, params) {
    if (!enabled()) return Promise.resolve(false);
    const seq = nextSeq();
    const rand = Math.floor(Math.random() * 1_000_000)
      .toString()
      .padStart(6, "0");
    const req = {
      id: `${HERDR_SOURCE}:${nowFn()}:${rand}`,
      method,
      params: {
        pane_id: env.HERDR_PANE_ID,
        source: HERDR_SOURCE,
        agent: HERDR_AGENT,
        seq,
        ...params,
      },
    };

    const socketPath = env.HERDR_SOCKET_PATH;
    const endpoint = process.platform === "win32" ? `\\\\.\\pipe\\${socketPath}` : socketPath;

    return new Promise((resolve) => {
      let settled = false;
      let timer = null;
      let client = null;
      const settle = (ok) => {
        if (settled) return;
        settled = true;
        if (timer) clearTimeout(timer);
        try {
          client?.destroy?.();
        } catch {}
        resolve(ok);
      };

      try {
        client = createConnection(endpoint, () => {
          try {
            client.write(`${JSON.stringify(req)}\n`);
          } catch {
            settle(false);
          }
        });
      } catch {
        settle(false);
        return;
      }

      timer = setTimeout(() => settle(false), timeoutMs);
      timer.unref?.();
      client.on("data", () => settle(true));
      client.on("error", () => settle(false));
      client.on("end", () => settle(false));
      client.on("close", () => settle(false));
    });
  }

  function enqueue(method, params) {
    if (!enabled()) return Promise.resolve(false);
    const pending = chain.then(() => sendOnce(method, params));
    chain = pending.catch(() => {});
    return pending;
  }

  function setWorkspaceDir(dir) {
    resumeContext.workspaceDir = dir;
  }

  function reportSession(cascadeId, startSource = "startup") {
    if (!cascadeId || released || !enabled()) return Promise.resolve(false);
    return enqueue("pane.report_agent_session", {
      agent_session_id: cascadeId,
      agent_session_path: null,
      session_start_source: startSource,
      resume_argv: buildResumeArgv(cascadeId, resumeContext),
    });
  }

  function reportState(state, { cascadeId = null, message = null } = {}) {
    if (!state || released || !enabled()) return Promise.resolve(false);
    if (state === lastState && !message) return Promise.resolve(true);
    lastState = state;
    return enqueue("pane.report_agent", {
      state,
      message: message || null,
      agent_session_id: cascadeId || null,
      agent_session_path: null,
      resume_argv: cascadeId ? buildResumeArgv(cascadeId, resumeContext) : null,
    });
  }

  function release() {
    if (released || !enabled()) return Promise.resolve(false);
    released = true;
    return enqueue("pane.release_agent", {});
  }

  return {
    enabled,
    setWorkspaceDir,
    reportSession,
    reportState,
    release,
    getLastState: () => lastState,
    getSeq: () => seqValue,
    flush: () => chain,
  };
}
