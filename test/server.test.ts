import { describe, expect, test } from "bun:test"
import {
  filterAndSortSessions,
  sanitizeInteractionForRpc,
  sanitizeStatusForRpc,
} from "../src/gateway.ts"
import { registerLiveAgySdk } from "../src/index.ts"
import { convertOpenCodeMcpConfigsToAcp } from "../src/mcp.ts"
import type { AgyProviderSdk } from "../src/provider.ts"
import { TrafficStore } from "../src/traffic.ts"
import { buildOpenCodeImportPayload } from "../src/ui/history-import.ts"
import {
  buildWorkspaceConfigKey,
  createWorkspaceRuntimePool,
} from "../src/workspace-pool.ts"

describe("opencode-agy-plugin server DTO sanitization", () => {
  test("sanitizeStatusForRpc normalizes gateway status and counts", () => {
    const out = sanitizeStatusForRpc({
      status: "connected",
      gateway: { name: "Antigravity ACP Server", version: "1.6.1" },
      upstream: { isHealthy: true },
      summary: { total: 5, running: 1, action: 2, error: 0, idle: 2 },
    } as any)

    expect(out.connected).toBe(true)
    expect(out.upstreamHealthy).toBe(true)
    expect(out.gatewayVersion).toBe("1.6.1")
    expect(out.skipPermissions).toBe(false)
    expect(out.summary.totalActive).toBe(5)
    expect(out.summary.runningCount).toBe(1)
    expect(out.summary.actionCount).toBe(2)

    const skipOut = sanitizeStatusForRpc({
      status: "connected",
      gateway: { name: "Antigravity ACP Server", version: "1.6.1" },
      upstream: { isHealthy: true },
      summary: { total: 1, running: 0, action: 0, error: 0, idle: 1 },
      skipPermissions: true,
    } as any)
    expect(skipOut.skipPermissions).toBe(true)
  })

  test("sanitizeInteractionForRpc truncates oversized toolArguments and preserves options", () => {
    const out = sanitizeInteractionForRpc({
      key: "acp_perm:cid:1:call_1",
      type: "run_command",
      stepIndex: 4,
      substepIndex: 0,
      trajectoryId: "tid-1",
      title: "Allow running command?",
      description: "",
      target: "echo hi",
      toolArguments: "x".repeat(5_000),
      suggestedDirectoryScope: "",
      options: [
        { id: "allow", text: "Allow", isDeny: false, scope: 1 },
        { id: "deny", text: "Deny", isDeny: true, scope: 0 },
      ],
      hasWriteIn: false,
      writeInLabel: "",
      defaultOptionId: "allow",
      questions: [],
      isMultiSelect: false,
      riskLevel: "",
      riskReason: "",
    })

    expect(out.toolArguments.length).toBeLessThanOrEqual(1000)
    expect(out.options).toHaveLength(2)
    expect(out.options[0].id).toBe("allow")
  })
})

describe("filterAndSortSessions", () => {
  test("filters by cwd scope and search query", () => {
    const sessions = [
      {
        id: "s1",
        cascadeId: "s1",
        trajectoryId: "t1",
        title: "Toolkit work",
        status: "IDLE" as const,
        resolvedStatus: "IDLE" as const,
        rawStatus: "",
        needsInput: false,
        actionKind: null,
        isWorking: false,
        hasRunningTasks: false,
        hasError: false,
        errorMessage: null,
        isUnread: false,
        triageBucket: null,
        workspaceName: null,
        repoName: "opencode-agy-plugin",
        currentBranch: "main",
        environmentKind: "local",
        stepCount: 3,
        lastModifiedTime: "2026-12-19T10:00:00Z",
        createdTime: "",
        workspaces: [],
        workspaceUris: [],
        paths: ["/tmp/repo-a"],
      },
      {
        id: "s2",
        cascadeId: "s2",
        trajectoryId: "t2",
        title: "Other repo",
        status: "ACTION" as const,
        resolvedStatus: "ACTION" as const,
        rawStatus: "",
        needsInput: true,
        actionKind: "proceed",
        isWorking: false,
        hasRunningTasks: false,
        hasError: false,
        errorMessage: null,
        isUnread: true,
        triageBucket: "pending",
        workspaceName: null,
        repoName: "other",
        currentBranch: "dev",
        environmentKind: "local",
        stepCount: 8,
        lastModifiedTime: "2026-12-19T11:00:00Z",
        createdTime: "",
        workspaces: [],
        workspaceUris: [],
        paths: ["/tmp/repo-b"],
      },
    ]

    expect(filterAndSortSessions(sessions, "/tmp/repo-a", { scope: "cwd" }).map((s) => s.id)).toEqual(["s1"])
    expect(filterAndSortSessions(sessions, "/tmp/repo-a", { scope: "all", query: "other" }).map((s) => s.id)).toEqual([
      "s2",
    ])
  })
})

