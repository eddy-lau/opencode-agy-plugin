import fs from "node:fs";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

export const DEFAULT_GATEWAY_URL = "http://127.0.0.1:58900";

const SENSITIVE_QUERY_KEYS = new Set([
  "ticket",
  "token",
  "access_token",
  "auth",
  "csrf",
  "key",
  "api_key",
  "secret",
  "password",
]);

/**
 * Resolve the mgy gateway base URL.
 * Priority: explicit argument > MGY_URL > MULTIGRAVITY_URL > default loopback.
 * Never reads ~/.multigravity/.env or upstream CSRF tokens.
 */
export function resolveGatewayUrl(explicitUrl, env = process.env) {
  const candidate =
    (typeof explicitUrl === "string" && explicitUrl.trim()) ||
    (typeof env?.MGY_URL === "string" && env.MGY_URL.trim()) ||
    (typeof env?.MULTIGRAVITY_URL === "string" && env.MULTIGRAVITY_URL.trim()) ||
    DEFAULT_GATEWAY_URL;
  return candidate.replace(/\/+$/, "");
}

export function isLoopbackUrl(urlStr) {
  try {
    const u = new URL(urlStr);
    const h = u.hostname.toLowerCase();
    return h === "127.0.0.1" || h === "localhost" || h === "::1" || h === "[::1]";
  } catch {
    return false;
  }
}

/**
 * Redact sensitive query parameters (such as ws `ticket=`) from URLs.
 */
export function redactUrl(rawUrl) {
  if (!rawUrl || typeof rawUrl !== "string") return "";
  try {
    const u = new URL(rawUrl);
    let mutated = false;
    for (const key of [...u.searchParams.keys()]) {
      if (SENSITIVE_QUERY_KEYS.has(key.toLowerCase())) {
        u.searchParams.set(key, "REDACTED");
        mutated = true;
      }
    }
    return mutated ? u.toString() : rawUrl;
  } catch {
    return redactText(rawUrl);
  }
}

/**
 * Redact sensitive query parameters embedded in arbitrary log/error strings.
 */
export function redactText(text) {
  if (!text || typeof text !== "string") return "";
  return text.replace(
    /([?&](?:ticket|token|access_token|auth|csrf|key|api_key|secret|password)=)[^&\s"'<>)]+/gi,
    "$1REDACTED"
  );
}

/**
 * Canonicalize a filesystem path using fs.realpathSync with fallback to path.resolve.
 */
export function canonicalizePath(dir) {
  const resolved = path.resolve(String(dir || "."));
  try {
    return fs.realpathSync(resolved);
  } catch {
    return resolved;
  }
}

/**
 * Convert a directory path to a canonical file:// workspaceUri without trailing slash
 * (except for filesystem root file:///).
 */
export function toWorkspaceUri(dir) {
  const canonical = canonicalizePath(dir);
  const href = pathToFileURL(canonical).href;
  if (href.length > "file:///".length && href.endsWith("/")) {
    return href.slice(0, -1);
  }
  return href;
}

export function fileUriToPath(uri) {
  if (!uri || typeof uri !== "string") return "";
  if (uri.startsWith("file://")) {
    try {
      return fileURLToPath(uri);
    } catch {
      return uri;
    }
  }
  return uri;
}

export function basenameFromUri(uri) {
  if (!uri) return "";
  const p = fileUriToPath(uri);
  return path.basename(p) || p;
}

/**
 * Compute bidirectional workspace match quality:
 * 3 = exact canonical path match
 * 2 = session path is inside workspaceDir (child)
 * 1 = workspaceDir is inside session path (ancestor)
 * 0 = no match
 */
export function cwdMatchRank(sessionPaths, workspaceDir) {
  if (!Array.isArray(sessionPaths) || sessionPaths.length === 0 || !workspaceDir) return 0;
  const target = canonicalizePath(workspaceDir);
  let best = 0;
  for (const raw of sessionPaths) {
    if (!raw || typeof raw !== "string") continue;
    const cand = canonicalizePath(raw);
    if (cand === target) return 3;
    if (cand.startsWith(target === path.sep ? target : target + path.sep)) {
      if (best < 2) best = 2;
    } else if (target.startsWith(cand === path.sep ? cand : cand + path.sep)) {
      if (best < 1) best = 1;
    }
  }
  return best;
}

export function cwdMatches(sessionOrPaths, workspaceDir) {
  const paths = Array.isArray(sessionOrPaths) ? sessionOrPaths : sessionOrPaths?.paths || [];
  return cwdMatchRank(paths, workspaceDir) > 0;
}
