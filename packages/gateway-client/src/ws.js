import crypto from "node:crypto";
import net from "node:net";
import tls from "node:tls";
import { GatewayError } from "./errors.js";
import { redactText, redactUrl } from "./url.js";

/**
 * Encode an RFC 6455 client-to-server masked frame.
 */
export function encodeWsFrame(opcode, payload) {
  const data = Buffer.isBuffer(payload) ? payload : Buffer.from(payload);
  const mask = crypto.randomBytes(4);
  let header;
  if (data.length < 126) {
    header = Buffer.from([0x80 | opcode, 0x80 | data.length]);
  } else if (data.length < 65536) {
    header = Buffer.alloc(4);
    header[0] = 0x80 | opcode;
    header[1] = 0x80 | 126;
    header.writeUInt16BE(data.length, 2);
  } else {
    header = Buffer.alloc(10);
    header[0] = 0x80 | opcode;
    header[1] = 0x80 | 127;
    header.writeUInt32BE(Math.floor(data.length / 4294967296), 2);
    header.writeUInt32BE(data.length >>> 0, 6);
  }
  const masked = Buffer.alloc(data.length);
  for (let i = 0; i < data.length; i++) masked[i] = data[i] ^ mask[i % 4];
  return Buffer.concat([header, mask, masked]);
}

/**
 * Decode complete RFC 6455 frames from a buffer, extracting mask bytes BEFORE
 * advancing the buffer (fixes the slice-before-unmask bug).
 *
 * @param {Buffer} buf
 * @returns {{ frames: Array<{ fin: boolean, opcode: number, payload: Buffer }>, rest: Buffer }}
 */
export function parseWsFrames(buf) {
  const frames = [];
  let offset = 0;

  while (offset + 2 <= buf.length) {
    const b0 = buf[offset];
    const b1 = buf[offset + 1];
    const fin = (b0 & 0x80) !== 0;
    const opcode = b0 & 0x0f;
    const masked = (b1 & 0x80) !== 0;
    let len = b1 & 0x7f;
    let headerLen = 2;

    if (len === 126) {
      if (offset + 4 > buf.length) break;
      len = buf.readUInt16BE(offset + 2);
      headerLen = 4;
    } else if (len === 127) {
      if (offset + 10 > buf.length) break;
      const hi = buf.readUInt32BE(offset + 2);
      const lo = buf.readUInt32BE(offset + 6);
      len = hi * 4294967296 + lo;
      headerLen = 10;
    }

    const maskStart = offset + headerLen;
    const payloadStart = maskStart + (masked ? 4 : 0);
    const frameEnd = payloadStart + len;
    if (frameEnd > buf.length) break;

    const payload = Buffer.from(buf.subarray(payloadStart, frameEnd));
    if (masked) {
      const mask0 = buf[maskStart];
      const mask1 = buf[maskStart + 1];
      const mask2 = buf[maskStart + 2];
      const mask3 = buf[maskStart + 3];
      for (let i = 0; i < payload.length; i++) {
        const m = i % 4 === 0 ? mask0 : i % 4 === 1 ? mask1 : i % 4 === 2 ? mask2 : mask3;
        payload[i] ^= m;
      }
    }

    frames.push({ fin, opcode, payload });
    offset = frameEnd;
  }

  return {
    frames,
    rest: offset > 0 ? Buffer.from(buf.subarray(offset)) : buf,
  };
}

export function resolveWsConnectOptions(urlStr) {
  const u = new URL(urlStr);
  const isSecure = u.protocol === "wss:" || u.protocol === "https:";
  const defaultPort = isSecure ? 443 : 80;
  const port = u.port ? Number(u.port) : defaultPort;
  const originScheme = isSecure ? "https:" : "http:";
  const origin = `${originScheme}//${u.host}`;
  return {
    url: u,
    isSecure,
    host: u.hostname,
    port,
    servername: u.hostname,
    path: `${u.pathname}${u.search}`,
    hostHeader: u.host,
    defaultOrigin: origin,
    redactedUrl: redactUrl(urlStr),
  };
}

/**
 * Open a minimal RFC 6455 WebSocket connection with explicit Origin header,
 * supporting both ws:// (node:net) and wss:// (node:tls).
 */
