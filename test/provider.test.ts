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
} from "../src/acp/index.js"
import {
  DANGEROUSLY_SKIP_PERMISSIONS_LABEL,
  PROCEED_PLAN_LABEL,
  RECONNECT_CONTINUE_LABEL,
  STOP_HERE_LABEL,
  WAIT_FEEDBACK_LABEL,
  buildPermissionQuestionBody,
  extractQuestionAnswers,
  handleAgyInteraction,
  handleAgyProceed,
  handleAgyTransportRecovery,
  type OpenCodeInteractionHost,
} from "../src/interactions.ts"
import { resolveModelContextLimit } from "../src/index.ts"
import {
  AGY_DEFAULT_MODEL_ID,
  buildAcpPromptBlocksFromFiles,
  buildReadOnlyCompactionResult,
  createAgyProviderSdk,
  extractUserPrompt,
  extractUserPromptPayload,
  formatAttachedSessionRecap,
  isPlaceholderSessionTitle,
  shouldApplyDiscoveredAcpTitle,
  mapAgyToolDetail,
  mapContextMeterToOpenCodeTokens,
  mapContextMeterUsage,
  mapOpenCodeAgentToAcpMode,
  resolveTurnMode,
} from "../src/provider.ts"
import { SessionMap } from "../src/session-map.ts"

function tempMapPath(name: string): string {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "agy-session-map-"))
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

  test("ignores legacy autoApprove fields on disk without losing bindings", () => {
    const filePath = tempMapPath("legacy")
    fs.writeFileSync(
      filePath,
      JSON.stringify({
        version: 1,
        globalAutoApprove: true,
        autoApproveBySession: { ses_1: true },
        sessions: {
          ses_1: {
            sessionID: "ses_1",
            cascadeId: "cas-legacy",
            trajectoryId: "traj-legacy",
            workspaceDir: "/tmp/repo",
            title: "Legacy Session",
            updatedAt: "2026-12-19T00:00:00.000Z",
          },
        },
      }),
      "utf8",
    )

    const map = new SessionMap({ filePath })
    expect(map.getBySession("ses_1")?.cascadeId).toBe("cas-legacy")
    expect(map.getBySession("ses_1")?.title).toBe("Legacy Session")
  })
})

