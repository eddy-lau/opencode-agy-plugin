import { describe, expect, test } from "bun:test"
import { EventEmitter } from "node:events"
import fs from "node:fs"
import os from "node:os"
import path from "node:path"
import type { LanguageModelV3StreamPart } from "@ai-sdk/provider"
import {
  normalizeMessagesPayload,
  type CascadeWatcher,
  type CascadeWatcherOptions,
  type GatewayClient,
} from "../src/acp/index.js"
import { createAgyServerClient } from "../src/gateway.ts"
import { createAgyProviderSdk } from "../src/provider.ts"
import type { RpcTrafficEntry } from "../src/rpc.ts"
import { SessionMap } from "../src/session-map.ts"
import { TrafficStore } from "../src/traffic.ts"

function tempMapPath(name: string): string {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "agy-traffic-test-"))
  return path.join(dir, `${name}.json`)
}

function makeMockAcpSpawn(handlers: Record<string, (params: any, push: (o: any) => void) => any>) {
  return (() => {
    const proc = new EventEmitter() as any
    proc.pid = 7777
    proc.killed = false
    proc.stdout = new EventEmitter()
    proc.stdout.setEncoding = () => {}
    proc.stderr = new EventEmitter()
    proc.stderr.setEncoding = () => {}
    proc.stdin = new EventEmitter()
    proc.stdin.destroyed = false
    proc.stdin.writable = true

    const push = (obj: any) => proc.stdout.emit("data", `${JSON.stringify(obj)}\n`)

    let buf = ""
    proc.stdin.write = (chunk: string | Buffer) => {
      buf += typeof chunk === "string" ? chunk : chunk.toString("utf8")
      let idx: number
      while ((idx = buf.indexOf("\n")) >= 0) {
        const line = buf.slice(0, idx).trim()
        buf = buf.slice(idx + 1)
        if (!line) continue
        const msg = JSON.parse(line)
        queueMicrotask(async () => {
          if (msg.id !== undefined && msg.method) {
            if (msg.method === "initialize") {
              push({
                jsonrpc: "2.0",
                id: msg.id,
                result: {
                  protocolVersion: 1,
                  agentInfo: { name: "Antigravity ACP Server", version: "1.6.1" },
                  agentCapabilities: { loadSession: true },
                },
              })
              return
            }
            const fn = handlers[msg.method]
            const res = fn ? await fn(msg.params, push) : {}
            push({ jsonrpc: "2.0", id: msg.id, result: res ?? {} })
          }
        })
      }
      return true
    }
    proc.stdin.end = () => {
      proc.stdin.writable = false
    }
    proc.kill = () => {
      if (proc.killed) return true
      proc.killed = true
      queueMicrotask(() => proc.emit("exit", 0, "SIGTERM"))
      return true
    }
    return proc
  }) as any
}

