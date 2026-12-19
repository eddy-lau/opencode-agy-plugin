import {
  AUTO_APPROVE_TYPES,
  truncateText,
  type GatewayClient,
  type InteractionOption,
  type PendingInteraction,
} from "@mgy-toolkit/gateway-client"
import type { SessionMap } from "./session-map.ts"

export const AUTO_APPROVE_SESSION_LABEL = "Allow & auto-approve permissions (this session)"
export const SKIP_LABEL = "Skip"
export const PROCEED_PLAN_LABEL = "Proceed with plan"
export const WAIT_FEEDBACK_LABEL = "Wait (reply with feedback)"

export interface OpenCodeQuestionOption {
  label: string
  description: string
}

export interface OpenCodeQuestionPrompt {
  question: string
  header: string
  options: OpenCodeQuestionOption[]
  multiple?: boolean
}

export interface OpenCodeQuestionToolLike {
  id?: string
  name?: string
  execute(
    input: { questions: OpenCodeQuestionPrompt[] },
    context: {
      sessionID: string
      agent: string
      messageID: string
      id: string
      signal: AbortSignal
      progress: (update: Record<string, unknown>) => Promise<void>
      tool: { call: () => never }
    },
  ): Promise<unknown>
}

export interface OpenCodeSessionSnapshotLike {
  agent?: string
  permissions?: ReadonlyArray<{
    action?: string
    resource?: string
    effect?: string
  }>
}

export interface OpenCodeInteractionHost {
  listTools(): Promise<ReadonlyArray<OpenCodeQuestionToolLike>>
  getSession(sessionID: string): Promise<OpenCodeSessionSnapshotLike | undefined>
}

export interface HandleMgyInteractionInput {
  host: OpenCodeInteractionHost
  client: GatewayClient
  sessionMap: SessionMap
  sessionID: string
  cascadeId: string
  trajectoryId?: string
  interaction: PendingInteraction
  signal?: AbortSignal
  onAutoApproveChanged?: (sessionID: string) => void
}

export interface HandleMgyInteractionResult {
  handled: boolean
  autoApproved: boolean
  enabledAutoApprove?: boolean
  cancelled?: boolean
  summary: string
}

export interface HandleMgyProceedInput {
  host: OpenCodeInteractionHost
  client: GatewayClient
  sessionID: string
  cascadeId: string
  proceedArtifactUri: string
  model?: string
  signal?: AbortSignal
}

export interface HandleMgyProceedResult {
  proceeded: boolean
  cancelled?: boolean
  feedback?: string
}

/**
 * Checks whether OpenCode's native session permissions contain a wildcard allow rule
 * (e.g. `opencode --auto` or an explicit allow-all permission ruleset).
 */
export function hasOpenCodeWildcardAllow(sessionInfo: OpenCodeSessionSnapshotLike | undefined): boolean {
  const perms = sessionInfo?.permissions
  if (!Array.isArray(perms) || perms.length === 0) return false
  return perms.some((rule) => {
    if (!rule || rule.effect !== "allow") return false
    const action = String(rule.action ?? "").trim()
    const resource = String(rule.resource ?? "").trim()
    return (action === "*" || action === "all") && (resource === "*" || resource === "all")
  })
}

export function pickDefaultAllowOption(pi: PendingInteraction): InteractionOption | null {
  const options = Array.isArray(pi.options) ? pi.options : []
  if (options.length === 0) return null
  return (
    options.find((o) => o.id === pi.defaultOptionId && !o.isDeny) ||
    options.find((o) => !o.isDeny) ||
    options[0] ||
    null
  )
}

function truncateHeader(text: string): string {
  const clean = text.replace(/\s+/g, " ").trim()
  if (!clean) return "Approval"
  return clean.length > 30 ? `${clean.slice(0, 29)}…` : clean
}

function makeUniqueLabel(raw: string, used: Set<string>, fallback: string): string {
  const base = raw.replace(/\s+/g, " ").trim().slice(0, 120) || fallback
  if (!used.has(base)) {
    used.add(base)
    return base
  }
  let n = 2
  while (used.has(`${base} (${n})`)) n += 1
  const unique = `${base} (${n})`
  used.add(unique)
  return unique
}

