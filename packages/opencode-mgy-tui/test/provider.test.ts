import { describe, expect, test } from "bun:test"
import fs from "node:fs"
import os from "node:os"
import path from "node:path"
import type { LanguageModelV3StreamPart } from "@ai-sdk/provider"
import {
  normalizeMessagesPayload,
  normalizePendingInteraction,
  type CascadeWatcher,
  type CascadeWatcherOptions,
  type GatewayClient,
  type MessagesPayload,
} from "@mgy-toolkit/gateway-client"
import {
  AUTO_APPROVE_SESSION_LABEL,
  PROCEED_PLAN_LABEL,
  WAIT_FEEDBACK_LABEL,
  extractQuestionAnswers,
  handleMgyInteraction,
  handleMgyProceed,
  hasOpenCodeWildcardAllow,
  type OpenCodeInteractionHost,
} from "../src/interactions.ts"
import {
  MGY_DEFAULT_MODEL_ID,
  createMgyProviderSdk,
  extractUserPrompt,
  mapMgyToolDetail,
} from "../src/provider.ts"
import { SessionMap } from "../src/session-map.ts"

function tempMapPath(name: string): string {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "mgy-session-map-"))
  return path.join(dir, `${name}.json`)
}

function makeFakeWatcherHub() {
  const callbacks = new Map<string, CascadeWatcherOptions>()
  const stopped: string[] = []
  let refreshCalls = 0

  const createWatcherFn = (
    _client: GatewayClient,
    cascadeId: string,
    opts: CascadeWatcherOptions = {},
  ): CascadeWatcher => {
    let isStopped = false
    callbacks.set(cascadeId, opts)
    return {
      cascadeId,
      start() {},
      stop() {
        isStopped = true
        stopped.push(cascadeId)
      },
      async refresh() {
        refreshCalls += 1
      },
      getSnapshot: () => null,
      isStopped: () => isStopped,
      isWsConnected: () => true,
    }
  }

  return {
    createWatcherFn,
    push(cascadeId: string, rawPayload: Record<string, unknown>) {
      const snap = normalizeMessagesPayload({ cascadeId, ...rawPayload })
      callbacks.get(cascadeId)?.onUpdate?.(snap)
      return snap
    },
    stopped,
    getRefreshCalls: () => refreshCalls,
  }
}

describe("SessionMap", () => {
  test("persists bindings atomically across reloads and merges multi-instance writes", () => {
    const filePath = tempMapPath("multi")
    let now = 1_700_000_000_000
    const mapA = new SessionMap({ filePath, nowFn: () => (now += 1000) })
    const mapB = new SessionMap({ filePath, nowFn: () => (now += 1000) })

    mapA.bind("ses_a", {
      cascadeId: "cas-1111",
      trajectoryId: "traj-1",
      workspaceDir: "/tmp/repo-a",
      title: "Session A",
    })
    mapB.bind("ses_b", {
      cascadeId: "cas-2222",
      trajectoryId: "traj-2",
      workspaceDir: "/tmp/repo-b",
      title: "Session B",
    })

    // Fresh instance sees both bindings without either clobbering the other
    const mapC = new SessionMap({ filePath })
    expect(mapC.getBySession("ses_a")?.cascadeId).toBe("cas-1111")
    expect(mapC.getBySession("ses_b")?.cascadeId).toBe("cas-2222")
    expect(mapC.getByCascade("cas-2222")?.sessionID).toBe("ses_b")

    mapC.update("ses_a", { title: "Updated A", lastStepCount: 9 })
    expect(mapA.getBySession("ses_a")?.title).toBe("Updated A")
    expect(mapA.getBySession("ses_a")?.lastStepCount).toBe(9)

    expect(mapC.unbindCascade("cas-1111")).toBe(1)
    expect(mapC.getBySession("ses_a")).toBeUndefined()
  })

  test("resolves session auto-approve override ahead of global default", () => {
    const filePath = tempMapPath("auto")
    const map = new SessionMap({ filePath })

    expect(map.getAutoApprove("ses_1")).toBe(false)

    map.setAutoApprove({ enabled: true, scope: "global" })
    expect(map.getAutoApprove("ses_1")).toBe(true)
    expect(map.getAutoApprove("ses_2")).toBe(true)

    // Explicit session OFF beats global ON
    map.setAutoApprove({ sessionID: "ses_1", enabled: false, scope: "session" })
    expect(map.getAutoApprove("ses_1")).toBe(false)
    expect(map.getAutoApprove("ses_2")).toBe(true)

    // Persists across reload
    const reloaded = new SessionMap({ filePath })
    expect(reloaded.getAutoApproveState("ses_1")).toEqual({
      sessionEnabled: false,
      globalEnabled: true,
      effective: false,
    })
  })
})