describe("registerLiveAgySdk", () => {
  test("routes cached SDK and LanguageModel instances to the newly registered SDK after /reload", async () => {
    const calls: string[] = []
    const makeStubSdk = (tag: string): AgyProviderSdk => {
      const makeModel = (modelId: string) =>
        ({
          specificationVersion: "v3" as const,
          provider: "agy",
          modelId,
          supportedUrls: {},
          async doGenerate() {
            calls.push(`generate:${tag}:${modelId}`)
            return {} as any
          },
          async doStream() {
            calls.push(`stream:${tag}:${modelId}`)
            return { stream: new ReadableStream() } as any
          },
        }) as any
      return {
        languageModel: makeModel,
        chat: makeModel,
        abortSessionTurn: (sid) => {
          calls.push(`abort:${tag}:${sid}`)
          return true
        },
        isTurnActive: (sid) => {
          calls.push(`active:${tag}:${sid}`)
          return tag === "v2"
        },
      }
    }

    const reg1 = registerLiveAgySdk("/tmp/reload-test-ws", makeStubSdk("v1"))
    // Simulate OpenCode caching BOTH the sdk proxy and a LanguageModelV3 handle before /reload
    const cachedModel = reg1.proxy.languageModel("default")
    await cachedModel.doStream({ prompt: [], headers: { "x-agy-workspace": "/tmp/reload-test-ws" } } as any)
    expect(calls).toEqual(["stream:v1:default"])

    // Simulate /reload: v1 unregisters and v2 registers for the same workspace
    reg1.unregister()
    const reg2 = registerLiveAgySdk("/tmp/reload-test-ws", makeStubSdk("v2"))
    try {
      // Cached LanguageModelV3 handle from v1 automatically routes to live v2!
      await cachedModel.doStream({ prompt: [], headers: { "x-agy-workspace": "/tmp/reload-test-ws" } } as any)
      await reg1.proxy.languageModel("gemini-4-neon-high").doGenerate({ prompt: [], headers: {} } as any)
      reg1.proxy.abortSessionTurn("ses_1")
      expect(reg1.proxy.isTurnActive("ses_1")).toBe(true)
      expect(calls).toEqual([
        "stream:v1:default",
        "stream:v2:default",
        "generate:v2:gemini-4-neon-high",
        "abort:v2:ses_1",
        "active:v2:ses_1",
      ])

      // Overlapping unregister of v1 must NOT evict v2
      reg1.unregister()
      await cachedModel.doStream({ prompt: [], headers: {} } as any)
      expect(calls[calls.length - 1]).toBe("stream:v2:default")
    } finally {
      reg2.unregister()
    }
  })

  test("keeps a workspace on its own pooled SDK during a multi-workspace reload gap", async () => {
    const calls: string[] = []
    const makeStubSdk = (tag: string): AgyProviderSdk => {
      const makeModel = (modelId: string) =>
        ({
          specificationVersion: "v3" as const,
          provider: "agy",
          modelId,
          supportedUrls: {},
          async doGenerate() {
            calls.push(`generate:${tag}:${modelId}`)
            return {} as any
          },
          async doStream() {
            calls.push(`stream:${tag}:${modelId}`)
            return { stream: new ReadableStream() } as any
          },
        }) as any
      return {
        languageModel: makeModel,
        chat: makeModel,
        abortSessionTurn: () => false,
        isTurnActive: () => false,
      }
    }

    const regA = registerLiveAgySdk("/tmp/reload-gap-ws-a", makeStubSdk("wsA"))
    const regB = registerLiveAgySdk("/tmp/reload-gap-ws-b", makeStubSdk("wsB"))
    try {
      const cachedModelA = regA.proxy.languageModel("default")
      // Workspace A unregisters transiently before its reloaded setup() re-registers; Workspace B is still registered.
      regA.unregister()
      await cachedModelA.doStream({ prompt: [], headers: { "x-agy-workspace": "/tmp/reload-gap-ws-a" } } as any)
      // Must NOT jump to wsB!
      expect(calls).toEqual(["stream:wsA:default"])
    } finally {
      regB.unregister()
    }
  })
})