describe("interactions", () => {
  test("buildPermissionQuestionBody bounds long multi-line and single-line commands so options stay visible", () => {
    const scriptLines = Array.from({ length: 60 }, (_, i) => `echo "line_${i + 1}"`)
    const bigScript = scriptLines.join("\n")
    const pi = normalizePendingInteraction({
      type: "run_command",
      stepIndex: 1,
      trajectoryId: "traj-big",
      title: "Allow running command?",
      target: bigScript,
      description: `echo "line_1" echo "line_2"`,
      options: [
        { id: "allow", text: "Allow", kind: "allow_once", isDeny: false, scope: 1 },
        { id: "deny", text: "Deny", kind: "reject_once", isDeny: true, scope: 0 },
      ],
    })!

    const body = buildPermissionQuestionBody(pi)
    const bodyLines = body.split("\n")
    expect(bodyLines[0]).toBe("Run this command?")
    expect(bodyLines.length).toBeLessThanOrEqual(11)
    expect(body).toContain('echo "line_1"')
    expect(body).toContain('echo "line_6"')
    expect(body).toContain("52 lines omitted — see /agy-traffic for full command")
    expect(body).toContain('echo "line_59"')
    expect(body).toContain('echo "line_60"')

    // Giant single-line command is also capped cleanly
    const hugeOneLiner = `bash -c '${"x".repeat(2000)}'`
    const piOne = normalizePendingInteraction({
      type: "run_command",
      stepIndex: 2,
      trajectoryId: "traj-one",
      title: "Allow running command?",
      target: hugeOneLiner,
      options: [
        { id: "allow", text: "Allow", kind: "allow_once", isDeny: false, scope: 1 },
        { id: "deny", text: "Deny", kind: "reject_once", isDeny: true, scope: 0 },
      ],
    })!
    const oneBody = buildPermissionQuestionBody(piOne)
    expect(oneBody.length).toBeLessThan(300)
    expect(oneBody).toContain("…")

    // Short normal command stays verbatim
    const shortPi = normalizePendingInteraction({
      type: "run_command",
      stepIndex: 3,
      trajectoryId: "traj-short",
      title: "Allow running command?",
      target: "git status -sb",
      options: [
        { id: "allow", text: "Allow", kind: "allow_once", isDeny: false, scope: 1 },
        { id: "deny", text: "Deny", kind: "reject_once", isDeny: true, scope: 0 },
      ],
    })!
    expect(buildPermissionQuestionBody(shortPi)).toBe("Run this command?\ngit status -sb")
  })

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

  test("permission interactions always prompt interactively via question tool and forward agy's own scopes", async () => {
    const submitted: any[] = []
    let questionCalls = 0
    let seenOptions: string[] = []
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
          execute: async (args: any) => {
            questionCalls += 1
            seenOptions = args.questions[0].options.map((o: any) => o.label)
            return { answers: [["Allow in this conversation"]] }
          },
        },
      ],
      getSession: async () => ({ agent: "build" }),
    }

    const pi = normalizePendingInteraction({
      type: "run_command",
      stepIndex: 5,
      trajectoryId: "traj-1",
      title: "Allow executing this command?",
      target: "git push origin main",
      options: [
        { id: "1", text: "Yes, allow this time", scope: 1 },
        { id: "2", text: "Allow in this conversation", scope: 2 },
        { id: "5", text: "Deny", isDeny: true, scope: 0 },
      ],
    })!

    const res = await handleAgyInteraction({
      host,
      client,
      sessionID: "ses_1",
      cascadeId: "cas-1",
      interaction: pi,
    })

    expect(res.handled).toBe(true)
    expect(questionCalls).toBe(1)
    expect(seenOptions).toEqual([
      "Yes, allow this time",
      "Allow in this conversation",
      DANGEROUSLY_SKIP_PERMISSIONS_LABEL,
      "Deny",
    ])
    expect(seenOptions.some((o) => /auto-approve/i.test(o))).toBe(false)
    expect(submitted).toHaveLength(1)
    expect(submitted[0]).toMatchObject({
      cascadeId: "cas-1",
      type: "run_command",
      optionId: "2",
      allow: true,
      scope: 2,
      source: "opencode-agy-plugin",
    })
  })

  test("standard 2-option ACP run_command offers agy CLI choices, persists to settings.json, and schedules idle reload", async () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), "agy-interaction-perm-"))
    const settingsPath = path.join(dir, "settings.json")
    try {
      const submitted: any[] = []
      let reloadScheduled = 0
      let seenOptions: string[] = []
      const client = {
        submitInteraction: async (p: any) => {
          submitted.push(p)
          return { ok: true }
        },
        scheduleSettingsReload: () => {
          reloadScheduled += 1
        },
      } as unknown as GatewayClient

      const host: OpenCodeInteractionHost = {
        listTools: async () => [
          {
            id: "question",
            name: "question",
            execute: async (args: any) => {
              seenOptions = args.questions[0].options.map((o: any) => o.label)
              return { answers: [[seenOptions[1]!]] }
            },
          },
        ],
        getSession: async () => ({ agent: "build" }),
      }

      const pi = normalizePendingInteraction({
        type: "run_command",
        stepIndex: 3,
        trajectoryId: "traj-acp",
        title: "Allow running command?",
        target: "echo HELLO_WORLD",
        options: [
          { id: "allow", text: "Allow", kind: "allow_once", isDeny: false, scope: 1 },
          { id: "deny", text: "Deny", kind: "reject_once", isDeny: true, scope: 0 },
        ],
      })!

      const res = await handleAgyInteraction({
        host,
        client,
        sessionID: "ses_acp",
        cascadeId: "cas-acp",
        interaction: pi,
        settingsPath,
      })

      expect(res.handled).toBe(true)
      expect(seenOptions).toEqual([
        "Yes, run command",
        "Yes, and always allow for commands that start with 'echo' (Persist to settings.json)",
        DANGEROUSLY_SKIP_PERMISSIONS_LABEL,
        "No, cancel",
      ])
      expect(submitted).toHaveLength(1)
      expect(submitted[0]).toMatchObject({
        cascadeId: "cas-acp",
        optionId: "allow",
        allow: true,
        scope: 1,
      })
      expect(reloadScheduled).toBe(1)
      expect(JSON.parse(fs.readFileSync(settingsPath, "utf8"))).toEqual({
        permissions: { allow: ["command(echo)"] },
      })
    } finally {
      fs.rmSync(dir, { recursive: true, force: true })
    }
  })

  test("selecting ⚠ Dangerously skip permissions approves once, schedules idle restart, and hides when already enabled/pending or on ask_question", async () => {
    const submitted: any[] = []
    const scheduledSkip: boolean[] = []
    const immediateCalls: any[] = []
    let activeSkip = false
    let pendingSkip: boolean | null = null
    let lastOptions: string[] = []

    const client = {
      getDangerouslySkipPermissions: () => activeSkip,
      getPendingDangerouslySkipPermissions: () => pendingSkip,
      scheduleDangerouslySkipPermissions: (enabled: boolean) => {
        scheduledSkip.push(enabled)
        pendingSkip = enabled
      },
      enableDangerouslySkipPermissionsNow: async (args: any) => {
        immediateCalls.push(args)
        activeSkip = true
        return { ok: true, immediate: true, scheduled: false, skipPermissions: true }
      },
      submitInteraction: async (p: any) => {
        submitted.push(p)
        return { ok: true }
      },
    } as unknown as GatewayClient

    const makeHost = (pickLabel: () => string): OpenCodeInteractionHost => ({
      listTools: async () => [
        {
          id: "question",
          name: "question",
          execute: async (args: any) => {
            lastOptions = args.questions[0].options.map((o: any) => o.label)
            return { answers: [[pickLabel()]] }
          },
        },
      ],
      getSession: async () => ({ agent: "build" }),
    })

    const pi = normalizePendingInteraction({
      type: "run_command",
      stepIndex: 4,
      trajectoryId: "traj-skip",
      title: "Allow running command?",
      target: "git push origin main",
      options: [
        { id: "allow", text: "Allow", kind: "allow_once", isDeny: false, scope: 1 },
        { id: "deny", text: "Deny", kind: "reject_once", isDeny: true, scope: 0 },
      ],
    })!

    // 1. Selecting ⚠ Dangerously skip permissions restarts immediately via enableDangerouslySkipPermissionsNow
    const res1 = await handleAgyInteraction({
      host: makeHost(() => DANGEROUSLY_SKIP_PERMISSIONS_LABEL),
      client,
      sessionID: "ses_skip",
      cascadeId: "cas-skip",
      interaction: pi,
    })
    expect(res1.handled).toBe(true)
    expect(lastOptions).toEqual([
      "Yes, run command",
      "Yes, and always allow for commands that start with 'git push' (Persist to settings.json)",
      DANGEROUSLY_SKIP_PERMISSIONS_LABEL,
      "No, cancel",
    ])
    expect(immediateCalls).toHaveLength(1)
    expect(immediateCalls[0]).toMatchObject({
      cascadeId: "cas-skip",
      optionId: "allow",
      scope: 1,
    })
    expect(submitted).toHaveLength(0)

    // 2. Hidden while restart is already pending (mid-turn follow-up prompt when another session was busy)
    activeSkip = false
    pendingSkip = true
    await handleAgyInteraction({
      host: makeHost(() => "Yes, run command"),
      client,
      sessionID: "ses_skip",
      cascadeId: "cas-skip",
      interaction: pi,
    })
    expect(lastOptions).not.toContain(DANGEROUSLY_SKIP_PERMISSIONS_LABEL)
    expect(scheduledSkip).toEqual([])

    // 3. Hidden when skip-permissions is already active
    pendingSkip = null
    activeSkip = true
    await handleAgyInteraction({
      host: makeHost(() => "Yes, run command"),
      client,
      sessionID: "ses_skip",
      cascadeId: "cas-skip",
      interaction: pi,
    })
    expect(lastOptions).not.toContain(DANGEROUSLY_SKIP_PERMISSIONS_LABEL)

    // 4. Never added to multi-question ask_question forms even when skip-permissions is off
    activeSkip = false
    pendingSkip = null
    const askPi = normalizePendingInteraction({
      type: "ask_question",
      stepIndex: 5,
      trajectoryId: "traj-ask",
      title: "Pick one",
      questions: [
        {
          question: "Choose a mode?",
          options: [
            { id: "a", text: "Alpha" },
            { id: "b", text: "Beta" },
          ],
        },
      ],
    })!
    await handleAgyInteraction({
      host: makeHost(() => "Alpha"),
      client,
      sessionID: "ses_skip",
      cascadeId: "cas-skip",
      interaction: askPi,
    })
    expect(lastOptions).toEqual(["Alpha", "Beta"])
  })

  test("ask_question maps multi-select and write-in responses accurately", async () => {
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

    const res = await handleAgyInteraction({
      host,
      client,
      sessionID: "ses_q",
      cascadeId: "cas-q",
      interaction: pi,
    })

    expect(res.handled).toBe(true)
    expect(submitted[0].questionResponses).toEqual([
      { selectedOptionIds: ["a", "c"], writeInResponse: "", skipped: false },
      { selectedOptionIds: [], writeInResponse: "Custom typed reply", skipped: false },
    ])
  })

  test("user dismissing Questions dock (Esc, signal not aborted) cancels permission in agy acp cleanly", async () => {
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
          execute: async () => {
            throw new Error("Form cancelled by user")
          },
        },
      ],
      getSession: async () => ({ agent: "build" }),
    }

    const pi = normalizePendingInteraction({
      type: "run_command",
      stepIndex: 4,
      trajectoryId: "traj-esc",
      title: "Allow running command?",
      target: "echo esc-test",
      options: [
        { id: "allow", text: "Allow", kind: "allow_once", isDeny: false, scope: 1 },
        { id: "deny", text: "Deny", kind: "reject_once", isDeny: true, scope: 0 },
      ],
    })!

    const res = await handleAgyInteraction({
      host,
      client,
      sessionID: "ses_esc",
      cascadeId: "cas-esc",
      interaction: pi,
    })

    expect(res).toMatchObject({ handled: true, cancelled: true })
    expect(submitted).toHaveLength(1)
    expect(submitted[0]).toMatchObject({
      cascadeId: "cas-esc",
      skipped: true,
    })
  })

  test("aborted interaction (resolved remotely on iOS) cancels without submitting deny", async () => {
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

    const pending = handleAgyInteraction({
      host,
      client,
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

  test("handleAgyProceed calls proceedPlan or pauses on Wait", async () => {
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

    const r1 = await handleAgyProceed({
      host: makeHost(PROCEED_PLAN_LABEL),
      client,
      sessionID: "ses_p",
      cascadeId: "cas-p",
      proceedArtifactUri: "file:///tmp/plan.md",
    })
    expect(r1.proceeded).toBe(true)
    expect(proceedCalls).toHaveLength(1)

    const r2 = await handleAgyProceed({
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

describe("AgyLanguageModel provider", () => {
  test("extractUserPrompt strips OpenCode system-reminder blocks and drops synthetic-only messages", () => {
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

    // A message containing ONLY <system-reminder> blocks must return "" (never forwarded to agy)
    const syntheticOnly = extractUserPrompt([
      {
        role: "user",
        content: [
          {
            type: "text",
            text: "<system-reminder>Synthetic harness reminder</system-reminder>",
          },
        ],
      },
    ])
    expect(syntheticOnly).toBe("")
  })

  test("mapAgyToolDetail maps agy toolDetails onto native OpenCode tool widgets", () => {
    const read = mapAgyToolDetail({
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

    const shell = mapAgyToolDetail({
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

    const sdk = createAgyProviderSdk({
      client,
      sessionMap: map,
      workspaceDir: "/tmp/repo",
    })

    const model = sdk.languageModel(AGY_DEFAULT_MODEL_ID)
    const result = await model.doGenerate({
      prompt: [{ role: "user", content: [{ type: "text", text: "Generate title" }] }],
      headers: { "x-agy-session": "ses_t", "x-agy-kind": "title" },
    })

    expect(createCalls).toBe(0)
    expect(sendCalls).toBe(0)
    expect(result.content).toEqual([{ type: "text", text: "Fix gateway reconnect" }])

    // Direct primary or unannotated doGenerate calls are strictly rejected (never proxied to agy)
    await expect(
      model.doGenerate({
        prompt: [{ role: "user", content: [{ type: "text", text: "Raw completion" }] }],
        headers: { "x-agy-session": "ses_t", "x-agy-kind": "primary" },
      }),
    ).rejects.toThrow(/interactive OpenCode/i)
    await expect(
      model.doGenerate({
        prompt: [{ role: "user", content: [{ type: "text", text: "Unannotated completion" }] }],
      }),
    ).rejects.toThrow(/interactive OpenCode/i)
    expect(createCalls).toBe(0)
    expect(sendCalls).toBe(0)
  })

  test("doStream rejects unannotated primary calls, OpenCode child subagents, and synthetic-only prompts", async () => {
    const map = new SessionMap({ filePath: tempMapPath("guard-stream") })
    let createCalls = 0
    let sendCalls = 0
    const client = {
      createSession: async () => {
        createCalls += 1
        return { cascadeId: "cas-never", workspaceUri: "file:///tmp/repo", model: null, isSlash: false, display: "", clientMessageId: "x" }
      },
      sendMessage: async () => {
        sendCalls += 1
        return { cascadeId: "cas-never", queued: false, deliveryStrategy: null, model: null, isSlash: false, display: "", items: [], clientMessageId: "x" }
      },
    } as unknown as GatewayClient

    const sdk = createAgyProviderSdk({
      client,
      sessionMap: map,
      workspaceDir: "/tmp/repo",
      isSubagentSession: async (sid) => sid === "ses_child",
    })
    const model = sdk.languageModel(AGY_DEFAULT_MODEL_ID)

    // 1. Primary call without x-agy-session is rejected
    await expect(
      model.doStream({
        prompt: [{ role: "user", content: [{ type: "text", text: "Bypass session" }] }],
        headers: { "x-agy-kind": "primary" },
      }),
    ).rejects.toThrow(/interactive OpenCode/i)

    // 2. OpenCode child/subagent session (parentID set) is rejected cleanly without contacting agy
    const { stream: childStream } = await model.doStream({
      prompt: [{ role: "user", content: [{ type: "text", text: "Subagent task" }] }],
      headers: { "x-agy-session": "ses_child", "x-agy-kind": "primary" },
    })
    const childParts: LanguageModelV3StreamPart[] = []
    const childReader = childStream.getReader()
    while (true) {
      const { value, done } = await childReader.read()
      if (done) break
      if (value) childParts.push(value)
    }
    const childFinish = childParts.find((p) => p.type === "finish")
    expect(childFinish && childFinish.type === "finish" ? childFinish.finishReason.raw : "").toBe(
      "subagent_rejected",
    )

    // 3. Synthetic <system-reminder>-only message does not forward anything to agy
    const { stream: remStream } = await model.doStream({
      prompt: [
        {
          role: "user",
          content: [{ type: "text", text: "<system-reminder>Synthetic prompt</system-reminder>" }],
        },
      ],
      headers: { "x-agy-session": "ses_parent", "x-agy-kind": "primary" },
    })
    const remReader = remStream.getReader()
    while (true) {
      const { done } = await remReader.read()
      if (done) break
    }

    expect(createCalls).toBe(0)
    expect(sendCalls).toBe(0)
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

    const sdk = createAgyProviderSdk({
      client,
      sessionMap: map,
      workspaceDir: "/tmp/repo",
      createWatcherFn: hub.createWatcherFn,
      settleMs: 15,
      emptySettleMs: 40,
      startTimeoutMs: 500,
      onTitleDiscovered: ({ title }) => discoveredTitles.push(title),
    })

    const model = sdk.languageModel(AGY_DEFAULT_MODEL_ID)
    const { stream } = await model.doStream({
      prompt: [{ role: "user", content: [{ type: "text", text: "Read package.json" }] }],
      headers: { "x-agy-session": "ses_stream", "x-agy-kind": "primary" },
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
        { id: "m5", type: "agent", role: "assistant", text: "The repo name is `opencode-agy-plugin`." },
      ],
    })

    const parts = await partsPromise

    // `agy/default` must omit `model` so iOS/desktop active model is not overridden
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
    expect(finalText).toBe("The repo name is `opencode-agy-plugin`.")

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

    const sdk = createAgyProviderSdk({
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
      headers: { "x-agy-session": "ses_f", "x-agy-kind": "primary" },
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

    const sdk = createAgyProviderSdk({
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
            resolve({ handled: false, cancelled: true, summary: "cancelled" })
          })
        }),
    })

    const { stream } = await sdk.languageModel("default").doStream({
      prompt: [{ role: "user", content: [{ type: "text", text: "Run test" }] }],
      headers: { "x-agy-session": "ses_rc", "x-agy-kind": "primary" },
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

  test("emits onInteractionPending/onInteractionCleared and closes superseded Preparing tool placeholders", async () => {
    const map = new SessionMap({ filePath: tempMapPath("pending-and-prep") })
    const hub = makeFakeWatcherHub()
    const pendingEvents: Array<{ sessionID: string; cascadeId: string; title?: string }> = []
    const clearedEvents: Array<{ sessionID: string; cascadeId: string; previousKey?: string }> = []

    const client = {
      createSession: async () => ({
        cascadeId: "cas-prep",
        workspaceUri: "file:///tmp/repo",
        model: null,
        isSlash: false,
        display: "Push changes",
        clientMessageId: "p1",
      }),
      stopCascade: async () => ({ stoppedConversationIds: [], state: null }),
    } as unknown as GatewayClient

    const sdk = createAgyProviderSdk({
      client,
      sessionMap: map,
      workspaceDir: "/tmp/repo",
      createWatcherFn: hub.createWatcherFn,
      settleMs: 15,
      emptySettleMs: 40,
      startTimeoutMs: 500,
      onInteractionPending: ({ sessionID, cascadeId, interaction }) => {
        pendingEvents.push({ sessionID, cascadeId, title: interaction?.title })
      },
      onInteractionCleared: ({ sessionID, cascadeId, previousKey }) => {
        clearedEvents.push({ sessionID, cascadeId, previousKey })
      },
      handleInteraction: async () => ({
        handled: true,
        summary: "Approved: git push",
      }),
    })

    const { stream } = await sdk.languageModel("default").doStream({
      prompt: [{ role: "user", content: [{ type: "text", text: "Push changes" }] }],
      headers: { "x-agy-session": "ses_prep", "x-agy-kind": "primary" },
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

    // Snapshot 1: temporary "Preparing ..." tool without stepIndex
    hub.push("cas-prep", {
      status: "CASCADE_RUN_STATUS_RUNNING",
      totalSteps: 1,
      messages: [
        {
          id: "tools-1",
          type: "tools",
          role: "assistant",
          toolDetails: [{ name: "run_command", summary: "Preparing git push", status: "running", kind: "terminal" }],
        },
      ],
    })

    // Snapshot 2: placeholder replaced by real stepIndex tool + pendingInteraction
    hub.push("cas-prep", {
      status: "CASCADE_RUN_STATUS_RUNNING",
      totalSteps: 2,
      pendingInteraction: {
        type: "permission",
        stepIndex: 47,
        trajectoryId: "traj-prep",
        title: "Allow executing this command?",
        target: "git push origin main",
        approvalPreview: { riskLevel: "medium", riskReasons: ["git_push"] },
      },
      messages: [
        {
          id: "tools-1",
          type: "tools",
          role: "assistant",
          toolDetails: [
            { name: "run_command", summary: "Push main branch", status: "waiting", stepIndex: 47, kind: "terminal" },
          ],
        },
      ],
    })

    await new Promise((r) => setTimeout(r, 20))

    // Snapshot 3: interaction resolved, tool completed, reply finished
    hub.push("cas-prep", {
      status: "CASCADE_RUN_STATUS_IDLE",
      isWorking: false,
      totalSteps: 3,
      pendingInteraction: null,
      messages: [
        {
          id: "tools-1",
          type: "tools",
          role: "assistant",
          toolDetails: [
            { name: "run_command", summary: "Push main branch", status: "done", stepIndex: 47, kind: "terminal" },
          ],
        },
        { id: "m2", type: "agent", role: "assistant", text: "Pushed!" },
      ],
    })

    const parts = await partsPromise
    expect(pendingEvents).toEqual([
      { sessionID: "ses_prep", cascadeId: "cas-prep", title: "Allow executing this command?" },
    ])
    expect(clearedEvents).toHaveLength(1)
    expect(clearedEvents[0]!.sessionID).toBe("ses_prep")

    // Both the superseded "Preparing git push" call and the real stepIndex 47 call got matching tool-results
    const toolCalls = parts.filter((p) => p.type === "tool-call")
    const toolResults = parts.filter((p) => p.type === "tool-result")
    expect(toolCalls).toHaveLength(2)
    expect(toolResults).toHaveLength(2)
    expect(new Set(toolResults.map((r) => r.toolCallId))).toEqual(new Set(toolCalls.map((c) => c.toolCallId)))
  })

  test("mapContextMeterUsage prefers usedTokens over uncached step inputTokens and handles cacheRead > inputTokens", () => {
    // Live contextMeter shape: usedTokens is live occupancy; inputTokens is uncached step input only
    const live = mapContextMeterUsage(
      {
        usedTokens: 120141,
        maxTokens: 512000,
        inputTokens: 2262,
        cacheReadTokens: 108513,
        outputTokens: 264,
        thinkingTokens: 19,
      },
      10,
      10,
      0,
    )
    expect(live.inputTokens.total).toBe(120141)
    expect(live.inputTokens.cacheRead).toBe(108513)
    expect(live.inputTokens.noCache).toBe(11628)
    expect(live.outputTokens.total).toBe(264)
    expect(live.outputTokens.reasoning).toBe(19)
    expect(live.outputTokens.text).toBe(245)

    // Without usedTokens, uncached inputTokens < cacheReadTokens combines both
    const noUsed = mapContextMeterUsage(
      {
        inputTokens: 2262,
        cacheReadTokens: 108513,
        outputTokens: 100,
      },
      0,
      0,
      0,
    )
    expect(noUsed.inputTokens.total).toBe(110775)
    expect(noUsed.inputTokens.cacheRead).toBe(108513)
    expect(noUsed.inputTokens.noCache).toBe(2262)

    // OpenCode TokenUsage mapping matches
    const oc = mapContextMeterToOpenCodeTokens({
      usedTokens: 64000,
      inputTokens: 1200,
      cacheReadTokens: 58000,
      outputTokens: 180,
      thinkingTokens: 20,
    })
    expect(oc).toEqual({
      input: 64000,
      output: 180,
      reasoning: 20,
      cache: { read: 58000, write: 0 },
    })
  })

  test("resolveModelContextLimit derives agy/default from desktopActiveModel and prefers observed contextMeter.maxTokens", () => {
    const gatewayModels = [
      {
        id: "gemini-4-hydrogen-medium",
        name: "Gemini Hydrogen (Medium)",
        provider: "google",
        enum: null,
        supportsImages: true,
        thinking: true,
        tag: null,
        maxTokens: 1_048_576,
      },
    ]

    // Fallback without gateway models is 512k (not 200k)
    expect(resolveModelContextLimit(AGY_DEFAULT_MODEL_ID, [])).toBe(512_000)

    // agy/default inherits desktopActiveModel's maxTokens before live observation
    expect(
      resolveModelContextLimit(AGY_DEFAULT_MODEL_ID, gatewayModels, {
        desktopActiveModel: "gemini-4-hydrogen-medium",
      }),
    ).toBe(1_048_576)

    // Observed live contextMeter.maxTokens overrides /gateway/models catalog value
    const observed = new Map<string, number>([["gemini-4-hydrogen-medium", 512_000]])
    expect(
      resolveModelContextLimit("gemini-4-hydrogen-medium", gatewayModels, {
        observedLimits: observed,
      }),
    ).toBe(512_000)
    expect(
      resolveModelContextLimit(AGY_DEFAULT_MODEL_ID, gatewayModels, {
        desktopActiveModel: "gemini-4-hydrogen-medium",
        observedLimits: observed,
      }),
    ).toBe(512_000)
  })

  test("buildReadOnlyCompactionResult syncs display tokens read-only without ever calling sendMessage", async () => {
    const map = new SessionMap({ filePath: tempMapPath("compact-readonly") })
    map.bind("ses_cmp", {
      cascadeId: "cas-cmp-1234",
      trajectoryId: "traj-cmp",
      workspaceDir: "/tmp/repo",
      lastStepCount: 40,
      lastMessageCount: 12,
    })

    const sent: any[] = []
    const observedLimits: Array<{ modelId: string; maxTokens: number }> = []

    const client = {
      getMessages: async () =>
        normalizeMessagesPayload({
          cascadeId: "cas-cmp-1234",
          trajectoryId: "traj-cmp",
          status: "CASCADE_RUN_STATUS_IDLE",
          historyEpoch: "e0",
          totalSteps: 40,
          totalMessages: 12,
          contextMeter: {
            usedTokens: 120_000,
            maxTokens: 512_000,
            inputTokens: 2_500,
            cacheReadTokens: 108_000,
            outputTokens: 320,
            thinkingTokens: 40,
          },
          messages: [],
        }),
      sendMessage: async (args: any) => {
        sent.push(args)
        return {
          cascadeId: args.cascadeId,
          queued: false,
          deliveryStrategy: null,
          model: null,
          isSlash: true,
          display: "/compact",
          items: [],
          clientMessageId: "cmp1",
        }
      },
    } as unknown as GatewayClient

    const res = await buildReadOnlyCompactionResult({
      client,
      sessionMap: map,
      sessionID: "ses_cmp",
      modelId: "gemini-4-hydrogen-medium",
      onContextMeterObserved: ({ modelId, maxTokens }) => {
        observedLimits.push({ modelId, maxTokens })
      },
    })

    // Strictly read-only: NEVER autonomously forwards /compact to agy
    expect(sent).toHaveLength(0)
    expect(res.summary).toContain("managed natively by agy")
    expect(res.summary).toContain("120k tokens")
    expect(res.summary).toContain("/agy:compact")
    expect(res.tokens).toEqual({
      input: 120_000,
      output: 320,
      reasoning: 40,
      cache: { read: 108_000, write: 0 },
    })
    expect(observedLimits).toEqual([{ modelId: "gemini-4-hydrogen-medium", maxTokens: 512_000 }])

    // Unbound session returns clean summary without calling gateway
    const unbound = await buildReadOnlyCompactionResult({
      client,
      sessionMap: map,
      sessionID: "ses_unbound",
    })
    expect(unbound.summary).toContain("no bound cascade")
    expect(unbound.tokens).toBeUndefined()
  })

  test("mapOpenCodeAgentToAcpMode recognizes built-in plan and optional custom primary agents", () => {
    expect(mapOpenCodeAgentToAcpMode("plan")).toBe("plan")
    expect(mapOpenCodeAgentToAcpMode("agy-plan")).toBe("plan")
    expect(mapOpenCodeAgentToAcpMode("accept-edits")).toBe("accept-edits")
    expect(mapOpenCodeAgentToAcpMode("agy-accept-edits")).toBe("accept-edits")
    expect(mapOpenCodeAgentToAcpMode("auto")).toBe("auto")
    expect(mapOpenCodeAgentToAcpMode("agy-auto")).toBe("auto")
    expect(mapOpenCodeAgentToAcpMode("default")).toBe("default")
    expect(mapOpenCodeAgentToAcpMode("agy-default")).toBe("default")
    expect(mapOpenCodeAgentToAcpMode("build")).toBeUndefined()
    expect(mapOpenCodeAgentToAcpMode("")).toBeUndefined()
  })

  test("resolveTurnMode coordinates /agy-mode, Ctrl+T variants, and Tab agent transitions", () => {
    // 1. Explicit /agy-mode pending wins
    expect(
      resolveTurnMode({
        opencodeAgent: "build",
        explicitPendingMode: "accept-edits",
        currentAcpMode: "default",
      }),
    ).toBe("accept-edits")

    // 2. Turn 1 in Plan agent -> plan
    expect(resolveTurnMode({ opencodeAgent: "plan" })).toBe("plan")

    // 3. Tab Build -> Plan -> plan
    expect(
      resolveTurnMode({
        opencodeAgent: "plan",
        lastSyncedAgent: "build",
        currentAcpMode: "default",
      }),
    ).toBe("plan")

    // 4. Tab Plan -> Build restores preferred non-plan mode
    expect(
      resolveTurnMode({
        opencodeAgent: "build",
        lastSyncedAgent: "plan",
        currentAcpMode: "plan",
        preferredNonPlanMode: "accept-edits",
      }),
    ).toBe("accept-edits")

    // 5. Staying in Build does not clobber explicit /agy-mode plan
    expect(
      resolveTurnMode({
        opencodeAgent: "build",
        lastSyncedAgent: "build",
        currentAcpMode: "plan",
      }),
    ).toBeUndefined()

    // 6. Staying in Plan does not re-force plan after /agy:proceed exited plan mode
    expect(
      resolveTurnMode({
        opencodeAgent: "plan",
        lastSyncedAgent: "plan",
        currentAcpMode: "default",
      }),
    ).toBeUndefined()

    // 7. Ctrl+T execution variant transitions (default -> accept-edits -> auto -> cleared default)
    expect(
      resolveTurnMode({
        opencodeAgent: "build",
        lastSyncedAgent: "build",
        opencodeVariant: "accept-edits",
        lastSyncedVariant: "",
        currentAcpMode: "default",
      }),
    ).toBe("accept-edits")
    expect(
      resolveTurnMode({
        opencodeAgent: "build",
        lastSyncedAgent: "build",
        opencodeVariant: "auto",
        lastSyncedVariant: "accept-edits",
        currentAcpMode: "accept-edits",
      }),
    ).toBe("auto")
    expect(
      resolveTurnMode({
        opencodeAgent: "build",
        lastSyncedAgent: "build",
        opencodeVariant: "",
        lastSyncedVariant: "auto",
        currentAcpMode: "auto",
      }),
    ).toBe("default")

    // 8. Entering Plan clears variant without reverting to default, and Plan always wins over stale variants
    expect(
      resolveTurnMode({
        opencodeAgent: "plan",
        lastSyncedAgent: "build",
        opencodeVariant: "",
        lastSyncedVariant: "accept-edits",
        currentAcpMode: "accept-edits",
        preferredNonPlanMode: "accept-edits",
      }),
    ).toBe("plan")
    expect(
      resolveTurnMode({
        opencodeAgent: "plan",
        lastSyncedAgent: "build",
        opencodeVariant: "auto",
        lastSyncedVariant: "accept-edits",
        currentAcpMode: "accept-edits",
      }),
    ).toBe("plan")
  })

  test("doStream propagates x-agy-agent and x-agy-mode-variant to createSession/sendMessage and persists mode", async () => {
    const map = new SessionMap({ filePath: tempMapPath("mode-sync") })
    const hub = makeFakeWatcherHub()
    const createCalls: any[] = []
    const sendCalls: any[] = []
    const modeEvents: Array<{ sessionID: string; mode: string }> = []
    let currentAcpMode = "default"

    const client = {
      createSession: async (args: any) => {
        createCalls.push(args)
        currentAcpMode = args.mode || "default"
        return {
          cascadeId: "cas-mode-1",
          trajectoryId: "cas-mode-1",
          workspaceUri: "file:///tmp/repo",
          model: null,
          mode: currentAcpMode,
          isSlash: false,
          display: args.prompt,
          clientMessageId: "c1",
        }
      },
      getMessages: async () =>
        normalizeMessagesPayload({
          cascadeId: "cas-mode-1",
          trajectoryId: "cas-mode-1",
          status: "IDLE",
          currentModeId: currentAcpMode,
          messages: [],
        }),
      sendMessage: async (args: any) => {
        sendCalls.push(args)
        if (args.mode) currentAcpMode = args.mode
        return {
          cascadeId: args.cascadeId,
          queued: false,
          deliveryStrategy: null,
          model: null,
          isSlash: false,
          display: args.text,
          items: [],
          clientMessageId: "m2",
        }
      },
      stopCascade: async () => ({ stoppedConversationIds: [], state: null }),
    } as unknown as GatewayClient

    const sdk = createAgyProviderSdk({
      client,
      sessionMap: map,
      workspaceDir: "/tmp/repo",
      createWatcherFn: hub.createWatcherFn,
      settleMs: 10,
      emptySettleMs: 15,
      onModeChanged: ({ sessionID, mode }) => modeEvents.push({ sessionID, mode }),
    })

    const model = sdk.languageModel(AGY_DEFAULT_MODEL_ID)

    const drainTurn = async (headers: Record<string, string>, prompt: string, reply: string) => {
      const { stream } = await model.doStream({
        prompt: [{ role: "user", content: [{ type: "text", text: prompt }] }],
        headers: { "x-agy-session": "ses_mode", "x-agy-kind": "primary", ...headers },
      })
      const done = (async () => {
        const reader = stream.getReader()
        while (!(await reader.read()).done) {}
      })()
      await new Promise((r) => setTimeout(r, 15))
      hub.push("cas-mode-1", {
        status: "IDLE",
        isWorking: false,
        currentModeId: currentAcpMode,
        messages: [{ id: `a-${prompt}`, type: "agent", text: reply }],
      })
      await done
    }

    // Turn 1: Ctrl+T variant set to accept-edits -> createSession receives mode="accept-edits"
    await drainTurn({ "x-agy-agent": "build", "x-agy-mode-variant": "accept-edits" }, "Turn 1", "OK1")
    expect(createCalls[0].mode).toBe("accept-edits")
    expect(map.getBySession("ses_mode")?.mode).toBe("accept-edits")
    expect(map.getBySession("ses_mode")?.nonPlanMode).toBe("accept-edits")

    // Turn 2: Shift+Tab -> Plan (clears variant) -> sendMessage receives mode="plan"
    await drainTurn({ "x-agy-agent": "plan" }, "Turn 2", "Plan ready")
    expect(sendCalls[0].mode).toBe("plan")
    expect(map.getBySession("ses_mode")?.mode).toBe("plan")
    expect(map.getBySession("ses_mode")?.nonPlanMode).toBe("accept-edits")

    // Turn 3: Shift+Tab -> Build (restores accept-edits variant) -> restores preferred non-plan mode
    await drainTurn({ "x-agy-agent": "build", "x-agy-mode-variant": "accept-edits" }, "Turn 3", "Executed")
    expect(sendCalls[1].mode).toBe("accept-edits")
    expect(modeEvents.map((e) => e.mode)).toEqual(["accept-edits", "plan", "accept-edits"])
  })

  test("abortSessionTurn immediately stops the active stream/watcher and calls stopCascade", async () => {
    const hub = makeFakeWatcherHub()
    const map = new SessionMap({ filePath: tempMapPath("abort-turn") })
    const stoppedCascades: string[] = []
    const client = {
      createSession: async () => ({
        cascadeId: "cas-abort-1",
        trajectoryId: "traj-abort-1",
        workspaceUri: "file:///tmp/repo",
        model: null,
        mode: "default",
        isSlash: false,
        display: "",
        clientMessageId: "c1",
      }),
      stopCascade: async (cid: string) => {
        stoppedCascades.push(cid)
        return { stoppedConversationIds: [cid], state: null }
      },
    } as unknown as GatewayClient

    const sdk = createAgyProviderSdk({
      client,
      sessionMap: map,
      workspaceDir: "/tmp/repo",
      createWatcherFn: hub.createWatcherFn,
      settleMs: 20,
      emptySettleMs: 20,
    })

    const model = sdk.languageModel(AGY_DEFAULT_MODEL_ID)
    const { stream } = await model.doStream({
      prompt: [{ role: "user", content: [{ type: "text", text: "Run long command" }] }],
      headers: { "x-agy-session": "ses_abort_1", "x-agy-kind": "primary" },
    })

    const parts: any[] = []
    const drain = (async () => {
      const reader = stream.getReader()
      while (true) {
        const { value, done } = await reader.read()
        if (done) break
        parts.push(value)
      }
    })()

    await new Promise((r) => setTimeout(r, 20))
    expect(sdk.abortSessionTurn("ses_abort_1")).toBe(true)
    // Subsequent call after finalized returns false (unregistered cleanly)
    expect(sdk.abortSessionTurn("ses_abort_1")).toBe(false)
    await drain

    expect(stoppedCascades).toEqual(["cas-abort-1"])
    expect(parts.some((p) => p.type === "finish" && p.finishReason?.raw === "aborted")).toBe(true)
  })

  test("extractUserPromptPayload converts images, audio, text resources, PDFs, file URLs, and enforces limits", async () => {
    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "agy-attach-test-"))
    const txtPath = path.join(tmpDir, "notes.md")
    fs.writeFileSync(txtPath, "# Notes\nHello!")
    try {
      const pngBytes = new Uint8Array([137, 80, 78, 71, 13, 10, 26, 10])
      const payload = await extractUserPromptPayload([
        {
          role: "user",
          content: [
            { type: "text", text: "<system-reminder>ignore</system-reminder>\nAnalyze these" },
            { type: "file", data: pngBytes, mediaType: "image/png", filename: "shot.png" },
            { type: "file", data: "data:audio/wav;base64,UklGRg==", mediaType: "audio/wav", filename: "clip.wav" },
            { type: "file", data: new URL(`file://${txtPath}`), mediaType: "text/markdown", filename: "notes.md" },
            { type: "file", data: "JVBERi0xLjQK", mediaType: "application/pdf", filename: "doc.pdf" },
            { type: "file", data: new URL("https://example.com/ref.pdf"), mediaType: "application/pdf", filename: "ref.pdf" },
          ],
        },
      ])

      expect(payload.text).toBe("Analyze these")
      expect(payload.blocks).toHaveLength(6)
      expect(payload.blocks[0]).toEqual({ type: "text", text: "Analyze these" })
      expect(payload.blocks[1]).toEqual({
        type: "image",
        mimeType: "image/png",
        data: Buffer.from(pngBytes).toString("base64"),
      })
      expect(payload.blocks[2]).toEqual({
        type: "audio",
        mimeType: "audio/wav",
        data: "UklGRg==",
      })
      expect(payload.blocks[3]).toEqual({
        type: "resource",
        resource: {
          uri: `file://${txtPath}`,
          mimeType: "text/markdown",
          text: "# Notes\nHello!",
        },
      })
      expect(payload.blocks[4]).toEqual({
        type: "resource",
        resource: {
          uri: "file:///doc.pdf",
          mimeType: "application/pdf",
          blob: "JVBERi0xLjQK",
        },
      })
      expect(payload.blocks[5]).toEqual({
        type: "resource_link",
        uri: "https://example.com/ref.pdf",
        name: "ref.pdf",
        mimeType: "application/pdf",
      })

      // Oversized attachment (>20 MiB) is gracefully omitted instead of overflowing stdio
      const oversized = new Uint8Array(21 * 1024 * 1024)
      const overPayload = await extractUserPromptPayload([
        {
          role: "user",
          content: [{ type: "file", data: oversized, mediaType: "image/png", filename: "huge.png" }],
        },
      ])
      expect(overPayload.blocks[0]).toEqual({
        type: "text",
        text: "[Attachment omitted: huge.png exceeds ACP inline media limit]",
      })

      // buildAcpPromptBlocksFromFiles helper for steering
      const steerBlocks = await buildAcpPromptBlocksFromFiles("look at this", [
        { data: "data:image/png;base64,AAAA", mime: "image/png", name: "a.png", source: { type: "inline" } },
      ])
      expect(steerBlocks.blocks).toEqual([
        { type: "text", text: "look at this" },
        { type: "image", mimeType: "image/png", data: "AAAA" },
      ])
    } finally {
      fs.rmSync(tmpDir, { recursive: true, force: true })
    }
  })

  test("mapAgyToolDetail includes unified diffs for edits and stdout output for shell commands", () => {
    const editMapped = mapAgyToolDetail({
      name: "edit_file",
      kind: "edit",
      status: "completed",
      summary: "Edit app.ts",
      duration: 45,
      diffs: [{ path: "/repo/app.ts", oldText: "const a = 1\n", newText: "const a = 2\n" }],
    })
    expect(editMapped.toolName).toBe("edit")
    expect(editMapped.input).toMatchObject({
      path: "/repo/app.ts",
      oldString: "const a = 1\n",
      newString: "const a = 2\n",
    })
    expect(editMapped.resultText).toContain("--- a/repo/app.ts")
    expect(editMapped.resultText).toContain("-const a = 1")
    expect(editMapped.resultText).toContain("+const a = 2")

    const shellMapped = mapAgyToolDetail({
      name: "run_command",
      kind: "execute",
      status: "completed",
      summary: "bun test",
      duration: 120,
      output: "76 pass\n0 fail",
    })
    expect(shellMapped.toolName).toBe("shell")
    expect(shellMapped.resultText).toContain("bun test (120ms)")
    expect(shellMapped.resultText).toContain("76 pass\n0 fail")
  })

  test("x-agy-replay streams zero-LLM read-only history recap and hydrates contextMeter without calling sendMessage", async () => {
    const map = new SessionMap({ filePath: tempMapPath("history-replay") })
    map.bind("ses_replay_1", {
      cascadeId: "cas-replay-1234",
      trajectoryId: "cas-replay-1234",
      workspaceDir: "/tmp/repo",
      title: "Prior work",
      mode: "accept-edits",
    })

    const sendCalls: any[] = []
    const observedLimits: Array<{ modelId: string; maxTokens: number }> = []
    const snap = normalizeMessagesPayload({
      cascadeId: "cas-replay-1234",
      trajectoryId: "cas-replay-1234",
      title: "Prior work",
      status: "IDLE",
      currentModeId: "accept-edits",
      totalSteps: 4,
      totalMessages: 3,
      contextMeter: { usedTokens: 64_000, maxTokens: 512_000, cacheReadTokens: 50_000, outputTokens: 800 },
      messages: [
        { id: "u1", type: "user", text: "Fix bug" },
        { id: "t1", type: "tools", toolCount: 1, toolNames: ["edit_file"], text: "edit_file: app.ts" },
        { id: "a1", type: "agent", text: "Fixed the bug in app.ts." },
      ],
    })

    const client = {
      getCachedSnapshot: () => snap,
      getMessages: async () => snap,
      sendMessage: async (args: any) => {
        sendCalls.push(args)
        throw new Error("must not be called on replay")
      },
    } as unknown as GatewayClient

    const sdk = createAgyProviderSdk({
      client,
      sessionMap: map,
      workspaceDir: "/tmp/repo",
      onContextMeterObserved: ({ modelId, maxTokens }) => observedLimits.push({ modelId, maxTokens }),
    })

    const { stream } = await sdk.languageModel(AGY_DEFAULT_MODEL_ID).doStream({
      prompt: [{ role: "user", content: [{ type: "text", text: "[Attached Antigravity session history]" }] }],
      headers: { "x-agy-session": "ses_replay_1", "x-agy-kind": "primary", "x-agy-replay": "1" },
    })

    const parts: LanguageModelV3StreamPart[] = []
    const reader = stream.getReader()
    while (true) {
      const { value, done } = await reader.read()
      if (done) break
      parts.push(value)
    }

    expect(sendCalls).toHaveLength(0)
    const text = parts
      .filter((p): p is Extract<LanguageModelV3StreamPart, { type: "text-delta" }> => p.type === "text-delta")
      .map((p) => p.delta)
      .join("")
    expect(text).toContain("Attached Antigravity session `cas-repl`")
    expect(text).toContain("**You:** Fix bug")
    expect(text).toContain("**Antigravity:** Fixed the bug in app.ts.")
    expect(observedLimits).toEqual([{ modelId: "default", maxTokens: 512_000 }])
    const finish = parts.find((p): p is Extract<LanguageModelV3StreamPart, { type: "finish" }> => p.type === "finish")
    expect(finish?.finishReason.raw).toBe("history_replay")
    expect(finish?.usage.inputTokens.total).toBe(64_000)

    const recap = formatAttachedSessionRecap(snap)
    expect(recap).toContain("_Tools (1): edit_file_")
  })

  test("x-agy-steered settles cleanly without re-sending prompt and awaitPendingFork resolves before turn lookup", async () => {
    const map = new SessionMap({ filePath: tempMapPath("steer-fork") })
    const sendCalls: any[] = []
    let forkResolved = false
    const snap = normalizeMessagesPayload({
      cascadeId: "cas-forked-9999",
      trajectoryId: "cas-forked-9999",
      status: "IDLE",
      messages: [],
    })

    const client = {
      getCachedSnapshot: () => snap,
      getMessages: async () => snap,
      sendMessage: async (args: any) => {
        sendCalls.push(args)
        return {
          cascadeId: args.cascadeId,
          queued: false,
          deliveryStrategy: null,
          model: null,
          isSlash: false,
          display: args.text,
          items: [],
          clientMessageId: "c1",
        }
      },
    } as unknown as GatewayClient

    const sdk = createAgyProviderSdk({
      client,
      sessionMap: map,
      workspaceDir: "/tmp/repo",
      awaitPendingFork: async (sid) => {
        await new Promise((r) => setTimeout(r, 15))
        map.bind(sid, {
          cascadeId: "cas-forked-9999",
          trajectoryId: "cas-forked-9999",
          workspaceDir: "/tmp/repo",
        })
        forkResolved = true
      },
    })

    expect(sdk.isTurnActive("ses_steered")).toBe(false)
    const { stream } = await sdk.languageModel(AGY_DEFAULT_MODEL_ID).doStream({
      prompt: [{ role: "user", content: [{ type: "text", text: "already steered mid-turn" }] }],
      headers: { "x-agy-session": "ses_steered", "x-agy-kind": "primary", "x-agy-steered": "1" },
    })
    const parts: LanguageModelV3StreamPart[] = []
    const reader = stream.getReader()
    while (true) {
      const { value, done } = await reader.read()
      if (done) break
      parts.push(value)
    }

    expect(forkResolved).toBe(true)
    expect(sendCalls).toHaveLength(0)
    const steeredAck = parts
      .filter((p): p is Extract<LanguageModelV3StreamPart, { type: "text-delta" }> => p.type === "text-delta")
      .map((p) => p.delta)
      .join("")
    expect(steeredAck).toContain("Steered into the active Antigravity turn")
    const finish = parts.find((p): p is Extract<LanguageModelV3StreamPart, { type: "finish" }> => p.type === "finish")
    expect(finish?.finishReason.raw).toBe("steered_complete")
    expect(sdk.isTurnActive("ses_steered")).toBe(false)
  })

  test("handleAgyTransportRecovery handles Reconnect & continue, Stop here, custom write-in, and dismiss", async () => {
    const sent: Array<{ cascadeId: string; text: string }> = []
    const client = {
      sendMessage: async (args: { cascadeId: string; text: string }) => {
        sent.push({ cascadeId: args.cascadeId, text: args.text })
        return {
          cascadeId: args.cascadeId,
          queued: false,
          deliveryStrategy: null,
          model: null,
          isSlash: false,
          display: args.text,
          items: [],
          clientMessageId: "c1",
        }
      },
    } as unknown as GatewayClient

    const makeHost = (answer: string[] | null): OpenCodeInteractionHost => ({
      listTools: async () => [
        {
          id: "question",
          execute: async () => (answer ? { answers: [answer] } : {}),
        },
      ],
      getSession: async () => ({ agent: "build" }),
    })

    const rContinue = await handleAgyTransportRecovery({
      host: makeHost([RECONNECT_CONTINUE_LABEL]),
      client,
      sessionID: "ses_rec",
      cascadeId: "cas_rec",
      errorMessage: "ACP transport closed",
    })
    expect(rContinue).toEqual({ continued: true })

    const rStop = await handleAgyTransportRecovery({
      host: makeHost([STOP_HERE_LABEL]),
      client,
      sessionID: "ses_rec",
      cascadeId: "cas_rec",
      errorMessage: "ACP transport closed",
    })
    expect(rStop).toEqual({ continued: false })

    const rCustom = await handleAgyTransportRecovery({
      host: makeHost(["Check if hermes update finished first"]),
      client,
      sessionID: "ses_rec",
      cascadeId: "cas_rec",
      errorMessage: "ACP transport closed",
    })
    expect(rCustom).toEqual({ continued: true, customPrompt: "Check if hermes update finished first" })

    const rDismiss = await handleAgyTransportRecovery({
      host: makeHost(null),
      client,
      sessionID: "ses_rec",
      cascadeId: "cas_rec",
      errorMessage: "ACP transport closed",
    })
    expect(rDismiss).toEqual({ continued: false, cancelled: true })

    expect(sent).toEqual([
      { cascadeId: "cas_rec", text: "Continue." },
      { cascadeId: "cas_rec", text: "Check if hermes update finished first" },
    ])
  })

  test("Layer 1 & 2a: auto-reopens closed client and retries once on pre-turn transport error", async () => {
    const hub = makeFakeWatcherHub()
    const map = new SessionMap({ filePath: tempMapPath("layer1-2a") })
    map.bind("ses_rec_1", {
      cascadeId: "cas-rec-1",
      trajectoryId: "cas-rec-1",
      workspaceDir: "/tmp/repo",
      mode: "default",
    })

    let closed = true
    let sendAttempts = 0
    const reconnectCalls: any[] = []
    const idleSnap = normalizeMessagesPayload({
      cascadeId: "cas-rec-1",
      trajectoryId: "cas-rec-1",
      status: "IDLE",
      messages: [],
    })

    const client = {
      isClosed: () => closed,
      reconnect: async (args?: any) => {
        reconnectCalls.push(args || {})
        closed = false
        return { ok: true, connected: true, skipPermissions: false, cascadeId: args?.cascadeId ?? null }
      },
      getCachedSnapshot: () => idleSnap,
      getMessages: async () => idleSnap,
      sendMessage: async (args: any) => {
        sendAttempts += 1
        if (sendAttempts === 1) {
          throw new Error("agy acp stdin is not writable")
        }
        return {
          cascadeId: args.cascadeId,
          queued: false,
          deliveryStrategy: null,
          model: null,
          isSlash: false,
          display: args.text,
          items: [],
          clientMessageId: "c1",
        }
      },
    } as unknown as GatewayClient

    const sdk = createAgyProviderSdk({
      client,
      sessionMap: map,
      workspaceDir: "/tmp/repo",
      createWatcherFn: hub.createWatcherFn,
      settleMs: 15,
      emptySettleMs: 15,
    })

    // First turn: closed client triggers Layer 1 reconnect (reopens closed transport before start)
    // Next turn: closed=false, sendMessage fails once with stdin error -> Layer 2a reconnects + retries!
    closed = false
    const { stream } = await sdk.languageModel(AGY_DEFAULT_MODEL_ID).doStream({
      prompt: [{ role: "user", content: [{ type: "text", text: "Hello after crash" }] }],
      headers: { "x-agy-session": "ses_rec_1", "x-agy-kind": "primary" },
    })

    const parts: LanguageModelV3StreamPart[] = []
    const drain = (async () => {
      const reader = stream.getReader()
      while (true) {
        const { value, done } = await reader.read()
        if (done) break
        parts.push(value)
      }
    })()

    await new Promise((r) => setTimeout(r, 20))
    hub.push("cas-rec-1", {
      status: "IDLE",
      isWorking: false,
      messages: [{ id: "a-ok", type: "agent", text: "Recovered pre-turn!" }],
    })
    await drain

    expect(reconnectCalls).toHaveLength(1)
    expect(sendAttempts).toBe(2)
    const text = parts
      .filter((p): p is Extract<LanguageModelV3StreamPart, { type: "text-delta" }> => p.type === "text-delta")
      .map((p) => p.delta)
      .join("")
    expect(text).toBe("Recovered pre-turn!")

    // Layer 1 check: closed=true triggers proactive reconnect before getMessages
    closed = true
    const { stream: stream2 } = await sdk.languageModel(AGY_DEFAULT_MODEL_ID).doStream({
      prompt: [{ role: "user", content: [{ type: "text", text: "After explicit close" }] }],
      headers: { "x-agy-session": "ses_rec_1", "x-agy-kind": "primary" },
    })
    const drain2 = (async () => {
      const reader = stream2.getReader()
      while (!(await reader.read()).done) {}
    })()
    await new Promise((r) => setTimeout(r, 20))
    hub.push("cas-rec-1", {
      status: "IDLE",
      isWorking: false,
      messages: [{ id: "a-ok-2", type: "agent", text: "Reopened!" }],
    })
    await drain2
    expect(reconnectCalls).toHaveLength(2)
    expect(closed).toBe(false)
  })

  test("Layer 2b: mid-turn ACP transport closed before any tool/output auto-reconnects and retries original prompt silently", async () => {
    const hub = makeFakeWatcherHub()
    const map = new SessionMap({ filePath: tempMapPath("layer2b") })
    map.bind("ses_rec_2b", {
      cascadeId: "cas-rec-2b",
      trajectoryId: "cas-rec-2b",
      workspaceDir: "/tmp/repo",
      mode: "default",
    })

    const sendTexts: string[] = []
    const reconnectCalls: any[] = []
    let latestSnap = normalizeMessagesPayload({
      cascadeId: "cas-rec-2b",
      trajectoryId: "cas-rec-2b",
      status: "IDLE",
      messages: [],
    })

    const client = {
      isClosed: () => false,
      reconnect: async (args?: any) => {
        reconnectCalls.push(args || {})
        latestSnap = normalizeMessagesPayload({
          cascadeId: "cas-rec-2b",
          trajectoryId: "cas-rec-2b",
          status: "IDLE",
          messages: [{ id: "err-1", type: "error", text: "ACP transport closed" }],
        })
        return { ok: true, connected: true, skipPermissions: false, cascadeId: "cas-rec-2b" }
      },
      getCachedSnapshot: () => latestSnap,
      getMessages: async () => latestSnap,
      sendMessage: async (args: any) => {
        sendTexts.push(args.text)
        return {
          cascadeId: args.cascadeId,
          queued: false,
          deliveryStrategy: null,
          model: null,
          isSlash: false,
          display: args.text,
          items: [],
          clientMessageId: `c-${sendTexts.length}`,
        }
      },
    } as unknown as GatewayClient

    let recoveryPromptCalled = false
    const sdk = createAgyProviderSdk({
      client,
      sessionMap: map,
      workspaceDir: "/tmp/repo",
      createWatcherFn: hub.createWatcherFn,
      handleTransportRecovery: async () => {
        recoveryPromptCalled = true
        return { continued: false }
      },
      settleMs: 15,
      emptySettleMs: 15,
    })

    const { stream } = await sdk.languageModel(AGY_DEFAULT_MODEL_ID).doStream({
      prompt: [{ role: "user", content: [{ type: "text", text: "Check git status" }] }],
      headers: { "x-agy-session": "ses_rec_2b", "x-agy-kind": "primary" },
    })

    const parts: LanguageModelV3StreamPart[] = []
    const drain = (async () => {
      const reader = stream.getReader()
      while (true) {
        const { value, done } = await reader.read()
        if (done) break
        parts.push(value)
      }
    })()

    await new Promise((r) => setTimeout(r, 20))
    // Disconnect BEFORE any assistant output or tool calls
    hub.push("cas-rec-2b", {
      status: "ERROR",
      resolvedStatus: "ERROR",
      isWorking: false,
      hasError: true,
      errorMessage: "ACP transport closed",
      messages: [
        { id: "u-1", type: "user", text: "Check git status" },
        { id: "err-1", type: "error", text: "ACP transport closed" },
      ],
    })

    await new Promise((r) => setTimeout(r, 30))
    // Reconnected and retried -> push clean reply
    hub.push("cas-rec-2b", {
      status: "IDLE",
      isWorking: false,
      messages: [
        { id: "err-1", type: "error", text: "ACP transport closed" },
        { id: "a-after", type: "agent", text: "Working tree clean." },
      ],
    })
    await drain

    expect(recoveryPromptCalled).toBe(false)
    expect(reconnectCalls).toEqual([{ cascadeId: "cas-rec-2b", cwd: "/tmp/repo" }])
    expect(sendTexts).toEqual(["Check git status", "Check git status"])
    const text = parts
      .filter((p): p is Extract<LanguageModelV3StreamPart, { type: "text-delta" }> => p.type === "text-delta")
      .map((p) => p.delta)
      .join("")
    expect(text).toBe("Working tree clean.")
    expect(text).not.toContain("ACP transport closed")
  })

  test("Layer 3: mid-turn disconnect after tools/output reconnects and prompts interactively (continue vs stop)", async () => {
    const runScenario = async (choice: "continue" | "stop") => {
      const hub = makeFakeWatcherHub()
      const map = new SessionMap({ filePath: tempMapPath(`layer3-${choice}`) })
      map.bind(`ses_l3_${choice}`, {
        cascadeId: `cas-l3-${choice}`,
        trajectoryId: `cas-l3-${choice}`,
        workspaceDir: "/tmp/repo",
        mode: "default",
      })

      const sendTexts: string[] = []
      const reconnectCalls: any[] = []
      const cid = `cas-l3-${choice}`
      let latestSnap = normalizeMessagesPayload({
        cascadeId: cid,
        trajectoryId: cid,
        status: "IDLE",
        messages: [],
      })

      const client = {
        isClosed: () => false,
        reconnect: async (args?: any) => {
          reconnectCalls.push(args || {})
          latestSnap = normalizeMessagesPayload({
            cascadeId: cid,
            trajectoryId: cid,
            status: "IDLE",
            messages: [
              { id: "a-before", type: "agent", text: "Running hermes update..." },
              { id: "err-mid", type: "error", text: "ACP transport closed" },
            ],
          })
          return { ok: true, connected: true, skipPermissions: true, cascadeId: cid }
        },
        getCachedSnapshot: () => latestSnap,
        getMessages: async () => latestSnap,
        sendMessage: async (args: any) => {
          sendTexts.push(args.text)
          return {
            cascadeId: args.cascadeId,
            queued: false,
            deliveryStrategy: null,
            model: null,
            isSlash: false,
            display: args.text,
            items: [],
            clientMessageId: `c-${sendTexts.length}`,
          }
        },
      } as unknown as GatewayClient

      const recoveryPrompts: string[] = []
      const sdk = createAgyProviderSdk({
        client,
        sessionMap: map,
        workspaceDir: "/tmp/repo",
        createWatcherFn: hub.createWatcherFn,
        handleTransportRecovery: async ({ errorMessage, cascadeId }) => {
          recoveryPrompts.push(errorMessage)
          if (choice === "continue") {
            await client.sendMessage({ cascadeId, text: "Continue.", queueIfBusy: "auto" })
            return { continued: true }
          }
          return { continued: false }
        },
        settleMs: 15,
        emptySettleMs: 15,
      })

      const { stream } = await sdk.languageModel(AGY_DEFAULT_MODEL_ID).doStream({
        prompt: [{ role: "user", content: [{ type: "text", text: "Update hermes" }] }],
        headers: { "x-agy-session": `ses_l3_${choice}`, "x-agy-kind": "primary" },
      })

      const parts: LanguageModelV3StreamPart[] = []
      const drain = (async () => {
        const reader = stream.getReader()
        while (true) {
          const { value, done } = await reader.read()
          if (done) break
          parts.push(value)
        }
      })()

      await new Promise((r) => setTimeout(r, 20))
      // Real progress emitted (in-flight shell tool + assistant text)
      hub.push(cid, {
        status: "RUNNING",
        isWorking: true,
        messages: [
          {
            id: "t-1",
            type: "tools",
            toolDetails: [
              { stepIndex: 1, name: "run_command", kind: "execute", status: "in_progress", summary: "hermes update --yes" },
            ],
          },
          { id: "a-before", type: "agent", text: "Running hermes update..." },
        ],
      })

      await new Promise((r) => setTimeout(r, 15))
      // Mid-turn transport disconnect!
      hub.push(cid, {
        status: "ERROR",
        resolvedStatus: "ERROR",
        isWorking: false,
        hasError: true,
        errorMessage: "ACP transport closed",
        messages: [
          {
            id: "t-1",
            type: "tools",
            toolDetails: [
              { stepIndex: 1, name: "run_command", kind: "execute", status: "in_progress", summary: "hermes update --yes" },
            ],
          },
          { id: "a-before", type: "agent", text: "Running hermes update..." },
          { id: "err-mid", type: "error", text: "ACP transport closed" },
        ],
      })

      if (choice === "continue") {
        await new Promise((r) => setTimeout(r, 30))
        hub.push(cid, {
          status: "IDLE",
          isWorking: false,
          messages: [
            { id: "a-before", type: "agent", text: "Running hermes update..." },
            { id: "err-mid", type: "error", text: "ACP transport closed" },
            { id: "a-continued", type: "agent", text: "Verified v1.1.0 is running!" },
          ],
        })
      }

      await drain
      const text = parts
        .filter((p): p is Extract<LanguageModelV3StreamPart, { type: "text-delta" }> => p.type === "text-delta")
        .map((p) => p.delta)
        .join("")
      const toolResults = parts.filter(
        (p): p is Extract<LanguageModelV3StreamPart, { type: "tool-result" }> => p.type === "tool-result",
      )
      const finish = parts.find((p): p is Extract<LanguageModelV3StreamPart, { type: "finish" }> => p.type === "finish")
      return { text, toolResults, finish, sendTexts, reconnectCalls, recoveryPrompts }
    }

    const cont = await runScenario("continue")
    expect(cont.reconnectCalls).toEqual([{ cascadeId: "cas-l3-continue", cwd: "/tmp/repo" }])
    expect(cont.recoveryPrompts).toEqual(["ACP transport closed"])
    expect(cont.sendTexts).toEqual(["Update hermes", "Continue."])
    expect(cont.toolResults.some((t) => t.isError && String(t.result).includes("interrupted: ACP transport closed"))).toBe(true)
    expect(cont.text).toContain("Running hermes update...")
    expect(cont.text).toContain("Verified v1.1.0 is running!")
    // Original text must NOT be duplicated after reconnect
    expect(cont.text.split("Running hermes update...").length - 1).toBe(1)

    const stopped = await runScenario("stop")
    expect(stopped.reconnectCalls).toEqual([{ cascadeId: "cas-l3-stop", cwd: "/tmp/repo" }])
    expect(stopped.recoveryPrompts).toEqual(["ACP transport closed"])
    expect(stopped.sendTexts).toEqual(["Update hermes"])
    expect(stopped.text).toContain("Reconnected and resumed session")
    expect(stopped.finish?.finishReason.raw).toBe("transport_reconnected")
  })

  test("preserves user-renamed session titles across turns and only upgrades placeholder/fallback titles", async () => {
    // 1. Unit checks for title classification & sync policy
    expect(isPlaceholderSessionTitle(undefined)).toBe(true)
    expect(isPlaceholderSessionTitle("")).toBe(true)
    expect(isPlaceholderSessionTitle("Untitled")).toBe(true)
    expect(isPlaceholderSessionTitle("(untitled)")).toBe(true)
    expect(isPlaceholderSessionTitle("New session - 2026-12-24T17:12:14.000Z")).toBe(true)
    expect(isPlaceholderSessionTitle("Child session - 2026-12-24T17:12:14.000Z")).toBe(true)
    expect(isPlaceholderSessionTitle("agy deadbeef")).toBe(true)
    expect(isPlaceholderSessionTitle("herdr-mobile")).toBe(false)
    expect(isPlaceholderSessionTitle("cdb")).toBe(false)

    // Brand-new or OpenCode default title -> safe to upgrade to ACP title
    expect(
      shouldApplyDiscoveredAcpTitle({
        discoveredTitle: "Plan Herdr spaces mobile",
        currentOpenCodeTitle: undefined,
      }),
    ).toBe(true)
    expect(
      shouldApplyDiscoveredAcpTitle({
        discoveredTitle: "Plan Herdr spaces mobile",
        currentOpenCodeTitle: "New session - 2026-12-24T17:12:14.000Z",
      }),
    ).toBe(true)
    // Turn-1 fallback title generated by our auxiliary handler -> safe to upgrade
    expect(
      shouldApplyDiscoveredAcpTitle({
        discoveredTitle: "Plan Herdr spaces mobile",
        currentOpenCodeTitle: "Help me plan Herdr spaces mobile app",
        autoFallbackTitle: "Help me plan Herdr spaces mobile app",
      }),
    ).toBe(true)
    // User renamed session (even without titleLocked flag, e.g. pre-upgrade or missed event) -> MUST NOT revert
    expect(
      shouldApplyDiscoveredAcpTitle({
        discoveredTitle: "Plan Herdr spaces mobile",
        currentOpenCodeTitle: "herdr-mobile",
        previousAcpTitle: "Plan Herdr spaces mobile",
      }),
    ).toBe(false)
    expect(
      shouldApplyDiscoveredAcpTitle({
        discoveredTitle: "Plan Herdr spaces v2",
        currentOpenCodeTitle: "herdr-mobile",
        previousAcpTitle: "Plan Herdr spaces mobile",
      }),
    ).toBe(false)
    // Forked session title -> MUST NOT revert to parent ACP title
    expect(
      shouldApplyDiscoveredAcpTitle({
        discoveredTitle: "Plan Herdr spaces mobile",
        currentOpenCodeTitle: "Plan Herdr spaces mobile (fork #1)",
        previousAcpTitle: "Plan Herdr spaces mobile",
      }),
    ).toBe(false)
    // Locked title -> NEVER overwrite even if current title matches previousAcpTitle
    expect(
      shouldApplyDiscoveredAcpTitle({
        discoveredTitle: "Plan Herdr spaces v2",
        currentOpenCodeTitle: "Plan Herdr spaces mobile",
        previousAcpTitle: "Plan Herdr spaces mobile",
        titleLocked: true,
      }),
    ).toBe(false)
    // Untouched ACP title refined by agy -> safe to update
    expect(
      shouldApplyDiscoveredAcpTitle({
        discoveredTitle: "Plan Herdr spaces v2",
        currentOpenCodeTitle: "Plan Herdr spaces mobile",
        previousAcpTitle: "Plan Herdr spaces mobile",
      }),
    ).toBe(true)

    // 2. End-to-end provider stream: Turn 2+ must NOT re-emit stale ACP title or clobber renamed binding
    const mapPath = tempMapPath("rename-preserve")
    const map = new SessionMap({ filePath: mapPath })
    const hub = makeFakeWatcherHub()
    const discovered: Array<{ title: string; previousAcpTitle?: string }> = []
    const fallbacks: Array<{ sessionID: string; title: string }> = []

    const client = {
      createSession: async () => ({
        cascadeId: "cas-ren-1",
        workspaceUri: "file:///tmp/repo",
        model: null,
        isSlash: false,
        display: "hi",
        clientMessageId: "c1",
      }),
      getMessages: async () =>
        normalizeMessagesPayload({
          cascadeId: "cas-ren-1",
          trajectoryId: "traj-ren-1",
          title: "Plan Herdr spaces mobile",
          status: "IDLE",
          isWorking: false,
          totalSteps: 2,
          messages: [
            { id: "m1", type: "user", text: "Help me plan Herdr spaces mobile" },
            { id: "m2", type: "agent", text: "Sure!" },
          ],
        }),
      sendMessage: async () => ({
        cascadeId: "cas-ren-1",
        queued: false,
        deliveryStrategy: null,
        model: null,
        isSlash: false,
        display: "next",
        items: [],
        clientMessageId: "c2",
      }),
      stopCascade: async () => ({ stoppedConversationIds: [], state: null }),
    } as unknown as GatewayClient

    const sdk = createAgyProviderSdk({
      client,
      sessionMap: map,
      workspaceDir: "/tmp/repo",
      createWatcherFn: hub.createWatcherFn,
      settleMs: 10,
      emptySettleMs: 25,
      startTimeoutMs: 500,
      onAutoFallbackTitle: (info) => fallbacks.push(info),
      onTitleDiscovered: ({ sessionID, title, previousAcpTitle }) => {
        discovered.push({ title, previousAcpTitle })
        // Simulate server plugin updating binding title when unlocked
        const cur = map.getBySession(sessionID)
        if (!cur?.titleLocked) {
          map.update(sessionID, { title, acpTitle: title })
        }
      },
    })
    const model = sdk.languageModel(AGY_DEFAULT_MODEL_ID)

    // Auxiliary title request on brand-new session records fallback
    const auxRes = await model.doGenerate({
      prompt: [{ role: "user", content: [{ type: "text", text: "Help me plan Herdr spaces mobile" }] }],
      headers: { "x-agy-session": "ses_ren", "x-agy-kind": "title" },
    })
    expect(auxRes.content).toEqual([{ type: "text", text: "Help me plan Herdr spaces mobile" }])
    expect(fallbacks).toEqual([{ sessionID: "ses_ren", title: "Help me plan Herdr spaces mobile" }])

    // Turn 1: discovers initial ACP title once
    const runTurn = async (prompt: string, snapTitle: string, msgId: string, reply: string) => {
      const { stream } = await model.doStream({
        prompt: [{ role: "user", content: [{ type: "text", text: prompt }] }],
        headers: { "x-agy-session": "ses_ren", "x-agy-kind": "primary" },
      })
      const reader = stream.getReader()
      const drain = (async () => {
        while (!(await reader.read()).done) {}
      })()
      await new Promise((r) => setTimeout(r, 15))
      hub.push("cas-ren-1", {
        title: snapTitle,
        trajectoryId: "traj-ren-1",
        status: "IDLE",
        isWorking: false,
        totalSteps: 4,
        messages: [
          { id: "m1", type: "user", text: "Help me plan Herdr spaces mobile" },
          { id: "m2", type: "agent", text: "Sure!" },
          { id: msgId, type: "agent", text: reply },
        ],
      })
      await drain
    }

    await runTurn("Help me plan Herdr spaces mobile", "Plan Herdr spaces mobile", "m2", "Sure!")
    expect(discovered).toEqual([{ title: "Plan Herdr spaces mobile", previousAcpTitle: undefined }])
    expect(map.getBySession("ses_ren")?.title).toBe("Plan Herdr spaces mobile")
    expect(map.getBySession("ses_ren")?.acpTitle).toBe("Plan Herdr spaces mobile")

    // Turn 2 (WITHOUT user rename): same ACP title must NOT re-trigger onTitleDiscovered
    await runTurn("Follow up 1", "Plan Herdr spaces mobile", "m3", "Done 1")
    expect(discovered).toHaveLength(1)

    // User renames session to "herdr-mobile" and locks title (simulating `session.renamed`)
    map.update("ses_ren", { title: "herdr-mobile", titleLocked: true })
    // Verify persistence across SessionMap reload
    const mapReloaded = new SessionMap({ filePath: mapPath })
    expect(mapReloaded.getBySession("ses_ren")?.title).toBe("herdr-mobile")
    expect(mapReloaded.getBySession("ses_ren")?.titleLocked).toBe(true)

    // Turn 3: even if ACP emits the old title OR a brand new title, locked user title is NEVER overwritten
    await runTurn("Follow up 2", "Plan Herdr spaces mobile", "m4", "Done 2")
    await runTurn("Follow up 3", "Plan Herdr spaces v2", "m5", "Done 3")
    expect(discovered).toHaveLength(1)
    expect(map.getBySession("ses_ren")?.title).toBe("herdr-mobile")
    expect(map.getBySession("ses_ren")?.acpTitle).toBe("Plan Herdr spaces v2")
    expect(map.getBySession("ses_ren")?.titleLocked).toBe(true)

    // Auxiliary title request now returns the locked user title (never reverts to fallback or ACP title)
    const auxLocked = await model.doGenerate({
      prompt: [{ role: "user", content: [{ type: "text", text: "Generate title" }] }],
      headers: { "x-agy-session": "ses_ren", "x-agy-kind": "title" },
    })
    expect(auxLocked.content).toEqual([{ type: "text", text: "herdr-mobile" }])
  })
})