describe("interactions", () => {
  test("extractQuestionAnswers handles multiple OpenCode tool result formats", () => {
    expect(extractQuestionAnswers({ answers: [["Allow"]] }, 1)).toEqual([["Allow"]])
    expect(extractQuestionAnswers({ metadata: { answers: [["A", "B"], ["C"]] } }, 2)).toEqual([
      ["A", "B"],
      ["C"],
    ])
    expect(
      extractQuestionAnswers({ output: 'User answered: "Pick one?"="Option 2", "Next?"="Foo, Bar"' }, 2),
    ).toEqual([["Option 2"], ["Foo", "Bar"]])
  })

  test("hasOpenCodeWildcardAllow detects allow-all session rules", () => {
    expect(hasOpenCodeWildcardAllow(undefined)).toBe(false)
    expect(
      hasOpenCodeWildcardAllow({ permissions: [{ action: "read", resource: "*", effect: "allow" }] }),
    ).toBe(false)
    expect(
      hasOpenCodeWildcardAllow({ permissions: [{ action: "*", resource: "*", effect: "allow" }] }),
    ).toBe(true)
  })

  test("auto-approves permission types when enabled without calling question tool", async () => {
    const map = new SessionMap({ filePath: tempMapPath("auto-perm") })
    map.setAutoApprove({ sessionID: "ses_1", enabled: true, scope: "session" })

    const submitted: any[] = []
    let questionCalls = 0
    const client = {
      submitInteraction: async (p: any) => {
        submitted.push(p)
        return { ok: true }
      },
    } as unknown as GatewayClient

    const host: OpenCodeInteractionHost = {
      listTools: async () => [
        {
          id: "question",
          name: "question",
          execute: async () => {
            questionCalls += 1
            return { answers: [["Allow"]] }
          },
        },
      ],
      getSession: async () => ({ agent: "build" }),
    }

    const pi = normalizePendingInteraction({
      type: "run_command",
      stepIndex: 5,
      trajectoryId: "traj-1",
      title: "Run bun test",
      options: [],
    })!

    const res = await handleMgyInteraction({
      host,
      client,
      sessionMap: map,
      sessionID: "ses_1",
      cascadeId: "cas-1",
      interaction: pi,
    })

    expect(res.handled).toBe(true)
    expect(res.autoApproved).toBe(true)
    expect(questionCalls).toBe(0)
    expect(submitted).toHaveLength(1)
    expect(submitted[0]).toMatchObject({
      cascadeId: "cas-1",
      type: "run_command",
      optionId: "1",
      allow: true,
      source: "opencode-mgy-tui",
    })
  })

  test("honors OpenCode wildcard allow unless session explicitly disabled auto-approve", async () => {
    const map = new SessionMap({ filePath: tempMapPath("wildcard") })
    const submitted: any[] = []
    let questionCalls = 0
    const client = {
      submitInteraction: async (p: any) => {
        submitted.push(p)
        return { ok: true }
      },
    } as unknown as GatewayClient

    const host: OpenCodeInteractionHost = {
      listTools: async () => [
        {
          id: "question",
          name: "question",
          execute: async () => {
            questionCalls += 1
            return { answers: [["Deny"]] }
          },
        },
      ],
      getSession: async () => ({
        agent: "build",
        permissions: [{ action: "*", resource: "*", effect: "allow" }],
      }),
    }

    const pi = normalizePendingInteraction({
      type: "file_permission",
      stepIndex: 2,
      trajectoryId: "traj-2",
      title: "Edit file",
      options: [
        { id: "allow_once", text: "Allow once", scope: 1 },
        { id: "deny", text: "Deny", isDeny: true, scope: 0 },
      ],
    })!

    // Session override unset -> wildcard allow auto-approves
    const res1 = await handleMgyInteraction({
      host,
      client,
      sessionMap: map,
      sessionID: "ses_auto",
      cascadeId: "cas-2",
      interaction: pi,
    })
    expect(res1.autoApproved).toBe(true)
    expect(questionCalls).toBe(0)

    // Explicit session OFF overrides OpenCode wildcard allow and prompts interactively
    map.setAutoApprove({ sessionID: "ses_auto", enabled: false, scope: "session" })
    const res2 = await handleMgyInteraction({
      host,
      client,
      sessionMap: map,
      sessionID: "ses_auto",
      cascadeId: "cas-2",
      interaction: pi,
    })
    expect(res2.autoApproved).toBe(false)
    expect(questionCalls).toBe(1)
    expect(submitted[1]).toMatchObject({ optionId: "deny", allow: false })
  })

  test("one-click 'Allow & auto-approve (this session)' enables session auto-approve and allows", async () => {
    const map = new SessionMap({ filePath: tempMapPath("upgrade") })
    const submitted: any[] = []
    const notified: string[] = []
    const client = {
      submitInteraction: async (p: any) => {
        submitted.push(p)
        return { ok: true }
      },
    } as unknown as GatewayClient

    let seenOptions: string[] = []
    const host: OpenCodeInteractionHost = {
      listTools: async () => [
        {
          id: "question",
          name: "question",
          execute: async (args: any) => {
            seenOptions = args.questions[0].options.map((o: any) => o.label)
            return { answers: [[AUTO_APPROVE_SESSION_LABEL]] }
          },
        },
      ],
      getSession: async () => ({ agent: "build" }),
    }

    const pi = normalizePendingInteraction({
      type: "permission",
      stepIndex: 3,
      trajectoryId: "traj-3",
      title: "Allow git push?",
      options: [
        { id: "allow", text: "Allow", scope: 1 },
        { id: "deny", text: "Deny", isDeny: true, scope: 0 },
      ],
    })!

    const res = await handleMgyInteraction({
      host,
      client,
      sessionMap: map,
      sessionID: "ses_upgrade",
      cascadeId: "cas-3",
      interaction: pi,
      onAutoApproveChanged: (sid) => notified.push(sid),
    })

    expect(seenOptions).toContain(AUTO_APPROVE_SESSION_LABEL)
    expect(res.handled).toBe(true)
    expect(res.enabledAutoApprove).toBe(true)
    expect(map.getAutoApprove("ses_upgrade")).toBe(true)
    expect(notified).toEqual(["ses_upgrade"])
    expect(submitted[0]).toMatchObject({ optionId: "allow", allow: true })
  })

  test("ask_question stays interactive even when global auto-approve is ON and maps multi-select + write-in", async () => {
    const map = new SessionMap({ filePath: tempMapPath("ask-q") })
    map.setAutoApprove({ enabled: true, scope: "global" })

    const submitted: any[] = []
    const client = {
      submitInteraction: async (p: any) => {
        submitted.push(p)
        return { ok: true }
      },
    } as unknown as GatewayClient

    const host: OpenCodeInteractionHost = {
      listTools: async () => [
        {
          id: "question",
          name: "question",
          execute: async () => ({
            metadata: {
              answers: [
                ["Option A", "Option C"],
                ["Custom typed reply"],
              ],
            },
          }),
        },
      ],
      getSession: async () => ({ agent: "build" }),
    }

    const pi = normalizePendingInteraction({
      type: "ask_question",
      stepIndex: 7,
      trajectoryId: "traj-q",
      title: "Design choices",
      questions: [
        {
          question: "Which features?",
          isMultiSelect: true,
          options: [
            { id: "a", text: "Option A" },
            { id: "b", text: "Option B" },
            { id: "c", text: "Option C" },
          ],
        },
        {
          question: "Any note?",
          hasWriteIn: true,
          options: [{ id: "none", text: "None" }],
        },
      ],
    })!

    const res = await handleMgyInteraction({
      host,
      client,
      sessionMap: map,
      sessionID: "ses_q",
      cascadeId: "cas-q",
      interaction: pi,
    })

    expect(res.handled).toBe(true)
    expect(res.autoApproved).toBe(false)
    expect(submitted[0].questionResponses).toEqual([
      { selectedOptionIds: ["a", "c"], writeInResponse: "", skipped: false },
      { selectedOptionIds: [], writeInResponse: "Custom typed reply", skipped: false },
    ])
  })

  test("aborted interaction (resolved remotely on iOS) cancels without submitting deny", async () => {
    const map = new SessionMap({ filePath: tempMapPath("abort-q") })
    const submitted: any[] = []
    const client = {
      submitInteraction: async (p: any) => {
        submitted.push(p)
        return { ok: true }
      },
    } as unknown as GatewayClient

    const abortController = new AbortController()
    const host: OpenCodeInteractionHost = {
      listTools: async () => [
        {
          id: "question",
          name: "question",
          execute: async (_args, ctx) =>
            new Promise((_resolve, reject) => {
              ctx.signal.addEventListener("abort", () => reject(new Error("aborted")))
            }),
        },
      ],
      getSession: async () => ({ agent: "build" }),
    }

    const pi = normalizePendingInteraction({
      type: "permission",
      stepIndex: 9,
      trajectoryId: "traj-9",
      title: "Run command",
      options: [{ id: "1", text: "Allow" }],
    })!

    const pending = handleMgyInteraction({
      host,
      client,
      sessionMap: map,
      sessionID: "ses_abort",
      cascadeId: "cas-abort",
      interaction: pi,
      signal: abortController.signal,
    })

    setTimeout(() => abortController.abort(), 10)
    const res = await pending
    expect(res.handled).toBe(false)
    expect(res.cancelled).toBe(true)
    expect(submitted).toHaveLength(0)
  })

  test("handleMgyProceed calls proceedPlan or pauses on Wait", async () => {
    const proceedCalls: any[] = []
    const client = {
      proceedPlan: async (p: any) => {
        proceedCalls.push(p)
        return { cascadeId: p.cascadeId, proceedArtifactUri: p.proceedArtifactUri, clientMessageId: "c1" }
      },
    } as unknown as GatewayClient

    const makeHost = (answer: string): OpenCodeInteractionHost => ({
      listTools: async () => [
        {
          id: "question",
          name: "question",
          execute: async () => ({ answers: [[answer]] }),
        },
      ],
      getSession: async () => ({ agent: "build" }),
    })

    const r1 = await handleMgyProceed({
      host: makeHost(PROCEED_PLAN_LABEL),
      client,
      sessionID: "ses_p",
      cascadeId: "cas-p",
      proceedArtifactUri: "file:///tmp/plan.md",
    })
    expect(r1.proceeded).toBe(true)
    expect(proceedCalls).toHaveLength(1)

    const r2 = await handleMgyProceed({
      host: makeHost(WAIT_FEEDBACK_LABEL),
      client,
      sessionID: "ses_p",
      cascadeId: "cas-p",
      proceedArtifactUri: "file:///tmp/plan.md",
    })
    expect(r2.proceeded).toBe(false)
    expect(proceedCalls).toHaveLength(1)
  })
})