describe("TrafficStore (ACP + AI SDK)", () => {
  test("redacts sensitive keys, strips accountEmail, and truncates oversized payloads", () => {
    const store = new TrafficStore({ maxPayloadChars: 600 })

    const req = store.recordAcpWireEvent({
      kind: "acp.request",
      direction: "out",
      timestamp: new Date().toISOString(),
      id: 2,
      method: "session/prompt",
      sessionId: "sess-1",
      params: {
        sessionId: "sess-1",
        token: "super-secret-token",
        apiKey: "AIzaSyD12345678901234567890",
        accountEmail: "user@example.com",
        prompt: [{ type: "text", text: "Check Bearer abcdef1234567890" }],
      },
    })
    expect(req.layer).toBe("acp")
    expect(req.isNoise).toBe(false)
    expect(req.payload).not.toContain("super-secret-token")
    expect(req.payload).not.toContain("AIzaSyD")
    expect(req.payload).not.toContain("user@example.com")
    expect(req.payload).not.toContain("abcdef1234567890")
    expect(req.payload).toContain("[REDACTED]")

    const bigText = "A".repeat(2000)
    const bigEntry = store.recordAcpWireEvent({
      kind: "acp.notification",
      direction: "in",
      timestamp: new Date().toISOString(),
      method: "session/update",
      sessionId: "sess-2",
      params: {
        sessionId: "sess-2",
        update: {
          sessionUpdate: "tool_call",
          toolCallId: "tc-1",
          name: "read_file",
          status: "completed",
          rawOutput: bigText,
        },
      },
    })
    expect(bigEntry.truncated).toBe(true)
    expect(bigEntry.bytes).toBeGreaterThan(2000)
    expect(bigEntry.payload.length).toBeLessThanOrEqual(600)
    expect(bigEntry.payload).toContain("\n") // pretty-printed before truncation

    store.dispose()
  })

  test("classifies noisy ACP chunks/polls vs real tool calls, permissions, and errors", () => {
    const store = new TrafficStore()
    const ts = new Date().toISOString()

    // session/list is noise when ok, never noise on error
    const listOk = store.recordAcpWireEvent({
      kind: "acp.response",
      direction: "in",
      timestamp: ts,
      id: 1,
      method: "session/list",
      durationMs: 12,
      result: { sessions: [] },
    })
    expect(listOk.isNoise).toBe(true)

    const listErr = store.recordAcpWireEvent({
      kind: "acp.response",
      direction: "in",
      timestamp: ts,
      id: 2,
      method: "session/list",
      durationMs: 8,
      error: { code: -32000, message: "Authentication required" },
    })
    expect(listErr.isError).toBe(true)
    expect(listErr.isNoise).toBe(false)

    // Streaming token chunks & available_commands_update are noise by default
    const chunk = store.recordAcpWireEvent({
      kind: "acp.notification",
      direction: "in",
      timestamp: ts,
      method: "session/update",
      sessionId: "sess-1",
      params: {
        sessionId: "sess-1",
        update: { sessionUpdate: "agent_message_chunk", content: { type: "text", text: "hi" } },
      },
    })
    expect(chunk.isNoise).toBe(true)

    // tool_call, permission request, and turn usage_update are NOT noise
    const tool = store.recordAcpWireEvent({
      kind: "acp.notification",
      direction: "in",
      timestamp: ts,
      method: "session/update",
      sessionId: "sess-1",
      params: {
        sessionId: "sess-1",
        update: { sessionUpdate: "tool_call", name: "run_command", status: "pending", title: "bun test" },
      },
    })
    expect(tool.isNoise).toBe(false)

    const perm = store.recordAcpWireEvent({
      kind: "acp.server_request",
      direction: "in",
      timestamp: ts,
      id: "perm-1",
      method: "session/request_permission",
      sessionId: "sess-1",
      params: {
        sessionId: "sess-1",
        toolCall: { name: "run_command", title: "bun test" },
      },
    })
    expect(perm.isNoise).toBe(false)
    expect(perm.summary).toContain("bun test")

    const clean = store.list({ cascadeId: "sess-1" })
    expect(clean.map((e) => e.seq)).toEqual([tool.seq, perm.seq])

    const all = store.list({ cascadeId: "sess-1", includeNoise: true })
    expect(all.length).toBe(3)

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
    expect(store.list()[0]!.seq).toBe(3)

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

    const clearedA = store.clear({ sessionID: "ses_a", cascadeId: "cas-a" })
    expect(clearedA).toBeGreaterThan(0)
    expect(store.list({ sessionID: "ses_a" })).toHaveLength(0)
    expect(store.list({ sessionID: "ses_b" }).length).toBeGreaterThan(0)

    store.clear()
    expect(store.totalBuffered()).toBe(0)

    store.dispose()
  })
})

