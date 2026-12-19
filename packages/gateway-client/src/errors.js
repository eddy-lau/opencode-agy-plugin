import { isLoopbackUrl, redactText, redactUrl } from "./url.js";

export class GatewayError extends Error {
  /**
   * @param {string} message
   * @param {{ code?: string, status?: number, data?: unknown, url?: string, cascadeId?: string, cause?: unknown }} [opts]
   */
  constructor(message, opts = {}) {
    super(redactText(String(message || "gateway error")), opts.cause ? { cause: opts.cause } : undefined);
    this.name = "GatewayError";
    this.code = opts.code || "gateway_error";
    this.status = typeof opts.status === "number" ? opts.status : undefined;
    this.data = opts.data;
    this.url = opts.url ? redactUrl(opts.url) : undefined;
    if (opts.cascadeId) this.cascadeId = opts.cascadeId;
  }
}

export function isWorkspaceNotAllowedMessage(message) {
  return /allowed.*workspace.*root|workspace.*not.*allowed|outside.*allowed|MULTIGRAVITY_ALLOWED_WORKSPACE_ROOTS/i.test(
    String(message || "")
  );
}

export function createHttpError(status, rawMessage, { url, data } = {}) {
  const safeUrl = url ? redactUrl(url) : "";
  const safeMsg = redactText(String(rawMessage || `HTTP ${status}`));

  if (isWorkspaceNotAllowedMessage(safeMsg)) {
    return new GatewayError(
      `${safeMsg} (check MULTIGRAVITY_ALLOWED_WORKSPACE_ROOTS in ~/.multigravity/.env)`,
      { code: "workspace_not_allowed", status, data, url: safeUrl }
    );
  }

  if (status === 401 || status === 403) {
    const hint = isLoopbackUrl(safeUrl)
      ? "Local loopback mgy gateway rejected this request; check gateway pairing/auth settings."
      : "Non-loopback mgy gateway requires pairing/authentication (local loopback 127.0.0.1 works without pairing).";
    return new GatewayError(`${safeMsg} — ${hint}`, {
      code: "auth_required",
      status,
      data,
      url: safeUrl,
    });
  }

  if (status === 404) {
    return new GatewayError(safeMsg, {
      code: "not_found",
      status,
      data,
      url: safeUrl,
    });
  }

  return new GatewayError(safeMsg, {
    code: "http_error",
    status,
    data,
    url: safeUrl,
  });
}

export function createUnreachableError(url, cause) {
  const safeUrl = redactUrl(url);
  const detail = redactText(cause?.message || String(cause || "connection failed"));
  return new GatewayError(`gateway unreachable (${safeUrl}): ${detail}`, {
    code: "unreachable",
    url: safeUrl,
    cause,
  });
}
