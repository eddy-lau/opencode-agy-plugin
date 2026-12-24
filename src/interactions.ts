import {
  truncateText,
  type GatewayClient,
  type InteractionOption,
  type PendingInteraction,
} from "./acp/index.js"
import { derivePersistRule, persistAgyPermissionAllowRule } from "./permissions.ts"

export const PROCEED_PLAN_LABEL = "Proceed with plan"
export const WAIT_FEEDBACK_LABEL = "Wait (reply with feedback)"
export const RECONNECT_CONTINUE_LABEL = "Reconnect & continue"
export const STOP_HERE_LABEL = "Stop here"
export const DANGEROUSLY_SKIP_PERMISSIONS_LABEL = "⚠ Dangerously skip permissions"
export const DANGEROUSLY_SKIP_PERMISSIONS_DESCRIPTION =
  "Restart agy acp with --dangerously-skip-permissions and continue immediately"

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
  parentID?: string
  title?: string
  fork?: {
    sessionID: string
    boundary?: unknown
  }
}

export interface OpenCodeInteractionHost {
  listTools(): Promise<ReadonlyArray<OpenCodeQuestionToolLike>>
  getSession(sessionID: string): Promise<OpenCodeSessionSnapshotLike | undefined>
}

export interface HandleAgyInteractionInput {
  host: OpenCodeInteractionHost
  client: GatewayClient
  sessionID: string
  cascadeId: string
  trajectoryId?: string
  interaction: PendingInteraction
  signal?: AbortSignal
  settingsPath?: string
}

export interface HandleAgyInteractionResult {
  handled: boolean
  cancelled?: boolean
  summary: string
}

export interface HandleAgyProceedInput {
  host: OpenCodeInteractionHost
  client: GatewayClient
  sessionID: string
  cascadeId: string
  proceedArtifactUri: string
  model?: string
  signal?: AbortSignal
}

export interface HandleAgyProceedResult {
  proceeded: boolean
  cancelled?: boolean
  feedback?: string
}

export interface HandleAgyTransportRecoveryInput {
  host: OpenCodeInteractionHost
  client: GatewayClient
  sessionID: string
  cascadeId: string
  errorMessage: string
  model?: string
  signal?: AbortSignal
}

