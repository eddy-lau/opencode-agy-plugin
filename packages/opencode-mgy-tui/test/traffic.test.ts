import { describe, expect, test } from "bun:test"
import fs from "node:fs"
import os from "node:os"
import path from "node:path"
import type { LanguageModelV3StreamPart } from "@ai-sdk/provider"
import {
  normalizeMessagesPayload,
  type CascadeWatcher,
  type CascadeWatcherOptions,
  type GatewayClient,
} from "@mgy-toolkit/gateway-client"
import { createMgyServerClient } from "../src/gateway.ts"
import { createMgyProviderSdk } from "../src/provider.ts"
import type { RpcTrafficEntry } from "../src/rpc.ts"
import { SessionMap } from "../src/session-map.ts"
import { TrafficStore } from "../src/traffic.ts"

function tempMapPath(name: string): string {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "mgy-traffic-test-"))
  return path.join(dir, `${name}.json`)
}

describe("TrafficStore", () => {
  test("redacts secrets, summarizes cascadeConfigRaw, and truncates oversized payloads", () => {
    const store = new TrafficStore({ maxPayloadChars: 600 })

    // Sensitive query params & headers
    const req = store.recordHttpRequest({
      url: "http://127.0.0.1:58900/gateway/cascade/messages?cascadeId=cas-1&ticket=super-secret-ticket&csrf=abc",
      method: "GET",
      headers: {
        Authorization: "Bearer secret-token",
        Cookie: "sid=xyz",
        "X-Csrf-Token": "csrf-123",
        "X-Client-Message-Id": "mgy-msg-1",
      },
    })
    expect(req.entry.payload).not.toContain("super-secret-ticket")
    expect(req.entry.payload).toContain("ticket=REDACTED")
    expect(req.entry.headers?.Authorization).toBe("[REDACTED]")
    expect(req.entry.headers?.Cookie).toBe("[REDACTED]")
    expect(req.entry.headers?.["X-Csrf-Token"]).toBe("[REDACTED]")
    expect(req.entry.headers?.["X-Client-Message-Id"]).toBe("mgy-msg-1")

    // /gateway/models strips accountEmail
    const modelsResp = store.recordHttpResponse({
      url: "http://127.0.0.1:58900/gateway/models",
      method: "GET",
      status: 200,
      durationMs: 12,
      bodyText: JSON.stringify({
        accountEmail: "user@example.com",
        models: [{ id: "gemini-4", name: "Gemini", accountEmail: "nested@example.com" }],
      }),
    })
    expect(modelsResp.isNoise).toBe(true)
    expect(modelsResp.payload).not.toContain("accountEmail")
    expect(modelsResp.payload).not.toContain("user@example.com")
    expect(modelsResp.payload).not.toContain("nested@example.com")

    // /api/v1/auth/ws-ticket redacts ticket
    const ticketResp = store.recordHttpResponse({
      url: "http://127.0.0.1:58900/api/v1/auth/ws-ticket",
      method: "POST",
      status: 200,
      durationMs: 5,
      bodyText: JSON.stringify({ ticket: "live-ws-ticket-999" }),
    })
    expect(ticketResp.isNoise).toBe(true)
    expect(ticketResp.payload).not.toContain("live-ws-ticket-999")
    expect(ticketResp.payload).toContain("[REDACTED]")

    // cascadeConfigRaw summarized while raw messages/toolDetails preserved
    const rawMsgResp = store.recordHttpResponse({
      url: "http://127.0.0.1:58900/gateway/cascade/messages?cascadeId=cas-2",
      method: "GET",
      status: 200,
      durationMs: 18,
      bodyText: JSON.stringify({
        cascadeId: "cas-2",
        status: "CASCADE_RUN_STATUS_IDLE",
        cascadeConfigRaw: "Z".repeat(5000),
        messages: [{ id: "m1", type: "agent", text: "Hello raw", toolDetails: [{ name: "read_file" }] }],
      }),
    })
    expect(rawMsgResp.isNoise).toBe(false)
    expect(rawMsgResp.payload).toContain("omitted cascadeConfigRaw: 5000 bytes")
    expect(rawMsgResp.payload).toContain("Hello raw")
    expect(rawMsgResp.payload).toContain("read_file")

    // Oversized payload capped cleanly with accurate original bytes
    const hugeBody = JSON.stringify({
      cascadeId: "cas-3",
      messages: [{ id: "m9", type: "agent", text: "A".repeat(2000) }],
    })
    const bigResp = store.recordHttpResponse({
      url: "http://127.0.0.1:58900/gateway/cascade/messages?cascadeId=cas-3",
      method: "GET",
      status: 200,
      durationMs: 25,
      bodyText: hugeBody,
    })
    expect(bigResp.truncated).toBe(true)
    expect(bigResp.bytes).toBe(Buffer.byteLength(hugeBody, "utf8"))
    expect(bigResp.payload.length).toBeLessThanOrEqual(600)
    expect(bigResp.payload).toContain("\n") // pretty-printed before truncation

    store.dispose()
  })

  test("deduplicates identical poll/WS snapshots as noise while surfacing deltas and errors", () => {
    const store = new TrafficStore()

    // Status GET is always noise when 200, never noise on 500
    const statusOk = store.recordHttpResponse({
      url: "http://127.0.0.1:58900/gateway/status",
      method: "GET",
      status: 200,
      durationMs: 4,
      bodyText: JSON.stringify({ status: "ok" }),
    })
    expect(statusOk.isNoise).toBe(true)

    const statusErr = store.recordHttpResponse({
      url: "http://127.0.0.1:58900/gateway/status",
      method: "GET",
      status: 503,
      durationMs: 4,
      bodyText: JSON.stringify({ error: "upstream down" }),
    })
    expect(statusErr.isError).toBe(true)
    expect(statusErr.isNoise).toBe(false)

    // First messages snapshot -> shown (not noise)
    const snap1 = JSON.stringify({
      cascadeId: "cas-1",
      status: "CASCADE_RUN_STATUS_RUNNING",
      totalSteps: 1,
      totalMessages: 1,
      messages: [{ id: "a1", type: "agent", text: "Hello" }],
    })
    const r1 = store.recordHttpResponse({
      url: "http://127.0.0.1:58900/gateway/cascade/messages?cascadeId=cas-1",
      method: "GET",
      status: 200,
      durationMs: 10,
      bodyText: snap1,
    })
    expect(r1.isNoise).toBe(false)

    // Identical repeat poll -> marked as noise
    const r2 = store.recordHttpResponse({
      url: "http://127.0.0.1:58900/gateway/cascade/messages?cascadeId=cas-1",
      method: "GET",
      status: 200,
      durationMs: 9,
      bodyText: snap1,
    })
    expect(r2.isNoise).toBe(true)

    // Identical WS frame -> also suppressed as noise
    const wsDup = store.recordWsEvent({
      url: "ws://127.0.0.1:58900/gateway/cascade/stream?cascadeId=cas-1&ticket=abc",
      kind: "ws.frame",
      raw: snap1,
    })
    expect(wsDup.isNoise).toBe(true)

    // WS progress / noop frames -> noise
    const wsProg = store.recordWsEvent({
      url: "ws://127.0.0.1:58900/gateway/cascade/stream?cascadeId=cas-1",
      kind: "ws.frame",
      raw: JSON.stringify({ type: "progress", cascadeId: "cas-1" }),
    })
    expect(wsProg.isNoise).toBe(true)

    // WS text delta -> NOT noise!
    const snap2 = JSON.stringify({
      cascadeId: "cas-1",
      status: "CASCADE_RUN_STATUS_RUNNING",
      totalSteps: 1,
      totalMessages: 1,
      messages: [{ id: "a1", type: "agent", text: "Hello world!" }],
    })
    const wsDelta = store.recordWsEvent({
      url: "ws://127.0.0.1:58900/gateway/cascade/stream?cascadeId=cas-1",
      kind: "ws.frame",
      raw: snap2,
    })
    expect(wsDelta.isNoise).toBe(false)
    expect(wsDelta.summary).toContain("Hello world!")

    // WS error -> never noise
    const wsErr = store.recordWsEvent({
      url: "ws://127.0.0.1:58900/gateway/cascade/stream?cascadeId=cas-1&ticket=secret99",
      kind: "ws.error",
      error: "socket hung up on ?ticket=secret99",
    })
    expect(wsErr.isError).toBe(true)
    expect(wsErr.isNoise).toBe(false)
    expect(wsErr.payload).not.toContain("secret99")

    // Default list omits noise; includeNoise shows all
    const clean = store.list({ cascadeId: "cas-1" })
    expect(clean.map((e) => e.seq)).toEqual([r1.seq, wsDelta.seq, wsErr.seq])

    const all = store.list({ cascadeId: "cas-1", includeNoise: true })
    expect(all.length).toBe(6)

    store.dispose()
  })

  test("enforces ring buffer cap, lease-gated live emission, and scoped/global clear", () => {
    let now = 1_700_000_000_000
    const emitted: RpcTrafficEntry[] = []
    const store = new TrafficStore({
      maxEntries: 10,
      leaseTtlMs: 30_000,
      reaperIntervalMs: 60_000,
      nowFn: () => now,
      onEntry: (e) => emitted.push(e),
    })

    // Without subscribers: buffers in memory, does NOT emit live RPC events
    for (let i = 1; i <= 12; i++) {
      store.recordAiSdkPrompt({
        modelId: "default",
        kind: "primary",
        sessionID: i % 2 === 0 ? "ses_b" : "ses_a",
        cascadeId: i % 2 === 0 ? "cas-b" : "cas-a",
        workspaceDir: "/tmp/repo",
        extractedPrompt: `prompt ${i}`,
        rawPrompt: [{ role: "user", content: [{ type: "text", text: `prompt ${i}` }] }],
      })
    }
    expect(store.totalBuffered()).toBe(10)
    expect(emitted).toHaveLength(0)
    expect(store.list()[0]!.seq).toBe(3) // 1 and 2 evicted

    // Subscribe activates live emission
    store.subscribe("pane-1")
    store.recordAiSdkPrompt({
      modelId: "default",
      kind: "primary",
      sessionID: "ses_a",
      cascadeId: "cas-a",
      workspaceDir: "/tmp/repo",
      extractedPrompt: "live prompt",
      rawPrompt: [],
    })
    expect(emitted).toHaveLength(1)
    expect(emitted[0]!.summary).toContain("live prompt")

    // Expire lease -> stops emitting
    now += 31_000
    store.recordAiSdkPrompt({
      modelId: "default",
      kind: "primary",
      sessionID: "ses_a",
      cascadeId: "cas-a",
      workspaceDir: "/tmp/repo",
      extractedPrompt: "after expiry",
      rawPrompt: [],
    })
    expect(emitted).toHaveLength(1)
    expect(store.activeSubscriberCount()).toBe(0)

    // Scoped clear removes only ses_a entries
    const clearedA = store.clear({ sessionID: "ses_a", cascadeId: "cas-a" })
    expect(clearedA).toBeGreaterThan(0)
    expect(store.list({ sessionID: "ses_a" })).toHaveLength(0)
    expect(store.list({ sessionID: "ses_b" }).length).toBeGreaterThan(0)

    // Global clear empties everything
    store.clear()
    expect(store.totalBuffered()).toBe(0)

    store.dispose()
  })
})