describe("WorkspaceRuntimePool (hot-reload survival without ACP transport closed)", () => {
  function makeFakeClient(tag: string) {
    let busy = false
    let closed = false
    let closeCount = 0
    let mcpSource: any = undefined
    const idleListeners = new Set<() => void>()

    const client: any = {
      tag,
      agyBin: "/usr/local/bin/agy",
      transport: "acp",
      isConnected: () => !closed,
      isClosed: () => closed,
      hasActiveTurns: () => busy,
      onIdle(fn: () => void) {
        idleListeners.add(fn)
        return () => idleListeners.delete(fn)
      },
      setMcpServersSource(src: any) {
        mcpSource = src
      },
      getMcpSource: () => mcpSource,
      setBusy(next: boolean) {
        busy = next
        if (!busy) {
          for (const fn of [...idleListeners]) fn()
        }
      },
      async close() {
        closeCount += 1
        closed = true
        busy = false
      },
      getCloseCount: () => closeCount,
    }
    return client
  }

  test("reuses live ACP client across plugin reload without closing an active turn and rebinds bridge + traffic", async () => {
    const pool = createWorkspaceRuntimePool({ graceCloseMs: 60 })
    let createdCount = 0
    const emitted1: string[] = []
    const emitted2: string[] = []
    const cfgKey = buildWorkspaceConfigKey({ workspaceDir: "/tmp/pool-ws-1", acpCodeStamp: "v1" })

    const acq1 = pool.acquire({
      workspaceDir: "/tmp/pool-ws-1",
      configKey: cfgKey,
      bridge: { label: "v1" },
      onTrafficEntry: (e) => emitted1.push(e.summary),
      createRuntime: () => {
        createdCount += 1
        return {
          client: makeFakeClient(`c${createdCount}`),
          traffic: new TrafficStore({ reaperIntervalMs: 0 }),
        }
      },
    })

    expect(acq1.reused).toBe(false)
    expect(createdCount).toBe(1)

    // Simulate active mid-turn work + traffic subscriber + pending approval state
    const c1 = acq1.entry.client as any
    c1.setBusy(true)
    acq1.entry.traffic.subscribe("tui-1")
    acq1.entry.activePendingBySession.set("ses_1", { sessionID: "ses_1", cascadeId: "cas_1" })
    acq1.entry.sharedSyncState.activeAbortBySession.set("ses_1", () => {})

    // Simulate OpenCode reloading the plugin: old cleanup() calls release()
    acq1.release()
    expect(c1.getCloseCount()).toBe(0)
    expect(c1.isClosed()).toBe(false)

    // 10ms later, new setup() calls acquire() for the same workspace & config
    await new Promise((r) => setTimeout(r, 10))
    const acq2 = pool.acquire({
      workspaceDir: "/tmp/pool-ws-1",
      configKey: cfgKey,
      bridge: { label: "v2" },
      onTrafficEntry: (e) => emitted2.push(e.summary),
      createRuntime: () => {
        createdCount += 1
        return {
          client: makeFakeClient(`c${createdCount}`),
          traffic: new TrafficStore({ reaperIntervalMs: 0 }),
        }
      },
    })

    expect(acq2.reused).toBe(true)
    expect(createdCount).toBe(1)
    expect(acq2.entry.client).toBe(acq1.entry.client)
    expect(acq2.entry.bridge.current.label).toBe("v2")
    expect(acq2.entry.activePendingBySession.get("ses_1")?.cascadeId).toBe("cas_1")
    expect(acq2.entry.sharedSyncState.activeAbortBySession.has("ses_1")).toBe(true)

    // Traffic emitted after reload routes cleanly to v2's RPC emitter (not disposed v1)
    acq2.entry.traffic.recordAiSdkInteraction({
      modelId: "default",
      sessionID: "ses_1",
      cascadeId: "cas_1",
      phase: "resolved",
      interactionType: "steer",
      title: "after-reload",
      summary: "after-reload",
    })
    expect(emitted1).toEqual([])
    expect(emitted2).toEqual(["after-reload"])

    // Even past the original grace period, reused entry remains open
    await new Promise((r) => setTimeout(r, 90))
    expect(c1.getCloseCount()).toBe(0)

    c1.setBusy(false)
    acq2.release({ immediateIfIdle: true })
    expect(c1.getCloseCount()).toBe(1)
  })

  test("overlapping reload (acquire v2 before release v1) preserves v2 ownership without closing", async () => {
    const pool = createWorkspaceRuntimePool({ graceCloseMs: 20 })
    const cfgKey = buildWorkspaceConfigKey({ workspaceDir: "/tmp/pool-overlap", acpCodeStamp: "v1" })
    const emitted2: string[] = []

    const acq1 = pool.acquire({
      workspaceDir: "/tmp/pool-overlap",
      configKey: cfgKey,
      bridge: { label: "v1" },
      onTrafficEntry: () => {},
      createRuntime: () => ({
        client: makeFakeClient("c1"),
        traffic: new TrafficStore({ reaperIntervalMs: 0 }),
      }),
    })
    const acq2 = pool.acquire({
      workspaceDir: "/tmp/pool-overlap",
      configKey: cfgKey,
      bridge: { label: "v2" },
      onTrafficEntry: (e) => emitted2.push(e.summary),
      createRuntime: () => ({
        client: makeFakeClient("c2"),
        traffic: new TrafficStore({ reaperIntervalMs: 0 }),
      }),
    })

    expect(acq2.reused).toBe(true)
    acq2.entry.traffic.subscribe("tui-2")
    // Old cleanup() runs AFTER new setup()
    acq1.release()

    await new Promise((r) => setTimeout(r, 40))
    expect((acq2.entry.client as any).getCloseCount()).toBe(0)
    acq2.entry.traffic.recordAiSdkInteraction({
      modelId: "default",
      phase: "resolved",
      interactionType: "steer",
      title: "still-v2",
      summary: "still-v2",
    })
    expect(emitted2).toEqual(["still-v2"])

    await pool.closeAllNow()
  })

  test("retires old client on config/code change without killing an in-flight turn, closing once idle", async () => {
    const pool = createWorkspaceRuntimePool({ graceCloseMs: 50 })
    const cfgV1 = buildWorkspaceConfigKey({ workspaceDir: "/tmp/pool-retire", acpCodeStamp: "stamp-1" })
    const cfgV2 = buildWorkspaceConfigKey({ workspaceDir: "/tmp/pool-retire", acpCodeStamp: "stamp-2" })

    const acq1 = pool.acquire({
      workspaceDir: "/tmp/pool-retire",
      configKey: cfgV1,
      bridge: { label: "v1" },
      createRuntime: () => ({
        client: makeFakeClient("old"),
        traffic: new TrafficStore({ reaperIntervalMs: 0 }),
      }),
    })
    const oldClient = acq1.entry.client as any
    oldClient.setBusy(true)

    // Old plugin releases during reload, then new plugin acquires with changed config/code
    acq1.release()
    const acq2 = pool.acquire({
      workspaceDir: "/tmp/pool-retire",
      configKey: cfgV2,
      bridge: { label: "v2" },
      createRuntime: () => ({
        client: makeFakeClient("new"),
        traffic: new TrafficStore({ reaperIntervalMs: 0 }),
      }),
    })

    expect(acq2.reused).toBe(false)
    expect((acq2.entry.client as any).tag).toBe("new")
    // Old client MUST NOT be closed while its in-flight turn is still running!
    expect(oldClient.getCloseCount()).toBe(0)
    expect(oldClient.isClosed()).toBe(false)

    // The instant the old turn finishes, the retired old client closes cleanly
    oldClient.setBusy(false)
    expect(oldClient.getCloseCount()).toBe(1)
    expect(oldClient.isClosed()).toBe(true)

    await pool.closeAllNow()
  })

  test("evicts truly closed workspaces after graceCloseMs once idle, but never interrupts an active turn", async () => {
    const pool = createWorkspaceRuntimePool({ graceCloseMs: 25 })
    const cfgKey = buildWorkspaceConfigKey({ workspaceDir: "/tmp/pool-evict", acpCodeStamp: "v1" })

    const acq = pool.acquire({
      workspaceDir: "/tmp/pool-evict",
      configKey: cfgKey,
      bridge: { label: "v1" },
      createRuntime: () => ({
        client: makeFakeClient("evict-me"),
        traffic: new TrafficStore({ reaperIntervalMs: 0 }),
      }),
    })
    const c = acq.entry.client as any
    c.setBusy(true)
    acq.release()

    // Even after graceCloseMs expires, active turn keeps client alive
    await new Promise((r) => setTimeout(r, 50))
    expect(c.getCloseCount()).toBe(0)
    expect(pool.liveEntryCount()).toBe(1)

    // Once the active turn finishes, evicted workspace closes automatically
    c.setBusy(false)
    expect(c.getCloseCount()).toBe(1)
    expect(pool.liveEntryCount()).toBe(0)
    expect(pool.activeEntryCount()).toBe(0)
  })
})