export function openGatewayWebSocket(urlStr, handlers = {}) {
  const connOpts = resolveWsConnectOptions(urlStr);
  const key = crypto.randomBytes(16).toString("base64");
  const origin = handlers.origin || connOpts.defaultOrigin;
  const userAgent = handlers.userAgent || "mgy-gateway-client";

  const sock = handlers.connectFn
    ? handlers.connectFn(connOpts)
    : connOpts.isSecure
      ? tls.connect({
          host: connOpts.host,
          port: connOpts.port,
          servername: connOpts.servername,
          rejectUnauthorized: handlers.rejectUnauthorized ?? true,
        })
      : net.connect({ host: connOpts.host, port: connOpts.port });

  let headerDone = false;
  let buf = Buffer.alloc(0);
  let fragOpcode = null;
  let fragParts = [];
  let closed = false;

  const finishClose = () => {
    if (closed) return;
    closed = true;
    try {
      sock.destroy();
    } catch {}
    handlers.onClose?.();
  };

  const sendUpgrade = () => {
    sock.write(
      `GET ${connOpts.path} HTTP/1.1\r\n` +
        `Host: ${connOpts.hostHeader}\r\n` +
        "Upgrade: websocket\r\n" +
        "Connection: Upgrade\r\n" +
        `Sec-WebSocket-Key: ${key}\r\n` +
        "Sec-WebSocket-Version: 13\r\n" +
        `Origin: ${origin}\r\n` +
        `User-Agent: ${userAgent}\r\n\r\n`
    );
  };

  const connectEvent = connOpts.isSecure && !handlers.connectFn ? "secureConnect" : "connect";
  sock.on(connectEvent, sendUpgrade);

  sock.on("data", (chunk) => {
    buf = Buffer.concat([buf, chunk]);
    if (!headerDone) {
      const idx = buf.indexOf("\r\n\r\n");
      if (idx < 0) return;
      const head = buf.subarray(0, idx).toString("utf8");
      buf = Buffer.from(buf.subarray(idx + 4));
      if (!/^HTTP\/1\.1 101\b/.test(head)) {
        const first = redactText(head.split("\r\n")[0] || "invalid response");
        handlers.onError?.(
          new GatewayError(`WS handshake failed (${connOpts.redactedUrl}): ${first}`, {
            code: "ws_error",
            url: connOpts.redactedUrl,
          })
        );
        finishClose();
        return;
      }
      headerDone = true;
      handlers.onOpen?.();
    }

    const parsed = parseWsFrames(buf);
    buf = parsed.rest;
    for (const frame of parsed.frames) {
      const { fin, opcode, payload } = frame;
      if (opcode === 0x9) {
        try {
          sock.write(encodeWsFrame(0xa, payload));
        } catch {}
        continue;
      }
      if (opcode === 0xa) continue;
      if (opcode === 0x8) {
        finishClose();
        return;
      }
      if (opcode === 0x1 || opcode === 0x2) {
        if (fin) {
          handlers.onMessage?.(opcode === 0x1 ? payload.toString("utf8") : payload);
        } else {
          fragOpcode = opcode;
          fragParts = [payload];
        }
      } else if (opcode === 0x0) {
        fragParts.push(payload);
        if (fin && fragOpcode != null) {
          const all = Buffer.concat(fragParts);
          handlers.onMessage?.(fragOpcode === 0x1 ? all.toString("utf8") : all);
          fragOpcode = null;
          fragParts = [];
        }
      }
    }
  });

  sock.on("error", (err) => {
    const safeErr = new GatewayError(
      `WS error (${connOpts.redactedUrl}): ${redactText(err?.message || String(err))}`,
      { code: "ws_error", url: connOpts.redactedUrl, cause: err }
    );
    handlers.onError?.(safeErr);
    finishClose();
  });
  sock.on("close", finishClose);

  return {
    sendText(text) {
      if (closed) return;
      sock.write(encodeWsFrame(0x1, Buffer.from(String(text), "utf8")));
    },
    close() {
      if (closed) return;
      try {
        sock.write(encodeWsFrame(0x8, Buffer.alloc(0)));
      } catch {}
      finishClose();
    },
  };
}
