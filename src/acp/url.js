import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

export const DEFAULT_AGY_BIN = "agy";

const SENSITIVE_PARAM_NAMES = new Set([
  "ticket",
  "token",
  "access_token",
  "auth",
  "authorization",
  "key",
  "apikey",
  "api_key",
  "password",
  "secret",
  "csrf",
]);

/**
 * Resolves the Antigravity CLI (`agy`) executable path.
 * Priority: explicit option > AGY_BIN env > `agy` on PATH > `~/.local/bin/agy` fallback.
 *
 * @param {string | undefined} explicit
 * @param {NodeJS.ProcessEnv} [env]
 * @param {{ existsSync?: (p: string) => boolean, homedir?: () => string }} [fsHooks]
 */
export function resolveAgyBin(explicit, env = process.env, fsHooks = {}) {
  const candidate = (explicit || env?.AGY_BIN || "").trim();
  if (candidate) return candidate;

  const existsSync = fsHooks.existsSync || fs.existsSync;
  const homedir = fsHooks.homedir || os.homedir;
  const pathEnv = env?.PATH || "";
  const sep = process.platform === "win32" ? ";" : ":";
  const binName = process.platform === "win32" ? "agy.exe" : "agy";

  for (const dir of pathEnv.split(sep)) {
    const trimmed = dir.trim();
    if (!trimmed) continue;
    const full = path.join(trimmed, binName);
    try {
      if (existsSync(full)) return full;
    } catch {
      // ignore unreadable PATH entries
    }
  }

  // Fallback for GUI / launchd environments whose PATH omits ~/.local/bin.
  try {
    const localBin = path.join(homedir(), ".local", "bin", binName);
    if (existsSync(localBin)) return localBin;
  } catch {
    // ignore
  }

  return DEFAULT_AGY_BIN;
}

/**
 * Returns a shallow copy of `env` with all `HERDR_*` variables removed
 * (case-insensitive). Prevents child `agy` processes from inheriting Herdr
 * pane/socket context and registering a conflicting Herdr agent source.
 *
 * @param {NodeJS.ProcessEnv} [env]
 */
export function sanitizeAcpChildEnv(env = process.env) {
  const out = {};
  if (!env || typeof env !== "object") return out;
  for (const key of Object.keys(env)) {
    if (/^HERDR_/i.test(key)) continue;
    out[key] = env[key];
  }
  return out;
}

/**
 * Redacts sensitive query parameters and bearer/API-key tokens inside URLs or error text.
 *
 * @param {string} rawText
 */
export function redactText(rawText) {
  let out = String(rawText || "");
  out = out.replace(/(https?|wss?):\/\/[^\s"'<>]+/gi, (match) => {
    try {
      const u = new URL(match);
      let changed = false;
      for (const k of [...u.searchParams.keys()]) {
        if (SENSITIVE_PARAM_NAMES.has(k.toLowerCase())) {
          u.searchParams.set(k, "REDACTED");
          changed = true;
        }
      }
      if (u.username || u.password) {
        u.username = u.username ? "REDACTED" : "";
        u.password = u.password ? "REDACTED" : "";
        changed = true;
      }
      return changed ? u.toString() : match;
    } catch {
      return match.replace(/([?&](?:ticket|token|auth|key|apikey|api_key|secret|csrf)=)[^&#\s]+/gi, "$1REDACTED");
    }
  });
  out = out.replace(/\b(Bearer|Basic)\s+[A-Za-z0-9._~+/=-]{8,}/gi, "$1 [REDACTED]");
  out = out.replace(/\bAIza[0-9A-Za-z_-]{20,}\b/g, "[REDACTED_API_KEY]");
  out = out.replace(/(GEMINI_API_KEY\s*=\s*)[^\s"'`]+/g, "$1[REDACTED]");
  return out;
}

/**
 * Resolves a local path to a realpath-canonicalized absolute path with no trailing slash
 * (except filesystem root "/"). Falls back to `path.resolve` if the path does not yet exist.
 *
 * @param {string} dir
 */
export function canonicalizePath(dir) {
  const abs = path.resolve(dir || process.cwd());
  let real = abs;
  try {
    real = fs.realpathSync(abs);
  } catch {
    real = abs;
  }
  if (real.length > 1) {
    real = real.replace(/\/+$/, "");
  }
  return real;
}

/**
 * Produces a canonical `file://` URI matching `realpathSync` with no trailing slash.
 *
 * @param {string} dir
 */
export function toWorkspaceUri(dir) {
  const canonical = canonicalizePath(dir);
  let href = pathToFileURL(canonical).href;
  if (href.length > "file:///".length) {
    href = href.replace(/\/+$/, "");
  }
  return href;
}

/**
 * Converts a `file://` URI (or raw filesystem path) to a canonicalized POSIX path.
 * Returns null if the URI is non-file or unparseable.
 *
 * @param {string | null | undefined} uriOrPath
 */
export function fileUriToPath(uriOrPath) {
  const s = String(uriOrPath || "").trim();
  if (!s) return null;
  if (s.startsWith("file://")) {
    try {
      return canonicalizePath(fileURLToPath(s));
    } catch {
      try {
        return canonicalizePath(decodeURIComponent(s.replace(/^file:\/\//, "")));
      } catch {
        return null;
      }
    }
  }
  if (path.isAbsolute(s)) {
    return canonicalizePath(s);
  }
  return null;
}

/**
 * Extracts a short display basename from a workspace URI or path.
 *
 * @param {string | null | undefined} uriOrPath
 */
export function basenameFromUri(uriOrPath) {
  const p = fileUriToPath(uriOrPath) || String(uriOrPath || "").replace(/\/+$/, "");
  if (!p) return "";
  return path.basename(p) || p;
}

/**
 * Bidirectional workspace-path match score between a session's paths and a target directory.
 * Returns:
 *   3 = exact canonical match
 *   2 = session path is inside target dir (child)
 *   1 = session path is an ancestor of target dir (parent)
 *   0 = no relation
 *
 * @param {string[]} sessionPaths
 * @param {string} targetDir
 */
export function cwdMatchRank(sessionPaths, targetDir) {
  if (!Array.isArray(sessionPaths) || sessionPaths.length === 0) return 0;
  const target = canonicalizePath(targetDir);
  const targetPrefix = target === "/" ? "/" : `${target}/`;
  let best = 0;

  for (const raw of sessionPaths) {
    const p = fileUriToPath(raw);
    if (!p) continue;
    if (p === target) return 3;
    const pPrefix = p === "/" ? "/" : `${p}/`;
    if (p.startsWith(targetPrefix)) {
      if (best < 2) best = 2;
    } else if (target.startsWith(pPrefix)) {
      if (best < 1) best = 1;
    }
  }
  return best;
}

/**
 * Returns true if a session belongs to `targetDir` (exact, child, or ancestor workspace).
 *
 * @param {{ paths?: string[] }} session
 * @param {string} targetDir
 */
export function cwdMatches(session, targetDir) {
  return cwdMatchRank(session?.paths || [], targetDir) > 0;
}