function normalizeAnswerMatrix(value: unknown): string[][] | undefined {
  if (!Array.isArray(value)) return undefined
  const out: string[][] = []
  for (const row of value) {
    if (Array.isArray(row)) {
      out.push(row.map((item) => String(item)))
    } else if (typeof row === "string") {
      out.push([row])
    } else {
      return undefined
    }
  }
  return out
}

/**
 * Extracts structured `string[][]` answers from OpenCode's native `question` tool result,
 * tolerating the different result shapes (`answers`, `metadata.answers`, `output`, or `"q"="a"` text).
 */
export function extractQuestionAnswers(result: unknown, expectedCount: number): string[][] | undefined {
  if (!result || typeof result !== "object") return undefined
  const record = result as Record<string, unknown>

  const direct = normalizeAnswerMatrix(record.answers)
  if (direct && direct.length >= expectedCount) return direct.slice(0, expectedCount)

  if (record.metadata && typeof record.metadata === "object") {
    const metaAnswers = normalizeAnswerMatrix((record.metadata as Record<string, unknown>).answers)
    if (metaAnswers && metaAnswers.length >= expectedCount) return metaAnswers.slice(0, expectedCount)
  }

  const outputAnswers = normalizeAnswerMatrix(record.output)
  if (outputAnswers && outputAnswers.length >= expectedCount) return outputAnswers.slice(0, expectedCount)

  if (record.output && typeof record.output === "object" && !Array.isArray(record.output)) {
    const nested = normalizeAnswerMatrix((record.output as Record<string, unknown>).answers)
    if (nested && nested.length >= expectedCount) return nested.slice(0, expectedCount)
  }

  const text =
    typeof record.output === "string"
      ? record.output
      : typeof record.content === "string"
        ? record.content
        : Array.isArray(record.content)
          ? record.content
              .map((part) =>
                part && typeof part === "object" && typeof (part as { text?: unknown }).text === "string"
                  ? (part as { text: string }).text
                  : "",
              )
              .filter(Boolean)
              .join("\n")
          : ""

  if (!text) return undefined

  const quotedPairs = [...text.matchAll(/"[^"]*"="([^"]*)"/g)].map((match) =>
    match[1]!
      .split(",")
      .map((item) => item.trim())
      .filter((item) => item && item.toLowerCase() !== "unanswered"),
  )
  if (quotedPairs.length >= expectedCount) return quotedPairs.slice(0, expectedCount)

  if (expectedCount === 1) {
    const trimmed = text.trim()
    if (trimmed) return [[trimmed]]
  }
  return undefined
}

async function runNativeQuestionTool(
  host: OpenCodeInteractionHost,
  sessionID: string,
  questions: OpenCodeQuestionPrompt[],
  signal?: AbortSignal,
): Promise<string[][] | undefined> {
  if (signal?.aborted) return undefined
  const tools = await host.listTools()
  const questionTool = tools.find((candidate) => candidate.id === "question" || candidate.name === "question")
  if (!questionTool) return undefined

  const session = await host.getSession(sessionID).catch(() => undefined)
  const agentID = typeof session?.agent === "string" && session.agent ? session.agent : "build"

  const controller = new AbortController()
  const onAbort = () => controller.abort()
  if (signal?.aborted) return undefined
  signal?.addEventListener("abort", onAbort, { once: true })

  try {
    const result = await questionTool.execute(
      { questions },
      {
        sessionID,
        agent: agentID,
        messageID: `mgy-question-${Date.now()}`,
        id: `mgy-q-${Date.now().toString(36)}`,
        signal: controller.signal,
        progress: async () => {},
        tool: {
          call: () => {
            throw new Error("nested tool call not supported")
          },
        },
      },
    )
    if (signal?.aborted) return undefined
    return extractQuestionAnswers(result, questions.length)
  } catch {
    return undefined
  } finally {
    signal?.removeEventListener("abort", onAbort)
  }
}

function buildPermissionQuestionBody(pi: PendingInteraction): string {
  const lines: string[] = []
  const heading = pi.title?.trim() || `${pi.type.replace(/_/g, " ")} approval`
  lines.push(heading)
  if (pi.description?.trim() && pi.description.trim() !== heading) {
    lines.push(pi.description.trim())
  }
  if (pi.target?.trim()) {
    lines.push(`Target: ${pi.target.trim()}`)
  }
  if (pi.toolArguments?.trim()) {
    lines.push(`Arguments: ${truncateText(pi.toolArguments.trim(), 400)}`)
  }
  if (pi.riskLevel?.trim() || pi.riskReason?.trim()) {
    const risk = [pi.riskLevel?.trim(), pi.riskReason?.trim()].filter(Boolean).join(" — ")
    lines.push(`Risk: ${risk}`)
  }
  return lines.join("\n")
}

/**
 * Resolves a Multigravity (`mgy`) `PendingInteraction` either automatically
 * (when auto-approve is enabled for a permission/approval type) or interactively
 * via OpenCode's native `question` UI.
 */
export async function handleMgyInteraction(input: HandleMgyInteractionInput): Promise<HandleMgyInteractionResult> {
  const { host, client, sessionMap, sessionID, cascadeId, interaction: pi, signal, onAutoApproveChanged } = input
  const trajectoryId = input.trajectoryId || pi.trajectoryId || ""
  const isPermissionType = AUTO_APPROVE_TYPES.has(pi.type)
  const labelTitle = pi.title?.trim() || pi.type.replace(/_/g, " ")

  if (signal?.aborted) {
    return { handled: false, autoApproved: false, cancelled: true, summary: `Cancelled: ${labelTitle}` }
  }

  // Multi-question interactions (`ask_question`, structured `elicitation`) ALWAYS prompt interactively.
  if (Array.isArray(pi.questions) && pi.questions.length > 0) {
    const prompts: OpenCodeQuestionPrompt[] = []
    const labelMaps: Array<Map<string, InteractionOption>> = []

    for (let i = 0; i < pi.questions.length; i++) {
      const q = pi.questions[i]!
      const used = new Set<string>()
      const labelToOpt = new Map<string, InteractionOption>()
      const options: OpenCodeQuestionOption[] = []

      for (let j = 0; j < (q.options || []).length; j++) {
        const opt = q.options[j]!
        const label = makeUniqueLabel(opt.text || opt.id, used, `Option ${j + 1}`)
        labelToOpt.set(label, opt)
        options.push({
          label,
          description: opt.id === q.defaultOptionId ? "Default" : "",
        })
      }

      if (options.length === 0) {
        options.push({
          label: "Type a custom response",
          description: pi.writeInLabel || "Provide text input",
        })
      }

      const header =
        pi.questions.length > 1
          ? truncateHeader(`Question ${i + 1}/${pi.questions.length}`)
          : truncateHeader(pi.title || "Question")
      const baseText = q.question?.trim() || pi.title?.trim() || pi.description?.trim() || "Choose an option"
      const questionText =
        i === 0 && pi.description?.trim() && !baseText.includes(pi.description.trim())
          ? `${baseText}\n${pi.description.trim()}`
          : baseText

      prompts.push({
        header,
        question: questionText,
        options,
        ...(q.isMultiSelect ? { multiple: true } : {}),
      })
      labelMaps.push(labelToOpt)
    }

    const answers = await runNativeQuestionTool(host, sessionID, prompts, signal)
    if (!answers || signal?.aborted) {
      return { handled: false, autoApproved: false, cancelled: true, summary: `Cancelled: ${labelTitle}` }
    }

    const questionResponses = pi.questions.map((q, i) => {
      const chosenList = (answers[i] ?? []).map((s) => s.trim()).filter(Boolean)
      const labelMap = labelMaps[i]!
      const selectedOptionIds: string[] = []
      const writeIns: string[] = []

      for (const item of chosenList) {
        const matched =
          labelMap.get(item) ||
          (q.options || []).find((o) => o.id === item) ||
          (q.options || []).find((o) => (o.text || "").toLowerCase() === item.toLowerCase())
        if (matched) {
          selectedOptionIds.push(matched.id)
        } else if (item !== "Type a custom response") {
          writeIns.push(item)
        }
      }

      const writeInResponse = writeIns.join("\n")
      const skipped = selectedOptionIds.length === 0 && !writeInResponse
      return { selectedOptionIds, writeInResponse, skipped }
    })

    await client.submitInteraction({
      cascadeId,
      trajectoryId,
      interaction: pi,
      type: pi.type,
      target: pi.target || "",
      questionResponses,
      source: "opencode-mgy-tui",
    })
    return { handled: true, autoApproved: false, summary: `Answered ${pi.questions.length} question(s)` }
  }

  // Single-prompt permission / approval / choice interaction.
  if (isPermissionType) {
    const autoState = sessionMap.getAutoApproveState(sessionID)
    let shouldAutoApprove = autoState.effective
    if (autoState.sessionEnabled === undefined && !shouldAutoApprove) {
      const sessionInfo = await host.getSession(sessionID).catch(() => undefined)
      if (hasOpenCodeWildcardAllow(sessionInfo)) {
        shouldAutoApprove = true
      }
    }

    if (shouldAutoApprove) {
      const defaultOpt = pickDefaultAllowOption(pi)
      const optionId = defaultOpt?.id || "1"
      const deny = Boolean(defaultOpt?.isDeny)
      await client.submitInteraction({
        cascadeId,
        trajectoryId,
        interaction: pi,
        type: pi.type,
        optionId,
        allow: !deny,
        scope: defaultOpt?.scope ?? 1,
        target: pi.target || "",
        writeInResponse: "",
        skipped: false,
        source: "opencode-mgy-tui",
      })
      return {
        handled: true,
        autoApproved: true,
        summary: `Auto-approved ${pi.type}: ${labelTitle}`,
      }
    }
  }

  // Interactive native OpenCode `question` prompt.
  const usedLabels = new Set<string>()
  const labelToOption = new Map<string, InteractionOption>()
  const options: OpenCodeQuestionOption[] = []

  const rawOptions: InteractionOption[] =
    Array.isArray(pi.options) && pi.options.length > 0
      ? pi.options
      : [
          { id: "1", text: "Allow", isDeny: false, scope: 1 },
          { id: "5", text: "Deny", isDeny: true, scope: 0 },
        ]

  for (let i = 0; i < rawOptions.length; i++) {
    const opt = rawOptions[i]!
    const label = makeUniqueLabel(opt.text || opt.id, usedLabels, `Option ${i + 1}`)
    labelToOption.set(label, opt)
    const hints: string[] = []
    if (opt.id === pi.defaultOptionId) hints.push("Default")
    if (opt.isDeny) hints.push("Deny")
    options.push({
      label,
      description: hints.join(" · "),
    })
  }

  let autoApproveLabel: string | null = null
  if (isPermissionType) {
    autoApproveLabel = makeUniqueLabel(AUTO_APPROVE_SESSION_LABEL, usedLabels, AUTO_APPROVE_SESSION_LABEL)
    options.push({
      label: autoApproveLabel,
      description: "Approve now and auto-approve future permissions in this session",
    })
  }

  const skipLabel = makeUniqueLabel(SKIP_LABEL, usedLabels, SKIP_LABEL)
  options.push({
    label: skipLabel,
    description: "Skip without selecting an option",
  })

  const prompt: OpenCodeQuestionPrompt = {
    header: truncateHeader(pi.title || pi.type.replace(/_/g, " ")),
    question: buildPermissionQuestionBody(pi),
    options,
    ...(pi.isMultiSelect ? { multiple: true } : {}),
  }

  const answers = await runNativeQuestionTool(host, sessionID, [prompt], signal)
  if (!answers || signal?.aborted) {
    return { handled: false, autoApproved: false, cancelled: true, summary: `Cancelled: ${labelTitle}` }
  }

  const chosenList = (answers[0] ?? []).map((s) => s.trim()).filter(Boolean)
  const first = chosenList[0]
  if (!first) {
    return { handled: false, autoApproved: false, cancelled: true, summary: `Cancelled: ${labelTitle}` }
  }

  if (autoApproveLabel && chosenList.includes(autoApproveLabel)) {
    sessionMap.setAutoApprove({ sessionID, enabled: true, scope: "session" })
    onAutoApproveChanged?.(sessionID)
    const defaultOpt = pickDefaultAllowOption(pi)
    const optionId = defaultOpt?.id || "1"
    const deny = Boolean(defaultOpt?.isDeny)
    await client.submitInteraction({
      cascadeId,
      trajectoryId,
      interaction: pi,
      type: pi.type,
      optionId,
      allow: !deny,
      scope: defaultOpt?.scope ?? 1,
      target: pi.target || "",
      writeInResponse: "",
      skipped: false,
      source: "opencode-mgy-tui",
    })
    return {
      handled: true,
      autoApproved: false,
      enabledAutoApprove: true,
      summary: `Allowed & enabled session auto-approve: ${labelTitle}`,
    }
  }

  if (first === skipLabel) {
    await client.submitInteraction({
      cascadeId,
      trajectoryId,
      interaction: pi,
      type: pi.type,
      optionId: "",
      allow: false,
      scope: 0,
      target: pi.target || "",
      writeInResponse: "",
      skipped: true,
      source: "opencode-mgy-tui",
    })
    return { handled: true, autoApproved: false, summary: `Skipped: ${labelTitle}` }
  }

  const matched =
    labelToOption.get(first) ||
    rawOptions.find((o) => o.id === first) ||
    rawOptions.find((o) => (o.text || "").toLowerCase() === first.toLowerCase())

  if (matched) {
    const deny = Boolean(matched.isDeny) || /\b(deny|reject)\b/i.test(matched.text || "")
    await client.submitInteraction({
      cascadeId,
      trajectoryId,
      interaction: pi,
      type: pi.type,
      optionId: matched.id,
      allow: !deny,
      scope: matched.scope ?? (deny ? 0 : 1),
      target: pi.target || "",
      writeInResponse: "",
      skipped: false,
      source: "opencode-mgy-tui",
    })
    return {
      handled: true,
      autoApproved: false,
      summary: `${deny ? "Denied" : "Approved"}: ${labelTitle}`,
    }
  }

  // Custom typed response via OpenCode's native write-in input.
  const writeIn = chosenList.join("\n")
  await client.submitInteraction({
    cascadeId,
    trajectoryId,
    interaction: pi,
    type: pi.type,
    optionId: pi.hasWriteIn ? "__write_in__" : "",
    allow: false,
    scope: 0,
    target: pi.target || "",
    writeInResponse: writeIn,
    skipped: false,
    source: "opencode-mgy-tui",
  })
  return { handled: true, autoApproved: false, summary: `Submitted custom reply: ${labelTitle}` }
}

/**
 * Prompts the user via OpenCode's native `question` UI when `agy` pauses with a
 * reviewable plan (`canProceed: true`). Always stays interactive.
 */
export async function handleMgyProceed(input: HandleMgyProceedInput): Promise<HandleMgyProceedResult> {
  const { host, client, sessionID, cascadeId, proceedArtifactUri, model, signal } = input
  if (signal?.aborted) return { proceeded: false, cancelled: true }

  const artifactName = proceedArtifactUri.split("/").filter(Boolean).pop() || "plan"
  const prompt: OpenCodeQuestionPrompt = {
    header: "Plan ready",
    question: `Plan artifact (${artifactName}) is ready. Proceed with execution?`,
    options: [
      { label: PROCEED_PLAN_LABEL, description: "Approve the plan and let agy execute it" },
      { label: WAIT_FEEDBACK_LABEL, description: "Pause here so you can reply with changes" },
    ],
  }

  const answers = await runNativeQuestionTool(host, sessionID, [prompt], signal)
  if (!answers || signal?.aborted) {
    return { proceeded: false, cancelled: true }
  }

  const first = (answers[0] ?? []).map((s) => s.trim()).filter(Boolean)[0]
  if (!first || first === WAIT_FEEDBACK_LABEL) {
    return { proceeded: false }
  }

  if (first === PROCEED_PLAN_LABEL) {
    await client.proceedPlan({
      cascadeId,
      proceedArtifactUri,
      ...(model ? { model } : {}),
    })
    return { proceeded: true }
  }

  // Custom typed feedback entered directly into the plan prompt.
  await client.sendMessage({
    cascadeId,
    text: first,
    ...(model ? { model } : {}),
    queueIfBusy: "auto",
  })
  return { proceeded: true, feedback: first }
}
