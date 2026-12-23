import { describe, expect, test } from "bun:test"
import {
  filterAndSortSessions,
  sanitizeInteractionForRpc,
  sanitizeStatusForRpc,
} from "../src/gateway.ts"
import { registerLiveAgySdk } from "../src/index.ts"
import { convertOpenCodeMcpConfigsToAcp } from "../src/mcp.ts"
import type { AgyProviderSdk } from "../src/provider.ts"
import { buildOpenCodeImportPayload } from "../src/ui/history-import.ts"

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
