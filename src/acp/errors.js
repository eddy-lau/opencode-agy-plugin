/**
 * Typed errors for the official Antigravity CLI (`agy acp`) client.
 */

export class GatewayError extends Error {
  /**
   * @param {string} message
   * @param {{
   *   code?: string,
   *   status?: number | null,
   *   rpcCode?: number | null,
   *   details?: unknown,
   *   cause?: unknown,
   *   cascadeId?: string | null,
   * }} [opts]
   */
  constructor(message, opts = {}) {
    super(message);
    this.name = "GatewayError";
    this.code = opts.code || "acp_error";
    this.status = opts.status ?? null;
    this.rpcCode = opts.rpcCode ?? null;
    this.details = opts.details ?? null;
    this.cascadeId = opts.cascadeId ?? null;
    if (opts.cause !== undefined) {
      this.cause = opts.cause;
    }
  }
}

export const AcpError = GatewayError;

/**
 * Classifies an ACP JSON-RPC error object into a typed GatewayError.
 *
 * Known Antigravity ACP error codes:
 * - -32000: Authentication required (run `agy` or `agy acp --login`)
 * - -32002: Session not found (or saved by non-CLI surface like Antigravity IDE/App)
 * - -32602: Invalid params
 * - -32601: Method not found
 *
 * @param {{ code?: number, message?: string, data?: unknown }} rpcError
 * @param {{ method?: string, cascadeId?: string | null }} [context]
 */
export function classifyAcpError(rpcError, context = {}) {
  const rpcCode = typeof rpcError?.code === "number" ? rpcError.code : null;
  const rawMessage = String(rpcError?.message || "ACP request failed").trim();
  const lower = rawMessage.toLowerCase();

  if (rpcCode === -32000 || lower.includes("authentication required") || lower.includes("not authenticated")) {
    return new GatewayError(
      `${rawMessage} (sign in once with \`agy\` or \`agy acp --login\`)`,
      {
        code: "auth_required",
        status: 401,
        rpcCode,
        details: rpcError?.data ?? null,
        cascadeId: context.cascadeId ?? null,
      }
    );
  }

  if (rpcCode === -32002 || lower.includes("session not found") || lower.includes("not found")) {
    return new GatewayError(rawMessage, {
      code: "not_found",
      status: 404,
      rpcCode,
      details: rpcError?.data ?? null,
      cascadeId: context.cascadeId ?? null,
    });
  }

  if (rpcCode === -32602) {
    return new GatewayError(rawMessage, {
      code: "invalid_params",
      status: 400,
      rpcCode,
      details: rpcError?.data ?? null,
      cascadeId: context.cascadeId ?? null,
    });
  }

  if (rpcCode === -32601) {
    return new GatewayError(rawMessage, {
      code: "method_not_found",
      status: 501,
      rpcCode,
      details: rpcError?.data ?? null,
      cascadeId: context.cascadeId ?? null,
    });
  }

  return new GatewayError(
    context.method ? `${context.method}: ${rawMessage}` : rawMessage,
    {
      code: "rpc_error",
      status: null,
      rpcCode,
      details: rpcError?.data ?? null,
      cascadeId: context.cascadeId ?? null,
    }
  );
}

const RECOVERABLE_TRANSPORT_RE =
  /ACP transport closed|ACP client has been closed|agy acp exited|agy acp stdin is not writable|agy acp process error/i;
const UNRECOVERABLE_BINARY_RE = /binary not found|ENOENT/i;

/**
 * Returns true when an error or disconnect message represents a recoverable
 * `agy acp` subprocess/stdio transport failure (as opposed to missing binary,
 * auth, not-found, validation, or application RPC errors).
 *
 * @param {unknown} errOrMessage
 */
export function isRecoverableTransportError(errOrMessage) {
  if (!errOrMessage) return false;
  const msg =
    typeof errOrMessage === "string"
      ? errOrMessage
      : String(errOrMessage?.message || errOrMessage || "");
  if (!msg || UNRECOVERABLE_BINARY_RE.test(msg)) return false;
  if (typeof errOrMessage === "object") {
    const code = String(errOrMessage.code || "");
    if (
      code === "auth_required" ||
      code === "not_found" ||
      code === "invalid_params" ||
      code === "method_not_found" ||
      code === "busy" ||
      code === "timeout"
    ) {
      return false;
    }
  }
  return RECOVERABLE_TRANSPORT_RE.test(msg);
}