describe("buildOpenCodeImportPayload (Option B native history import)", () => {
  test("converts prepared agy history into schema-valid OpenCode Session.Info + User/Assistant/Idle messages", () => {
    const payload = buildOpenCodeImportPayload(
      {
        cascadeId: "cas-imp-1234",
        workspaceDir: "/tmp/repo",
        title: "Refactor auth",
        mode: "accept-edits",
        modelId: "default",
        resolvedStatus: "IDLE",
        totalSteps: 5,
        totalMessages: 4,
        isBusy: false,
        hasPendingInteraction: false,
        tokens: { input: 42_000, output: 1_200, reasoning: 300, cache: { read: 38_000, write: 0 } },
        messages: [
          { id: "u1", type: "user", text: "Check auth.ts" },
          { id: "th1", type: "thinking", thinking: "Inspecting auth module" },
          {
            id: "tl1",
            type: "tools",
            tools: [
              {
                callId: "agy-hist-tool-1",
                toolName: "read",
                title: "Read auth.ts",
                inputJson: JSON.stringify({ path: "/tmp/repo/auth.ts" }),
                resultText: "Read auth.ts (12ms)\n\nexport const ok = true",
              },
            ],
          },
          { id: "a1", type: "agent", text: "Everything in `auth.ts` looks good." },
          { id: "u2", type: "user", text: "Thanks!" },
          { id: "a2", type: "agent", text: "You're welcome!" },
        ],
      },
      { projectID: "proj_123", nowMs: 1_760_000_000_000 },
    )

    expect(payload.info.id.startsWith("ses_")).toBe(true)
    expect(payload.info.projectID).toBe("proj_123")
    expect(payload.info.agent).toBe("build")
    expect(payload.info.model).toEqual({ providerID: "agy", id: "default", variant: "accept-edits" })
    expect(payload.info.tokens.input).toBe(42_000)
    expect(payload.info.metadata).toEqual({ agySessionId: "cas-imp-1234" })

    // Messages: User1 -> Assistant1 (reasoning + tool + text) -> User2 -> Assistant2 (text + tokens) -> Idle
    expect(payload.messages).toHaveLength(5)
    expect(payload.messages[0]).toMatchObject({ type: "user", text: "Check auth.ts" })
    expect(String(payload.messages[0]!.id).startsWith("msg_")).toBe(true)

    const a1 = payload.messages[1] as any
    expect(a1.type).toBe("assistant")
    expect(a1.content).toHaveLength(3)
    expect(a1.content[0]).toMatchObject({ type: "reasoning", text: "Inspecting auth module" })
    expect(a1.content[1]).toMatchObject({
      type: "tool",
      name: "read",
      executed: true,
      state: {
        status: "completed",
        input: { path: "/tmp/repo/auth.ts" },
        content: [{ type: "text", text: "Read auth.ts (12ms)\n\nexport const ok = true" }],
      },
    })
    expect(a1.content[2]).toMatchObject({ type: "text", text: "Everything in `auth.ts` looks good." })
    expect(a1.tokens).toBeUndefined()

    const a2 = payload.messages[3] as any
    expect(a2.type).toBe("assistant")
    expect(a2.tokens).toEqual({ input: 42_000, output: 1_200, reasoning: 300, cache: { read: 38_000, write: 0 } })

    expect(payload.messages[4]).toMatchObject({ type: "idle", outcome: "succeeded" })
  })
})