export interface HandleAgyTransportRecoveryResult {
  continued: boolean
  cancelled?: boolean
  customPrompt?: string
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

type NativeQuestionToolResult =
  | { status: "answered"; answers: string[][] }
  | { status: "aborted" }
  | { status: "unavailable" }
  | { status: "dismissed" }

async function runNativeQuestionTool(
  host: OpenCodeInteractionHost,
  sessionID: string,
  questions: OpenCodeQuestionPrompt[],
  signal?: AbortSignal,
): Promise<NativeQuestionToolResult> {
  if (signal?.aborted) return { status: "aborted" }
  const tools = await host.listTools()
  const questionTool = tools.find((candidate) => candidate.id === "question" || candidate.name === "question")
  if (!questionTool) return { status: "unavailable" }

  const session = await host.getSession(sessionID).catch(() => undefined)
  const agentID = typeof session?.agent === "string" && session.agent ? session.agent : "build"

  const controller = new AbortController()
  const onAbort = () => controller.abort()
  if (signal?.aborted) return { status: "aborted" }
  signal?.addEventListener("abort", onAbort, { once: true })

  try {
    const result = await questionTool.execute(
      { questions },
      {
        sessionID,
        agent: agentID,
        messageID: `agy-question-${Date.now()}`,
        id: `agy-q-${Date.now().toString(36)}`,
        signal: controller.signal,
        progress: async () => {},
        tool: {
          call: () => {
            throw new Error("nested tool call not supported")
          },
        },
      },
    )
    if (signal?.aborted) return { status: "aborted" }
    const answers = extractQuestionAnswers(result, questions.length)
    if (!answers) return { status: "dismissed" }
    return { status: "answered", answers }
  } catch {
    return signal?.aborted ? { status: "aborted" } : { status: "dismissed" }
  } finally {
    signal?.removeEventListener("abort", onAbort)
  }
}

function permissionChoiceCopy(type: string): {
  allowLabel: string
  allowDescription: string
  denyLabel: string
  denyDescription: string
} {
  switch (type) {
    case "run_command":
      return {
        allowLabel: "Yes, run command",
        allowDescription: "Allow this command once",
        denyLabel: "No, cancel",
        denyDescription: "Deny this command",
      }
    case "edit_file":
      return {
        allowLabel: "Yes, allow edit",
        allowDescription: "Allow this edit once",
        denyLabel: "No, cancel",
        denyDescription: "Deny this edit",
      }
    case "read_file":
      return {
        allowLabel: "Yes, allow reading",
        allowDescription: "Allow reading this file once",
        denyLabel: "No, cancel",
        denyDescription: "Deny reading this file",
      }
    case "fetch_url":
      return {
        allowLabel: "Yes, allow URL",
        allowDescription: "Allow this URL request once",
        denyLabel: "No, cancel",
        denyDescription: "Deny this URL request",
      }
    default:
      return {
        allowLabel: "Yes, allow",
        allowDescription: "Allow this action once",
        denyLabel: "No, cancel",
        denyDescription: "Deny this action",
      }
  }
}

const MAX_PERMISSION_TARGET_LINES = 8
const MAX_PERMISSION_TARGET_HEAD_LINES = 6
const MAX_PERMISSION_TARGET_TAIL_LINES = 2
const MAX_PERMISSION_TARGET_CHARS = 650
const MAX_PERMISSION_LINE_CHARS = 140
const MAX_PERMISSION_DESC_LINES = 3
const MAX_PERMISSION_DESC_CHARS = 240
const MAX_PERMISSION_ARGS_CHARS = 260
const MAX_QUESTION_BODY_LINES = 14
const MAX_QUESTION_BODY_CHARS = 1000

function normalizeSingleLine(text: string): string {
  return text.replace(/\s+/g, " ").trim()
}

function clampSingleLine(line: string, maxChars: number): string {
  if (line.length <= maxChars) return line
  return `${line.slice(0, Math.max(1, maxChars - 1))}…`
}

/**
 * Bounds multi-line and long single-line permission/question text so OpenCode's
 * native `Questions` dock always has vertical room to render the action choices.
 */
export function formatBoundedQuestionBlock(
  raw: string,
  opts: {
    maxLines?: number
    headLines?: number
    tailLines?: number
    maxChars?: number
    maxLineChars?: number
    omissionHint?: string
  } = {},
): string {
  const cleaned = raw.replace(/\r\n/g, "\n").trim()
  if (!cleaned) return ""

  const maxLines = Math.max(2, opts.maxLines ?? MAX_PERMISSION_TARGET_LINES)
  const headLines = Math.max(1, Math.min(maxLines - 1, opts.headLines ?? MAX_PERMISSION_TARGET_HEAD_LINES))
  const tailLines = Math.max(0, Math.min(maxLines - headLines, opts.tailLines ?? MAX_PERMISSION_TARGET_TAIL_LINES))
  const maxChars = Math.max(80, opts.maxChars ?? MAX_PERMISSION_TARGET_CHARS)
  const maxLineChars = Math.max(40, opts.maxLineChars ?? MAX_PERMISSION_LINE_CHARS)
  const hint = opts.omissionHint ? ` — ${opts.omissionHint}` : ""

  const allLines = cleaned.split("\n")
  let lines: string[]
  if (allLines.length > maxLines) {
    const omitted = allLines.length - headLines - tailLines
    const head = allLines.slice(0, headLines).map((l) => clampSingleLine(l, maxLineChars))
    const tail = tailLines > 0 ? allLines.slice(allLines.length - tailLines).map((l) => clampSingleLine(l, maxLineChars)) : []
    lines = [...head, `… (${omitted} line${omitted === 1 ? "" : "s"} omitted${hint})`, ...tail]
  } else {
    lines = allLines.map((l) => clampSingleLine(l, maxLineChars))
  }

  let joined = lines.join("\n")
  if (joined.length > maxChars) {
    const suffix = `\n… (truncated${hint})`
    const budget = Math.max(40, maxChars - suffix.length)
    joined = `${joined.slice(0, budget).trimEnd()}${suffix}`
  }
  return joined
}

export function buildPermissionQuestionBody(pi: PendingInteraction): string {
  const lines: string[] = []
  const targetRaw = pi.target?.trim() || ""
  const descRaw = pi.description?.trim() || ""
  const normTarget = normalizeSingleLine(targetRaw)
  const normDesc = normalizeSingleLine(descRaw)
  const descDuplicatesTarget =
    Boolean(normDesc && normTarget) &&
    (normDesc === normTarget ||
      normTarget.startsWith(normDesc.replace(/…$/, "").trim()) ||
      normDesc.startsWith(normTarget.replace(/…$/, "").trim()))

  if (pi.type === "run_command") {
    lines.push("Run this command?")
    if (targetRaw) {
      lines.push(
        formatBoundedQuestionBlock(targetRaw, {
          maxLines: MAX_PERMISSION_TARGET_LINES,
          headLines: MAX_PERMISSION_TARGET_HEAD_LINES,
          tailLines: MAX_PERMISSION_TARGET_TAIL_LINES,
          maxChars: MAX_PERMISSION_TARGET_CHARS,
          omissionHint: "see /agy-traffic for full command",
        }),
      )
    }
    if (descRaw && !descDuplicatesTarget) {
      lines.push(
        formatBoundedQuestionBlock(descRaw, {
          maxLines: MAX_PERMISSION_DESC_LINES,
          headLines: 2,
          tailLines: 1,
          maxChars: MAX_PERMISSION_DESC_CHARS,
        }),
      )
    }
  } else {
    const heading = pi.title?.trim() || `${pi.type.replace(/_/g, " ")} approval`
    lines.push(heading)
    if (descRaw && descRaw !== heading && !descDuplicatesTarget) {
      lines.push(
        formatBoundedQuestionBlock(descRaw, {
          maxLines: MAX_PERMISSION_DESC_LINES,
          headLines: 2,
          tailLines: 1,
          maxChars: MAX_PERMISSION_DESC_CHARS,
        }),
      )
    }
    if (targetRaw) {
      lines.push(
        `Target: ${formatBoundedQuestionBlock(targetRaw, {
          maxLines: 4,
          headLines: 3,
          tailLines: 1,
          maxChars: 360,
          omissionHint: "see /agy-traffic for full details",
        })}`,
      )
    }
    if (pi.toolArguments?.trim()) {
      lines.push(`Arguments: ${truncateText(normalizeSingleLine(pi.toolArguments), MAX_PERMISSION_ARGS_CHARS)}`)
    }
  }
  if (pi.riskLevel?.trim() || pi.riskReason?.trim()) {
    const risk = [pi.riskLevel?.trim(), pi.riskReason?.trim()].filter(Boolean).join(" — ")
    lines.push(`Risk: ${truncateText(normalizeSingleLine(risk), 200)}`)
  }
  return lines.join("\n")
}

/**
 * Routes an Antigravity (`agy`) `PendingInteraction` strictly interactively through
 * OpenCode's native `question` UI. Never auto-approves on the plugin side — all
 * approval decisions and persistent allow scopes stay with the user and `agy`.
 */
export async function handleAgyInteraction(input: HandleAgyInteractionInput): Promise<HandleAgyInteractionResult> {
  const { host, client, sessionID, cascadeId, interaction: pi, signal } = input
  const trajectoryId = input.trajectoryId || pi.trajectoryId || ""
  const labelTitle = pi.title?.trim() || pi.type.replace(/_/g, " ")

  if (signal?.aborted) {
    return { handled: false, cancelled: true, summary: `Cancelled: ${labelTitle}` }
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
      const desc = pi.description?.trim() || ""
      const isGenericCountBanner = /^the agent has \d+ questions?\.?$/i.test(desc)
      const rawQuestionText =
        i === 0 && desc && !isGenericCountBanner && !baseText.includes(desc)
          ? `${baseText}\n${desc}`
          : baseText
      const questionText = formatBoundedQuestionBlock(rawQuestionText, {
        maxLines: MAX_QUESTION_BODY_LINES,
        headLines: 10,
        tailLines: 3,
        maxChars: MAX_QUESTION_BODY_CHARS,
      })

      prompts.push({
        header,
        question: questionText,
        options,
        ...(q.isMultiSelect ? { multiple: true } : {}),
      })
      labelMaps.push(labelToOpt)
    }

    const outcome = await runNativeQuestionTool(host, sessionID, prompts, signal)
    if (outcome.status === "aborted" || signal?.aborted) {
      return { handled: false, cancelled: true, summary: `Cancelled: ${labelTitle}` }
    }
    if (outcome.status === "unavailable") {
      return { handled: false, cancelled: false, summary: `Question UI unavailable: ${labelTitle}` }
    }
    if (outcome.status === "dismissed") {
      await client.submitInteraction({
        cascadeId,
        trajectoryId,
        interaction: pi,
        type: pi.type,
        target: pi.target || "",
        skipped: true,
        source: "opencode-agy-plugin",
      })
      return { handled: true, cancelled: true, summary: `Dismissed: ${labelTitle}` }
    }
    const answers = outcome.answers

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
      source: "opencode-agy-plugin",
    })
    return { handled: true, summary: `Answered ${pi.questions.length} question(s)` }
  }

  // Interactive native OpenCode `question` prompt combining agy CLI choices
  // (`Yes`, `Persist to settings.json`, `No, cancel`) with OpenCode's write-in steering.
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

  const allowOptions = rawOptions.filter((o) => !o.isDeny)
  const denyOptions = rawOptions.filter((o) => o.isDeny)
  const isStandardTwoChoiceAcp =
    rawOptions.length === 2 &&
    allowOptions.length === 1 &&
    denyOptions.length === 1 &&
    rawOptions.every((o) => (o.scope ?? (o.isDeny ? 0 : 1)) <= 1) &&
    rawOptions.every((o) => String(o.kind || "").toLowerCase() !== "allow_always")

  const persistRule = isStandardTwoChoiceAcp ? derivePersistRule(pi) : null
  let persistLabel = ""
  let skipPermsLabel = ""
  const primaryAllowOpt = allowOptions[0] ?? rawOptions[0]!
  const primaryDenyOpt = denyOptions[0]
  const canScheduleSkipPerms =
    Boolean(primaryAllowOpt) &&
    !primaryAllowOpt.isDeny &&
    !client.getDangerouslySkipPermissions?.() &&
    client.getPendingDangerouslySkipPermissions?.() !== true

  if (isStandardTwoChoiceAcp && primaryDenyOpt) {
    const copy = permissionChoiceCopy(pi.type)
    const allowLabel = makeUniqueLabel(copy.allowLabel, usedLabels, copy.allowLabel)
    labelToOption.set(allowLabel, primaryAllowOpt)
    options.push({
      label: allowLabel,
      description: copy.allowDescription,
    })

    if (persistRule) {
      persistLabel = makeUniqueLabel(persistRule.label, usedLabels, persistRule.label)
      options.push({
        label: persistLabel,
        description: persistRule.description,
      })
    }

    if (canScheduleSkipPerms) {
      skipPermsLabel = makeUniqueLabel(
        DANGEROUSLY_SKIP_PERMISSIONS_LABEL,
        usedLabels,
        DANGEROUSLY_SKIP_PERMISSIONS_LABEL,
      )
      options.push({
        label: skipPermsLabel,
        description: DANGEROUSLY_SKIP_PERMISSIONS_DESCRIPTION,
      })
    }

    const denyLabel = makeUniqueLabel(copy.denyLabel, usedLabels, copy.denyLabel)
    labelToOption.set(denyLabel, primaryDenyOpt)
    options.push({
      label: denyLabel,
      description: copy.denyDescription,
    })
  } else {
    let insertedSkipPerms = false
    for (let i = 0; i < rawOptions.length; i++) {
      const opt = rawOptions[i]!
      if (canScheduleSkipPerms && !insertedSkipPerms && opt.isDeny) {
        skipPermsLabel = makeUniqueLabel(
          DANGEROUSLY_SKIP_PERMISSIONS_LABEL,
          usedLabels,
          DANGEROUSLY_SKIP_PERMISSIONS_LABEL,
        )
        options.push({
          label: skipPermsLabel,
          description: DANGEROUSLY_SKIP_PERMISSIONS_DESCRIPTION,
        })
        insertedSkipPerms = true
      }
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
    if (canScheduleSkipPerms && !insertedSkipPerms) {
      skipPermsLabel = makeUniqueLabel(
        DANGEROUSLY_SKIP_PERMISSIONS_LABEL,
        usedLabels,
        DANGEROUSLY_SKIP_PERMISSIONS_LABEL,
      )
      options.push({
        label: skipPermsLabel,
        description: DANGEROUSLY_SKIP_PERMISSIONS_DESCRIPTION,
      })
    }
  }

  const prompt: OpenCodeQuestionPrompt = {
    header: truncateHeader(pi.type === "run_command" ? "Command" : pi.title || pi.type.replace(/_/g, " ")),
    question: buildPermissionQuestionBody(pi),
    options,
    ...(pi.isMultiSelect ? { multiple: true } : {}),
  }

  const outcome = await runNativeQuestionTool(host, sessionID, [prompt], signal)
  if (outcome.status === "aborted" || signal?.aborted) {
    return { handled: false, cancelled: true, summary: `Cancelled: ${labelTitle}` }
  }
  if (outcome.status === "unavailable") {
    return { handled: false, cancelled: false, summary: `Question UI unavailable: ${labelTitle}` }
  }
  if (outcome.status === "dismissed") {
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
      source: "opencode-agy-plugin",
    })
    return { handled: true, cancelled: true, summary: `Dismissed: ${labelTitle}` }
  }

  const chosenList = (outcome.answers[0] ?? []).map((s) => s.trim()).filter(Boolean)
  const first = chosenList[0]
  if (!first) {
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
      source: "opencode-agy-plugin",
    })
    return { handled: true, cancelled: true, summary: `Dismissed: ${labelTitle}` }
  }

  if (skipPermsLabel && first === skipPermsLabel) {
    if (typeof client.enableDangerouslySkipPermissionsNow === "function") {
      const switched = await client.enableDangerouslySkipPermissionsNow({
        cascadeId,
        interaction: pi,
        optionId: primaryAllowOpt.id,
        scope: primaryAllowOpt.scope ?? 1,
      })
      return {
        handled: true,
        summary: switched.immediate
          ? `Restarted with --dangerously-skip-permissions & continuing: ${labelTitle}`
          : `Approved & scheduled --dangerously-skip-permissions: ${labelTitle}`,
      }
    }
    await client.submitInteraction({
      cascadeId,
      trajectoryId,
      interaction: pi,
      type: pi.type,
      optionId: primaryAllowOpt.id,
      allow: true,
      scope: primaryAllowOpt.scope ?? 1,
      target: pi.target || "",
      writeInResponse: "",
      skipped: false,
      source: "opencode-agy-plugin",
    })
    client.scheduleDangerouslySkipPermissions?.(true)
    return {
      handled: true,
      summary: `Approved & scheduled --dangerously-skip-permissions: ${labelTitle}`,
    }
  }

  if (persistRule && persistLabel && first === persistLabel) {
    try {
      persistAgyPermissionAllowRule(persistRule.rule, {
        ...(input.settingsPath ? { settingsPath: input.settingsPath } : {}),
      })
    } catch (err) {
      console.warn(
        `[opencode-agy-plugin] failed to persist ${persistRule.rule}: ${err instanceof Error ? err.message : String(err)}`,
      )
    }
    await client.submitInteraction({
      cascadeId,
      trajectoryId,
      interaction: pi,
      type: pi.type,
      optionId: primaryAllowOpt.id,
      allow: true,
      scope: primaryAllowOpt.scope ?? 1,
      target: pi.target || "",
      writeInResponse: "",
      skipped: false,
      source: "opencode-agy-plugin",
    })
    client.scheduleSettingsReload?.()
    return {
      handled: true,
      summary: `Approved & saved ${persistRule.rule}: ${labelTitle}`,
    }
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
      source: "opencode-agy-plugin",
    })
    return {
      handled: true,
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
    source: "opencode-agy-plugin",
  })
  return { handled: true, summary: `Submitted custom reply: ${labelTitle}` }
}