describe("wrapped createAgyServerClient & AgyLanguageModel ACP traffic capture", () => {
  test("correlates turn-1 session/new with sessionID, backfills cascadeId, and captures ACP notifications", async () => {
    const store = new TrafficStore()
    const spawnFn = makeMockAcpSpawn({
      "session/new": () => ({
        sessionId: "sess-new-1234",
        models: { currentModelId: "gemini-4-neon-high", availableModels: [] },
        modes: { currentModeId: "default", availableModes: [] },
      }),
      "session/prompt": (params, push) => {
        push({
          jsonrpc: "2.0",
          method: "session/update",
          params: {
            sessionId: params.sessionId,
            update: {
              sessionUpdate: "tool_call",
              toolCallId: "tc-1",
              name: "read_file",
              status: "completed",
              title: "package.json",
            },
          },
        })
        return { stopReason: "end_turn", usage: { inputTokens: 20, outputTokens: 5 } }
      },
    })

    const client = createAgyServerClient({
      agyBin: "/opt/bin/agy",
      spawnFn,
      traffic: store,
    })

    const created = await store.runWithSession("ses_first", () =>
      client.createSession({ workspaceDir: "/tmp", prompt: "explain traffic", waitForCompletion: true }),
    )
    expect(created.cascadeId).toBe("sess-new-1234")

    const sessionTraffic = store.list({ sessionID: "ses_first", cascadeId: "sess-new-1234" })
    const newReq = sessionTraffic.find((e) => e.kind === "acp.request" && e.target === "session/new")
    const newResp = sessionTraffic.find((e) => e.kind === "acp.response" && e.target === "session/new")
    const promptReq = sessionTraffic.find((e) => e.kind === "acp.request" && e.target === "session/prompt")
    const toolNotif = sessionTraffic.find((e) => e.kind === "acp.notification" && e.target === "update:tool_call")

    expect(newReq).toBeDefined()
    expect(newReq?.sessionID).toBe("ses_first")
    expect(newReq?.cascadeId).toBe("sess-new-1234") // backfilled from response!
    expect(newResp?.cascadeId).toBe("sess-new-1234")
    expect(promptReq?.summary).toContain("explain traffic")
    expect(toolNotif?.summary).toContain("read_file")

    await client.close()
    store.dispose()
  })

  test("AgyLanguageModel records aisdk.prompt, batched aisdk.stream, and aisdk.finish alongside ACP traffic", async () => {
    const map = new SessionMap({ filePath: tempMapPath("provider-traffic") })
    const store = new TrafficStore({
      resolveSessionId: (cid) => map.getByCascade(cid)?.sessionID,
    })

    const spawnFn = makeMockAcpSpawn({
      "session/new": () => ({
        sessionId: "sess-live-1",
        models: { currentModelId: "gemini-4-neon-high", availableModels: [] },
        modes: { currentModeId: "default", availableModes: [] },
      }),
      "session/prompt": () => ({ stopReason: "end_turn" }),
    })

    const client = createAgyServerClient({
      agyBin: "/opt/bin/agy",
      spawnFn,
      traffic: store,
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
              trajectoryId: cascadeId,
              title: "Traffic Demo",
              status: "RUNNING",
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
              trajectoryId: cascadeId,
              title: "Traffic Demo",
              status: "IDLE",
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

    const sdk = createAgyProviderSdk({
      client,
      sessionMap: map,
      workspaceDir: "/tmp",
      traffic: store,
      createWatcherFn,
      settleMs: 10,
      emptySettleMs: 10,
    })

    const model = sdk.languageModel("default")

    // Auxiliary title request -> marked as noise
    const auxRes = await model.doStream({
      prompt: [{ role: "user", content: [{ type: "text", text: "Generate title" }] }],
      headers: { "x-agy-session": "ses_demo", "x-agy-kind": "title" },
    })
    const auxReader = auxRes.stream.getReader()
    while (!(await auxReader.read()).done) {}

    // Primary prompt with OpenCode <system-reminder> tag
    const { stream } = await model.doStream({
      prompt: [
        {
          role: "user",
          content: [{ type: "text", text: "<system-reminder>internal note</system-reminder>\nhi agy" }],
        },
      ],
      headers: { "x-agy-session": "ses_demo", "x-agy-kind": "primary" },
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

    const entries = store.list({ sessionID: "ses_demo", cascadeId: "sess-live-1" })
    const aiPrompt = entries.find((e) => e.kind === "aisdk.prompt")
    const acpCreateReq = entries.find((e) => e.kind === "acp.request" && e.target === "session/new")
    const aiStream = entries.find((e) => e.kind === "aisdk.stream")
    const aiFinish = entries.find((e) => e.kind === "aisdk.finish")

    expect(aiPrompt).toBeDefined()
    expect(aiPrompt?.cascadeId).toBe("sess-live-1")
    expect(aiPrompt?.payload).toContain("<system-reminder>internal note</system-reminder>")
    expect(aiPrompt?.payload).toContain('"extractedPrompt":"hi agy"')

    expect(acpCreateReq).toBeDefined()
    expect(acpCreateReq?.sessionID).toBe("ses_demo")
    expect(acpCreateReq?.cascadeId).toBe("sess-live-1")

    expect(aiStream).toBeDefined()
    expect(aiStream?.payload).toContain("Hello from agy!")
    expect(aiStream?.payload).toContain("thinking hard")

    expect(aiFinish).toBeDefined()
    expect(aiFinish?.summary).toContain("in:1200")
    expect(aiFinish?.summary).toContain("out:42")

    expect(store.list({ sessionID: "ses_demo", layer: "aisdk" }).every((e) => e.layer === "aisdk")).toBe(true)
    expect(store.list({ sessionID: "ses_demo", layer: "acp" }).every((e) => e.layer === "acp")).toBe(true)

    const withNoise = store.list({ sessionID: "ses_demo", includeNoise: true })
    expect(withNoise.some((e) => e.kind === "aisdk.prompt" && e.isNoise && e.summary.includes("aux:title"))).toBe(true)

    await client.close()
    store.dispose()
  })

  test("preserves real prompt/response entries across hundreds of noisy ACP chunk notifications", () => {
    const store = new TrafficStore({ maxEntries: 40 })

    for (let i = 1; i <= 14; i++) {
      store.recordAiSdkPrompt({
        modelId: "default",
        kind: "primary",
        sessionID: "ses_wait",
        cascadeId: "cas-wait",
        workspaceDir: "/tmp/repo",
        extractedPrompt: `real prompt ${i}`,
        rawPrompt: [],
      })
    }
    const waitEntry = store.recordAiSdkInteraction({
      modelId: "default",
      sessionID: "ses_wait",
      cascadeId: "cas-wait",
      phase: "waiting",
      interactionType: "permission",
      title: "Allow executing this command?",
      target: "git push origin main",
    })
    expect(waitEntry.kind).toBe("aisdk.interaction")
    expect(waitEntry.isNoise).toBe(false)

    // Flood with 200 noisy token chunk notifications
    const ts = new Date().toISOString()
    for (let i = 0; i < 200; i++) {
      store.recordAcpWireEvent({
        kind: "acp.notification",
        direction: "in",
        timestamp: ts,
        method: "session/update",
        sessionId: "cas-wait",
        params: {
          sessionId: "cas-wait",
          update: { sessionUpdate: "agent_message_chunk", content: { type: "text", text: `tok${i}` } },
        },
      })
    }

    const realEntries = store.list({ sessionID: "ses_wait", includeNoise: false })
    expect(realEntries).toHaveLength(15)
    expect(realEntries[0]!.summary).toContain("real prompt 1")
    expect(realEntries[14]!.kind).toBe("aisdk.interaction")
    expect(store.totalBuffered()).toBeLessThanOrEqual(40)

    store.dispose()
  })

  test("abbreviates large base64 media blobs and summarizes multimodal prompts & session/fork cleanly", () => {
    const store = new TrafficStore()
    const bigB64 = "A".repeat(4096)
    const entry = store.recordAcpWireEvent({
      kind: "acp.request",
      direction: "out",
      timestamp: new Date().toISOString(),
      id: 9,
      method: "session/prompt",
      sessionId: "cas-media-1",
      params: {
        sessionId: "cas-media-1",
        prompt: [
          { type: "text", text: "What is in this screenshot?" },
          { type: "image", mimeType: "image/png", data: bigB64 },
        ],
      },
    })
    expect(entry.summary).toContain("+1 img")
    expect(entry.payload).toContain("[base64 image/png · ~3 KB]")
    expect(entry.payload).not.toContain(bigB64)

    const forkReq = store.recordAcpWireEvent({
      kind: "acp.request",
      direction: "out",
      timestamp: new Date().toISOString(),
      id: 10,
      method: "session/fork",
      sessionId: "cas-media-1",
      params: { sessionId: "cas-media-1", cwd: "/tmp/repo", mcpServers: [] },
    })
    expect(forkReq.summary).toBe("session/fork · cas-medi")

    const forkRes = store.recordAcpWireEvent({
      kind: "acp.response",
      direction: "in",
      timestamp: new Date().toISOString(),
      id: 10,
      method: "session/fork",
      sessionId: "cas-fork-2",
      durationMs: 14,
      result: { sessionId: "cas-fork-2" },
    })
    expect(forkRes.summary).toBe("ok 14ms · session cas-fork")

    // Sensitive MCP env/header values & authenticate apiKey are redacted in wire logs
    const mcpReq = store.recordAcpWireEvent({
      kind: "acp.request",
      direction: "out",
      timestamp: new Date().toISOString(),
      id: 11,
      method: "session/new",
      params: {
        cwd: "/tmp/repo",
        mcpServers: [
          { name: "s1", command: "/bin/s1", args: [], env: [{ name: "OPENAI_API_KEY", value: "sk-live-secret" }] },
          { type: "http", name: "s2", url: "https://ex.com", headers: [{ name: "Authorization", value: "Bearer supersecret" }] },
        ],
      },
    })
    expect(mcpReq.payload).not.toContain("sk-live-secret")
    expect(mcpReq.payload).not.toContain("supersecret")
    expect(mcpReq.payload).toContain('"[REDACTED]"')

    const authReq = store.recordAcpWireEvent({
      kind: "acp.request",
      direction: "out",
      timestamp: new Date().toISOString(),
      id: 12,
      method: "authenticate",
      params: { methodId: "gemini-api-key", _meta: { apiKey: "AIza-secret-123" } },
    })
    expect(authReq.summary).toBe("authenticate · gemini-api-key")
    expect(authReq.payload).not.toContain("AIza-secret-123")

    const cfgReq = store.recordAcpWireEvent({
      kind: "acp.request",
      direction: "out",
      timestamp: new Date().toISOString(),
      id: 13,
      method: "session/set_config_option",
      sessionId: "cas-media-1",
      params: { sessionId: "cas-media-1", configId: "thought_level", value: "xhigh" },
    })
    expect(cfgReq.summary).toBe("set_config · thought_level=xhigh")
    store.dispose()
  })
})