describe("MgyLanguageModel provider", () => {
  test("extractUserPrompt strips OpenCode system-reminder blocks and preserves file notes", () => {
    const text = extractUserPrompt([
      {
        role: "user",
        content: [
          {
            type: "text",
            text: "<system-reminder>Internal note</system-reminder>\nRead package.json",
          },
          {
            type: "file",
            data: new Uint8Array([1, 2, 3]),
            mediaType: "image/png",
            filename: "screenshot.png",
          },
        ],
      },
    ])
    expect(text).toBe("Read package.json\n\n[Attached file: screenshot.png]")
  })

  test("mapMgyToolDetail maps agy toolDetails onto native OpenCode tool widgets", () => {
    const read = mapMgyToolDetail({
      name: "read_file",
      summary: "Read package.json",
      kind: "read",
      status: "completed",
      fileUri: "file:///tmp/repo/package.json",
      startLine: 1,
      endLine: 20,
      duration: 42,
    })
    expect(read.toolName).toBe("read")
    expect(read.input).toEqual({ path: "/tmp/repo/package.json", offset: 1, limit: 20 })
    expect(read.isTerminal).toBe(true)
    expect(read.isError).toBe(false)

    const shell = mapMgyToolDetail({
      name: "run_command",
      summary: "bun test",
      kind: "execute",
      status: "failed",
    })
    expect(shell.toolName).toBe("shell")
    expect(shell.input).toEqual({ command: "bun test" })
    expect(shell.isError).toBe(true)
  })

  test("auxiliary title request returns bound title without creating a gateway cascade", async () => {
    const map = new SessionMap({ filePath: tempMapPath("aux-title") })
    map.bind("ses_t", {
      cascadeId: "cas-existing",
      trajectoryId: "traj-1",
      workspaceDir: "/tmp/repo",
      title: "Fix gateway reconnect",
    })

    let createCalls = 0
    let sendCalls = 0
    const client = {
      createSession: async () => {
        createCalls += 1
        return { cascadeId: "cas-unexpected", workspaceUri: "file:///tmp/repo", model: null, isSlash: false, display: "", clientMessageId: "x" }
      },
      sendMessage: async () => {
        sendCalls += 1
        return { cascadeId: "cas-existing", queued: false, deliveryStrategy: null, model: null, isSlash: false, display: "", items: [], clientMessageId: "x" }
      },
    } as unknown as GatewayClient

    const sdk = createMgyProviderSdk({
      client,
      sessionMap: map,
      workspaceDir: "/tmp/repo",
    })

    const model = sdk.languageModel(MGY_DEFAULT_MODEL_ID)
    const result = await model.doGenerate({
      prompt: [{ role: "user", content: [{ type: "text", text: "Generate title" }] }],
      headers: { "x-mgy-session": "ses_t", "x-mgy-kind": "title" },
    })

    expect(createCalls).toBe(0)
    expect(sendCalls).toBe(0)
    expect(result.content).toEqual([{ type: "text", text: "Fix gateway reconnect" }])
  })

  test("streams reasoning, providerExecuted toolDetails, todowrite plan, markdown text, and contextMeter usage", async () => {
    const map = new SessionMap({ filePath: tempMapPath("stream-full") })
    const hub = makeFakeWatcherHub()
    const createArgs: any[] = []
    const discoveredTitles: string[] = []

    const client = {
      createSession: async (args: any) => {
        createArgs.push(args)
        return {
          cascadeId: "cas-stream-1",
          workspaceUri: "file:///tmp/repo",
          model: args.model ?? null,
          isSlash: false,
          display: args.prompt,
          clientMessageId: "c1",
        }
      },
      stopCascade: async () => ({ stoppedConversationIds: [], state: null }),
    } as unknown as GatewayClient

    const sdk = createMgyProviderSdk({
      client,
      sessionMap: map,
      workspaceDir: "/tmp/repo",
      createWatcherFn: hub.createWatcherFn,
      settleMs: 15,
      emptySettleMs: 40,
      startTimeoutMs: 500,
      onTitleDiscovered: ({ title }) => discoveredTitles.push(title),
    })

    const model = sdk.languageModel(MGY_DEFAULT_MODEL_ID)
    const { stream } = await model.doStream({
      prompt: [{ role: "user", content: [{ type: "text", text: "Read package.json" }] }],
      headers: { "x-mgy-session": "ses_stream", "x-mgy-kind": "primary" },
    })

    const partsPromise = (async () => {
      const out: LanguageModelV3StreamPart[] = []
      const reader = stream.getReader()
      while (true) {
        const { value, done } = await reader.read()
        if (done) break
        if (value) out.push(value)
      }
      return out
    })()

    // Wait briefly for createSession & watcher registration
    await new Promise((r) => setTimeout(r, 15))

    hub.push("cas-stream-1", {
      title: "Inspect package.json",
      trajectoryId: "traj-s1",
      status: "CASCADE_RUN_STATUS_RUNNING",
      isWorking: true,
      totalSteps: 2,
      messages: [
        { id: "m1", type: "user", role: "user", text: "Read package.json" },
        { id: "m2", type: "thinking", role: "assistant", text: "Let me check " },
      ],
    })

    hub.push("cas-stream-1", {
      title: "Inspect package.json",
      trajectoryId: "traj-s1",
      status: "CASCADE_RUN_STATUS_RUNNING",
      isWorking: true,
      totalSteps: 4,
      messages: [
        { id: "m1", type: "user", role: "user", text: "Read package.json" },
        { id: "m2", type: "thinking", role: "assistant", text: "Let me check package.json." },
        {
          id: "m3",
          type: "tools",
          role: "assistant",
          toolDetails: [
            {
              name: "read_file",
              summary: "Read package.json",
              kind: "read",
              status: "running",
              stepIndex: 3,
              fileUri: "file:///tmp/repo/package.json",
            },
          ],
        },
      ],
    })

    hub.push("cas-stream-1", {
      title: "Inspect package.json",
      trajectoryId: "traj-s1",
      status: "CASCADE_RUN_STATUS_IDLE",
      isWorking: false,
      totalSteps: 6,
      contextMeter: {
        inputTokens: 1200,
        cacheReadTokens: 400,
        outputTokens: 150,
        thinkingTokens: 30,
      },
      messages: [
        { id: "m1", type: "user", role: "user", text: "Read package.json" },
        { id: "m2", type: "thinking", role: "assistant", text: "Let me check package.json." },
        {
          id: "m3",
          type: "tools",
          role: "assistant",
          toolDetails: [
            {
              name: "read_file",
              summary: "Read package.json",
              kind: "read",
              status: "completed",
              stepIndex: 3,
              duration: 18,
              fileUri: "file:///tmp/repo/package.json",
            },
          ],
        },
        {
          id: "m4",
          type: "step_plan",
          role: "assistant",
          stepPlan: { items: [{ text: "Check name", status: "done" }] },
        },
        { id: "m5", type: "agent", role: "assistant", text: "The repo name is `mgy-toolkit`." },
      ],
    })

    const parts = await partsPromise

    // `mgy/default` must omit `model` so iOS/desktop active model is not overridden
    expect(createArgs).toHaveLength(1)
    expect(createArgs[0].model).toBeUndefined()
    expect(map.getBySession("ses_stream")?.cascadeId).toBe("cas-stream-1")
    expect(discoveredTitles).toEqual(["Inspect package.json"])

    const reasoningText = parts
      .filter((p): p is Extract<LanguageModelV3StreamPart, { type: "reasoning-delta" }> => p.type === "reasoning-delta")
      .map((p) => p.delta)
      .join("")
    expect(reasoningText).toBe("Let me check package.json.")

    const toolCalls = parts.filter(
      (p): p is Extract<LanguageModelV3StreamPart, { type: "tool-call" }> => p.type === "tool-call",
    )
    expect(toolCalls.map((t) => t.toolName)).toEqual(["read", "todowrite"])
    expect(toolCalls[0]?.providerExecuted).toBe(true)
    expect(toolCalls[0]?.dynamic).toBe(true)

    const toolResults = parts.filter(
      (p): p is Extract<LanguageModelV3StreamPart, { type: "tool-result" }> => p.type === "tool-result",
    )
    expect(toolResults).toHaveLength(2)

    const finalText = parts
      .filter((p): p is Extract<LanguageModelV3StreamPart, { type: "text-delta" }> => p.type === "text-delta")
      .map((p) => p.delta)
      .join("")
    expect(finalText).toBe("The repo name is `mgy-toolkit`.")

    const finish = parts.find(
      (p): p is Extract<LanguageModelV3StreamPart, { type: "finish" }> => p.type === "finish",
    )
    expect(finish?.usage.inputTokens.total).toBe(1200)
    expect(finish?.usage.inputTokens.cacheRead).toBe(400)
    expect(finish?.usage.outputTokens.total).toBe(150)
    expect(finish?.usage.outputTokens.reasoning).toBe(30)
  })

  test("follow-up turn skips baseline history and AbortSignal stops upstream cascade", async () => {
    const map = new SessionMap({ filePath: tempMapPath("followup-abort") })
    map.bind("ses_f", {
      cascadeId: "cas-f1",
      trajectoryId: "traj-f1",
      workspaceDir: "/tmp/repo",
      title: "Existing",
    })

    const hub = makeFakeWatcherHub()
    const sendCalls: any[] = []
    const stopCalls: string[] = []
    const baselineSnap: MessagesPayload = normalizeMessagesPayload({
      cascadeId: "cas-f1",
      trajectoryId: "traj-f1",
      status: "CASCADE_RUN_STATUS_IDLE",
      totalSteps: 2,
      messages: [
        { id: "old-1", type: "user", role: "user", text: "Earlier prompt" },
        { id: "old-2", type: "agent", role: "assistant", text: "Earlier reply" },
      ],
    })

    const client = {
      getMessages: async () => baselineSnap,
      sendMessage: async (args: any) => {
        sendCalls.push(args)
        return {
          cascadeId: args.cascadeId,
          queued: false,
          deliveryStrategy: null,
          model: args.model ?? null,
          isSlash: false,
          display: args.text,
          items: [],
          clientMessageId: "m2",
        }
      },
      stopCascade: async (cid: string) => {
        stopCalls.push(cid)
        return { stoppedConversationIds: [cid], state: null }
      },
    } as unknown as GatewayClient

    const sdk = createMgyProviderSdk({
      client,
      sessionMap: map,
      workspaceDir: "/tmp/repo",
      createWatcherFn: hub.createWatcherFn,
      settleMs: 15,
      emptySettleMs: 40,
      startTimeoutMs: 500,
    })

    const abortController = new AbortController()
    const model = sdk.languageModel("claude-sonnet-4-6")
    const { stream } = await model.doStream({
      prompt: [{ role: "user", content: [{ type: "text", text: "Second turn" }] }],
      headers: { "x-mgy-session": "ses_f", "x-mgy-kind": "primary" },
      abortSignal: abortController.signal,
    })

    const partsPromise = (async () => {
      const out: LanguageModelV3StreamPart[] = []
      const reader = stream.getReader()
      while (true) {
        const { value, done } = await reader.read()
        if (done) break
        if (value) out.push(value)
      }
      return out
    })()

    await new Promise((r) => setTimeout(r, 15))
    expect(sendCalls).toHaveLength(1)
    expect(sendCalls[0].model).toBe("claude-sonnet-4-6")

    hub.push("cas-f1", {
      status: "CASCADE_RUN_STATUS_RUNNING",
      isWorking: true,
      totalSteps: 3,
      messages: [
        ...baselineSnap.messages,
        { id: "new-1", type: "user", role: "user", text: "Second turn" },
        { id: "new-2", type: "agent", role: "assistant", text: "Streaming new reply..." },
      ],
    })

    abortController.abort()
    const parts = await partsPromise

    const emittedText = parts
      .filter((p): p is Extract<LanguageModelV3StreamPart, { type: "text-delta" }> => p.type === "text-delta")
      .map((p) => p.delta)
      .join("")
    expect(emittedText).toBe("Streaming new reply...")
    expect(emittedText).not.toContain("Earlier reply")
    expect(stopCalls).toEqual(["cas-f1"])
  })

  test("remote approval clear aborts active local interaction modal", async () => {
    const map = new SessionMap({ filePath: tempMapPath("remote-clear") })
    const hub = makeFakeWatcherHub()
    let modalAborted = false

    const client = {
      createSession: async () => ({
        cascadeId: "cas-rc",
        workspaceUri: "file:///tmp/repo",
        model: null,
        isSlash: false,
        display: "Run test",
        clientMessageId: "rc1",
      }),
      stopCascade: async () => ({ stoppedConversationIds: [], state: null }),
    } as unknown as GatewayClient

    const sdk = createMgyProviderSdk({
      client,
      sessionMap: map,
      workspaceDir: "/tmp/repo",
      createWatcherFn: hub.createWatcherFn,
      settleMs: 15,
      emptySettleMs: 40,
      startTimeoutMs: 500,
      handleInteraction: async ({ signal }) =>
        new Promise((resolve) => {
          signal.addEventListener("abort", () => {
            modalAborted = true
            resolve({ handled: false, autoApproved: false, cancelled: true, summary: "cancelled" })
          })
        }),
    })

    const { stream } = await sdk.languageModel("default").doStream({
      prompt: [{ role: "user", content: [{ type: "text", text: "Run test" }] }],
      headers: { "x-mgy-session": "ses_rc", "x-mgy-kind": "primary" },
    })

    const partsPromise = (async () => {
      const out: LanguageModelV3StreamPart[] = []
      const reader = stream.getReader()
      while (true) {
        const { value, done } = await reader.read()
        if (done) break
        if (value) out.push(value)
      }
      return out
    })()

    await new Promise((r) => setTimeout(r, 15))

    // Interaction arrives
    hub.push("cas-rc", {
      status: "CASCADE_RUN_STATUS_WAITING_FOR_USER",
      totalSteps: 2,
      pendingInteraction: {
        type: "run_command",
        stepIndex: 2,
        trajectoryId: "traj-rc",
        title: "Run bun test",
      },
      messages: [{ id: "m1", type: "user", role: "user", text: "Run test" }],
    })

    await new Promise((r) => setTimeout(r, 15))
    expect(modalAborted).toBe(false)

    // iOS approves remotely -> pendingInteraction clears and reply arrives!
    hub.push("cas-rc", {
      status: "CASCADE_RUN_STATUS_IDLE",
      isWorking: false,
      totalSteps: 4,
      pendingInteraction: null,
      messages: [
        { id: "m1", type: "user", role: "user", text: "Run test" },
        { id: "m2", type: "agent", role: "assistant", text: "Tests passed!" },
      ],
    })

    const parts = await partsPromise
    expect(modalAborted).toBe(true)
    const text = parts
      .filter((p): p is Extract<LanguageModelV3StreamPart, { type: "text-delta" }> => p.type === "text-delta")
      .map((p) => p.delta)
      .join("")
    expect(text).toBe("Tests passed!")
  })
})