/**
 * Prompts the user via OpenCode's native `question` UI when `agy` pauses with a
 * reviewable plan (`canProceed: true`). Always stays interactive.
 */
export async function handleAgyProceed(input: HandleAgyProceedInput): Promise<HandleAgyProceedResult> {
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

  const outcome = await runNativeQuestionTool(host, sessionID, [prompt], signal)
  if (outcome.status !== "answered" || signal?.aborted) {
    return { proceeded: false, cancelled: true }
  }

  const first = (outcome.answers[0] ?? []).map((s) => s.trim()).filter(Boolean)[0]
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

/**
 * Prompts the user interactively via OpenCode's native `question` UI after an
 * unexpected mid-turn `agy acp` disconnect has already reconnected and resumed
 * the session. Keeps continuing strictly user-driven so non-idempotent tools are
 * never silently re-executed.
 */
export async function handleAgyTransportRecovery(
  input: HandleAgyTransportRecoveryInput,
): Promise<HandleAgyTransportRecoveryResult> {
  const { host, client, sessionID, cascadeId, errorMessage, model, signal } = input
  if (signal?.aborted) return { continued: false, cancelled: true }

  const reasonBlock = formatBoundedQuestionBlock(errorMessage || "ACP transport closed", {
    maxLines: 3,
    headLines: 2,
    tailLines: 1,
    maxChars: 240,
  })

  const prompt: OpenCodeQuestionPrompt = {
    header: "ACP reconnected",
    question:
      `Antigravity (agy acp) disconnected mid-turn:\n${reasonBlock}\n\n` +
      `Transport has been reconnected and this session resumed. Continue where it left off?`,
    options: [
      {
        label: RECONNECT_CONTINUE_LABEL,
        description: 'Send "Continue." on the resumed agy session',
      },
      {
        label: STOP_HERE_LABEL,
        description: "Keep session reconnected and idle so you can inspect or reply",
      },
    ],
  }

  const outcome = await runNativeQuestionTool(host, sessionID, [prompt], signal)
  if (outcome.status !== "answered" || signal?.aborted) {
    return { continued: false, cancelled: true }
  }

  const first = (outcome.answers[0] ?? []).map((s) => s.trim()).filter(Boolean)[0]
  if (!first || first === STOP_HERE_LABEL) {
    return { continued: false }
  }

  if (first === RECONNECT_CONTINUE_LABEL) {
    await client.sendMessage({
      cascadeId,
      text: "Continue.",
      ...(model ? { model } : {}),
      queueIfBusy: "auto",
    })
    return { continued: true }
  }

  // Custom typed instruction via OpenCode's native write-in input.
  await client.sendMessage({
    cascadeId,
    text: first,
    ...(model ? { model } : {}),
    queueIfBusy: "auto",
  })
  return { continued: true, customPrompt: first }
}