describe("convertOpenCodeMcpConfigsToAcp & status tier/auth sanitization", () => {
  test("converts enabled local stdio and remote HTTP OpenCode MCP configs into ACP mcpServers", () => {
    const out = convertOpenCodeMcpConfigsToAcp([
      [
        "serena",
        {
          type: "local",
          command: ["uvx", "--from", "serena", "serena-mcp"],
          environment: { LOG_LEVEL: "info" },
        },
      ],
      [
        "remote-docs",
        {
          type: "remote",
          url: "https://mcp.example.com/v1",
          headers: { Authorization: "Bearer tok" },
        },
      ],
      ["disabled-one", { type: "local", command: ["echo"], disabled: true }],
      ["bad-url", { type: "remote", url: "ftp://invalid" }],
    ])

    expect(out).toEqual([
      {
        name: "serena",
        command: "uvx",
        args: ["--from", "serena", "serena-mcp"],
        env: [{ name: "LOG_LEVEL", value: "info" }],
      },
      {
        type: "http",
        name: "remote-docs",
        url: "https://mcp.example.com/v1",
        headers: [{ name: "Authorization", value: "Bearer tok" }],
      },
    ])
  })

  test("sanitizeStatusForRpc preserves tierName, canLogout, and authMethods", () => {
    const out = sanitizeStatusForRpc({
      status: "connected",
      gateway: { name: "Antigravity ACP Server", version: "1.6.2" },
      upstream: {
        isHealthy: true,
        tier: { name: "Google AI Ultra", id: "g1-ultra-tier" },
        canLogout: true,
        authMethods: [{ id: "oauth-personal", name: "Continue with Google", description: "Browser login" }],
      },
      summary: { total: 1, running: 0, action: 0, error: 0, idle: 1 },
    } as any)

    expect(out.tierName).toBe("Google AI Ultra")
    expect(out.canLogout).toBe(true)
    expect(out.authMethods).toEqual([
      { id: "oauth-personal", name: "Continue with Google", description: "Browser login" },
    ])
  })
})