describe("wrapped createMgyServerClient & MgyLanguageModel traffic capture", () => {
  test("correlates turn-1 POST /gateway/cascade/new with sessionID, backfills cascadeId, and captures WS frames", async () => {
    const store = new TrafficStore()
    let wsHandlers: any = null
    const wsSent: string[] = []

    const fetchImpl = async (input: string | URL | Request, _init?: RequestInit) => {
      const url = typeof input === "string" ? input : input instanceof URL ? input.toString() : input.url
      if (url.includes("/gateway/slash-commands")) {
        return new Response(JSON.stringify({ commands: [] }), { status: 200 })
      }
      if (url.includes("/gateway/cascade/new")) {
        return new Response(JSON.stringify({ cascadeId: "cas-new-1234" }), { status: 200 })
      }
      if (url.includes("/api/v1/auth/ws-ticket")) {
        return new Response(JSON.stringify({ ticket: "secret-ticket-1" }), { status: 200 })
      }
      if (url.includes("SendUserCascadeMessage")) {
        return new Response(JSON.stringify({ ok: true }), { status: 200 })
      }
      return new Response(null, { status: 204 })
    }

    const wsOpenFn = (_url: string, handlers: any = {}) => {
      wsHandlers = handlers
      return {
        sendText(text: string) {
          wsSent.push(text)
        },
        close() {
          handlers.onClose?.()
        },
      }
    }

    const client = createMgyServerClient("http://127.0.0.1:58900", {
      traffic: store,
      fetchImpl,
      wsOpenFn,
    })

    const created = await store.runWithSession("ses_first", () =>
      client.createSession({ workspaceDir: "/tmp/repo", prompt: "explain traffic" }),
    )
    expect(created.cascadeId).toBe("cas-new-1234")

    await store.runWithSession("ses_first", () =>
      client.sendMessage({ cascadeId: "cas-new-1234", text: "follow up", queueIfBusy: false }),
    )

    const conn = await store.runWithSession("ses_first", () =>
      client.openCascadeStream("cas-new-1234", {
        onOpen: () => {},
        onMessage: () => {},
      }),
    )
    wsHandlers.onOpen()
    wsHandlers.onMessage(
      JSON.stringify({
        cascadeId: "cas-new-1234",
        status: "CASCADE_RUN_STATUS_IDLE",
        totalSteps: 2,
        totalMessages: 2,
        messages: [{ id: "a1", type: "agent", text: "Raw WS reply" }],
      }),
    )
    conn.sendText('{"ping":1}')
    conn.close()

    const sessionTraffic = store.list({ sessionID: "ses_first", cascadeId: "cas-new-1234" })
    const newReq = sessionTraffic.find((e) => e.kind === "http.request" && e.target === "/gateway/cascade/new")
    const newResp = sessionTraffic.find((e) => e.kind === "http.response" && e.target === "/gateway/cascade/new")
    const sendReq = sessionTraffic.find((e) => e.kind === "http.request" && e.target === "SendUserCascadeMessage")
    const wsFrame = sessionTraffic.find((e) => e.kind === "ws.frame")
    const wsSend = sessionTraffic.find((e) => e.kind === "ws.send")

    expect(newReq).toBeDefined()
    expect(newReq?.sessionID).toBe("ses_first")
    expect(newReq?.cascadeId).toBe("cas-new-1234") // backfilled from response!
    expect(newReq?.payload).toContain("explain traffic")

    expect(newResp?.cascadeId).toBe("cas-new-1234")
    expect(newResp?.status).toBe(200)

    expect(sendReq?.summary).toContain("follow up")
    expect(wsFrame?.payload).toContain("Raw WS reply")
    expect(wsSend?.payload).toBe('{"ping":1}')
    expect(wsSent).toEqual(['{"ping":1}'])

    store.dispose()
  })

  test("MgyLanguageModel records aisdk.prompt, batched aisdk.stream, and aisdk.finish alongside gateway traffic", async () => {
    const map = new SessionMap({ filePath: tempMapPath("provider-traffic") })
    const store = new TrafficStore({
      resolveSessionId: (cid) => map.getByCascade(cid)?.sessionID,
    })

    const fetchImpl = async (input: string | URL | Request) => {
      const url = typeof input === "string" ? input : input instanceof URL ? input.toString() : input.url
      if (url.includes("/gateway/slash-commands")) {
        return new Response(JSON.stringify({ commands: [] }), { status: 200 })
      }
      if (url.includes("/gateway/cascade/new")) {
        return new Response(JSON.stringify({ cascadeId: "cas-live-1" }), { status: 200 })
      }
      return new Response(JSON.stringify({}), { status: 200 })
    }

    const client = createMgyServerClient("http://127.0.0.1:58900", {
      traffic: store,
      fetchImpl,
    })

    let watcherOpts: CascadeWatcherOptions | undefined
    const createWatcherFn = (_c: GatewayClient, cascadeId: string, opts: CascadeWatcherOptions = {}): CascadeWatcher => {
      watcherOpts = opts
      return {
        cascadeId,
        start() {},
        stop() {},
        async refresh() {
          opts.onUpdate?.(
            normalizeMessagesPayload({
              cascadeId,
              trajectoryId: "traj-1",
              title: "Traffic Demo",
              status: "CASCADE_RUN_STATUS_RUNNING",
              totalSteps: 1,
              totalMessages: 2,
              messages: [
                { id: "u1", type: "user", text: "hi agy" },
                { id: "a1", type: "agent", thinking: "thinking hard", text: "Hello from agy!" },
              ],
            }),
          )
          opts.onUpdate?.(
            normalizeMessagesPayload({
              cascadeId,
              trajectoryId: "traj-1",
              title: "Traffic Demo",
              status: "CASCADE_RUN_STATUS_IDLE",
              totalSteps: 2,
              totalMessages: 2,
              contextMeter: { usedTokens: 1200, outputTokens: 42 },
              messages: [
                { id: "u1", type: "user", text: "hi agy" },
                { id: "a1", type: "agent", thinking: "thinking hard", text: "Hello from agy!" },
              ],
            }),
          )
        },
        getSnapshot: () => null,
        isStopped: () => false,
        isWsConnected: () => true,
      }
    }

    const sdk = createMgyProviderSdk({
      client,
      sessionMap: map,
      workspaceDir: "/tmp/repo",
      traffic: store,
      createWatcherFn,
      settleMs: 10,
      emptySettleMs: 10,
    })

    const model = sdk.languageModel("default")

    // Auxiliary title request -> marked as noise
    const auxRes = await model.doStream({
      prompt: [{ role: "user", content: [{ type: "text", text: "Generate title" }] }],
      headers: { "x-mgy-session": "ses_demo", "x-mgy-kind": "title" },
    })
    const auxReader = auxRes.stream.getReader()
    while (!(await auxReader.read()).done) {}

    // Primary prompt with OpenCode <system-reminder> tag
    const { stream } = await model.doStream({
      prompt: [
        {
          role: "user",
          content: [
            { type: "text", text: "<system-reminder>internal note</system-reminder>\nhi agy" },
          ],
        },
      ],
      headers: { "x-mgy-session": "ses_demo", "x-mgy-kind": "primary" },
    })

    const parts: LanguageModelV3StreamPart[] = []
    const reader = stream.getReader()
    while (true) {
      const { value, done } = await reader.read()
      if (done) break
      if (value) parts.push(value)
    }

    expect(watcherOpts).toBeDefined()
    expect(parts.some((p) => p.type === "text-delta" && p.delta === "Hello from agy!")).toBe(true)

    // Session-scoped non-noise entries include BOTH aisdk and gateway layers (excluding aux title noise)
    const entries = store.list({ sessionID: "ses_demo", cascadeId: "cas-live-1" })
    const aiPrompt = entries.find((e) => e.kind === "aisdk.prompt")
    const gwCreateReq = entries.find((e) => e.kind === "http.request" && e.target === "/gateway/cascade/new")
    const aiStream = entries.find((e) => e.kind === "aisdk.stream")
    const aiFinish = entries.find((e) => e.kind === "aisdk.finish")

    expect(aiPrompt).toBeDefined()
    expect(aiPrompt?.cascadeId).toBe("cas-live-1") // backfilled!
    expect(aiPrompt?.payload).toContain("<system-reminder>internal note</system-reminder>")
    expect(aiPrompt?.payload).toContain('"extractedPrompt":"hi agy"')

    expect(gwCreateReq).toBeDefined()
    expect(gwCreateReq?.sessionID).toBe("ses_demo")
    expect(gwCreateReq?.cascadeId).toBe("cas-live-1")

    expect(aiStream).toBeDefined()
    expect(aiStream?.payload).toContain("Hello from agy!")
    expect(aiStream?.payload).toContain("thinking hard")

    expect(aiFinish).toBeDefined()
    expect(aiFinish?.summary).toContain("in:1200")
    expect(aiFinish?.summary).toContain("out:42")

    // Layer filters work cleanly
    expect(store.list({ sessionID: "ses_demo", layer: "aisdk" }).every((e) => e.layer === "aisdk")).toBe(true)
    expect(store.list({ sessionID: "ses_demo", layer: "gateway" }).every((e) => e.layer === "gateway")).toBe(true)

    // Noise toggle reveals the auxiliary title call
    const withNoise = store.list({ sessionID: "ses_demo", includeNoise: true })
    expect(withNoise.some((e) => e.kind === "aisdk.prompt" && e.isNoise && e.summary.includes("aux:title"))).toBe(true)

    store.dispose()
  })
})
