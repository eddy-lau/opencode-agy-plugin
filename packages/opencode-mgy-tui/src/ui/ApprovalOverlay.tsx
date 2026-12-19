import { usePlugin } from "@opencode/plugin/tui"
import { For, Show, createEffect, createSignal } from "solid-js"
import type { RpcPendingInteraction, RpcQuestionResponseInput } from "../rpc.ts"
import { truncate } from "./rpc-client.ts"

export interface ApprovalSubmitPayload {
  optionId?: string
  allow?: boolean
  scope?: number
  target?: string
  writeInResponse?: string
  skipped?: boolean
  questionResponses?: RpcQuestionResponseInput[]
}

export interface ApprovalOverlayProps {
  interaction: () => RpcPendingInteraction | null
  submitting: () => boolean
  error: () => string
  width: () => number
  onSubmit: (payload: ApprovalSubmitPayload) => Promise<void>
  onDialogStateChange: (open: boolean) => void
}

export function ApprovalOverlay(props: ApprovalOverlayProps) {
  const context = usePlugin()
  const [questionIdx, setQuestionIdx] = createSignal(0)
  const [questionResponses, setQuestionResponses] = createSignal<RpcQuestionResponseInput[]>([])
  const [multiSelected, setMultiSelected] = createSignal<string[]>([])
  const [lastKey, setLastKey] = createSignal("")

  // Reset question flow whenever a new interaction key arrives
  createEffect(() => {
    const pi = props.interaction()
    const key = pi?.key ?? ""
    if (key !== lastKey()) {
      setLastKey(key)
      setQuestionIdx(0)
      setQuestionResponses([])
      setMultiSelected([])
    }
  })

  const currentQuestion = () => {
    const pi = props.interaction()
    if (!pi || pi.questions.length === 0) return null
    return pi.questions[questionIdx()] ?? null
  }

  const pickDefaultOption = (pi: RpcPendingInteraction) => {
    const opts = pi.options || []
    if (opts.length === 0) return null
    return opts.find((o) => o.id === pi.defaultOptionId) || opts.find((o) => !o.isDeny) || opts[0]
  }

  const submitDefaultAllow = () => {
    const pi = props.interaction()
    if (!pi || props.submitting()) return
    const def = pickDefaultOption(pi)
    if (def) {
      void props.onSubmit({
        optionId: def.id,
        allow: !def.isDeny,
        scope: def.scope ?? 1,
        target: pi.target,
        writeInResponse: "",
        skipped: false,
      })
    } else {
      // Optionless card (e.g. run_command / approval with empty options[])
      void props.onSubmit({
        optionId: "1",
        allow: true,
        scope: 1,
        target: pi.target,
        writeInResponse: "",
        skipped: false,
      })
    }
  }

  const submitDeny = () => {
    const pi = props.interaction()
    if (!pi || props.submitting()) return
    const denyOpt =
      pi.options.find((o) => o.isDeny) || pi.options.find((o) => o.id === "5" || o.id === "deny")
    void props.onSubmit({
      optionId: denyOpt?.id ?? "5",
      allow: false,
      scope: 0,
      target: pi.target,
      writeInResponse: "",
      skipped: false,
    })
  }

  const submitSkip = () => {
    const pi = props.interaction()
    if (!pi || props.submitting()) return
    if (pi.questions.length > 0) {
      advanceQuestion({ selectedOptionIds: [], writeInResponse: "", skipped: true })
      return
    }
    void props.onSubmit({
      optionId: "",
      allow: false,
      scope: 0,
      target: pi.target,
      writeInResponse: "",
      skipped: true,
    })
  }

  const advanceQuestion = (response: RpcQuestionResponseInput) => {
    const pi = props.interaction()
    if (!pi || props.submitting()) return
    const nextList = [...questionResponses(), response]
    const nextIdx = questionIdx() + 1
    setMultiSelected([])
    if (nextIdx >= pi.questions.length) {
      void props.onSubmit({
        optionId: "",
        allow: true,
        scope: 0,
        target: pi.target,
        writeInResponse: "",
        skipped: false,
        questionResponses: nextList,
      })
    } else {
      setQuestionResponses(nextList)
      setQuestionIdx(nextIdx)
    }
  }

  const chooseOptionByIndex = (idx: number) => {
    const pi = props.interaction()
    if (!pi || props.submitting()) return
    const q = currentQuestion()
    if (q) {
      const opt = q.options[idx]
      if (!opt) return
      if (q.isMultiSelect) {
        setMultiSelected((prev) =>
          prev.includes(opt.id) ? prev.filter((id) => id !== opt.id) : [...prev, opt.id]
        )
      } else {
        advanceQuestion({ selectedOptionIds: [opt.id], writeInResponse: "", skipped: false })
      }
      return
    }

    const opt = pi.options[idx]
    if (!opt) return
    if (opt.id === "__write_in__") {
      void promptWriteIn()
      return
    }
    const isDeny = Boolean(opt.isDeny) || /deny|reject/i.test(opt.text || "")
    void props.onSubmit({
      optionId: opt.id,
      allow: !isDeny,
      scope: opt.scope ?? (isDeny ? 0 : 1),
      target: pi.target,
      writeInResponse: "",
      skipped: false,
    })
  }

  const confirmMultiSelect = () => {
    const q = currentQuestion()
    if (!q || !q.isMultiSelect || props.submitting()) return
    const ids = multiSelected()
    if (ids.length === 0) return
    advanceQuestion({ selectedOptionIds: ids, writeInResponse: "", skipped: false })
  }

  const promptWriteIn = async () => {
    const pi = props.interaction()
    if (!pi || props.submitting()) return
    props.onDialogStateChange(true)
    try {
      const q = currentQuestion()
      const answer = await context.ui.dialog.prompt({
        title: q?.question || pi.title || "Custom response",
        description: pi.writeInLabel || "Enter custom write-in answer",
        placeholder: "Type response…",
      })
      if (answer === undefined) return
      if (q) {
        advanceQuestion({ selectedOptionIds: [], writeInResponse: answer.trim(), skipped: false })
      } else {
        await props.onSubmit({
          optionId: "__write_in__",
          allow: false,
          scope: 0,
          target: pi.target,
          writeInResponse: answer.trim(),
          skipped: false,
        })
      }
    } finally {
      props.onDialogStateChange(false)
    }
  }

  // Register high-priority approval shortcuts while the card is active
  context.keymap.layer(() => ({
    mode: "mgy",
    priority: 120,
    enabled: () => Boolean(props.interaction()) && !props.submitting(),
    commands: [
      ...Array.from({ length: 9 }, (_, i) => ({
        id: `mgy.approval.opt.${i + 1}`,
        bind: String(i + 1),
        run: () => chooseOptionByIndex(i),
      })),
      {
        id: "mgy.approval.allow",
        bind: "y",
        enabled: () => !currentQuestion(),
        run: () => submitDefaultAllow(),
      },
      {
        id: "mgy.approval.deny",
        bind: "n",
        enabled: () => !currentQuestion(),
        run: () => submitDeny(),
      },
      {
        id: "mgy.approval.skip",
        bind: "s",
        run: () => submitSkip(),
      },
      {
        id: "mgy.approval.writein",
        bind: "w",
        enabled: () => Boolean(currentQuestion()?.hasWriteIn || props.interaction()?.hasWriteIn),
        run: () => void promptWriteIn(),
      },
      {
        id: "mgy.approval.confirm-multi",
        bind: "return",
        enabled: () => Boolean(currentQuestion()?.isMultiSelect),
        run: () => confirmMultiSelect(),
      },
      {
        id: "mgy.approval.confirm-multi-enter",
        bind: "enter",
        enabled: () => Boolean(currentQuestion()?.isMultiSelect),
        run: () => confirmMultiSelect(),
      },
    ],
  }))

  const innerW = () => Math.max(24, props.width() - 6)

  return (
    <Show when={props.interaction()}>
      {(pi) => (
        <box
          flexDirection="column"
          flexShrink={0}
          width="100%"
          border
          borderColor={context.theme.text.feedback.warning.base}
          backgroundColor={context.theme.background.raised.high}
          paddingLeft={1}
          paddingRight={1}
        >
          <box flexDirection="row" justifyContent="space-between" width="100%">
            <text fg={context.theme.text.feedback.warning.base}>
              {`APPROVAL · ${pi().type}${pi().substepIndex ? ` step ${pi().stepIndex}.${pi().substepIndex}` : ` step ${pi().stepIndex}`}`}
            </text>
            <Show when={pi().questions.length > 1}>
              <text fg={context.theme.text.feedback.info.base}>
                {`Question ${questionIdx() + 1}/${pi().questions.length}`}
              </text>
            </Show>
          </box>

          <Show when={pi().title}>
            <text fg={context.theme.text.base}>{truncate(pi().title, innerW())}</text>
          </Show>
          <Show when={pi().description}>
            <text fg={context.theme.text.muted}>{truncate(pi().description, innerW() * 2)}</text>
          </Show>
          <Show when={pi().target}>
            <text fg={context.theme.text.faint}>{`target: ${truncate(pi().target, innerW() - 8)}`}</text>
          </Show>
          <Show when={pi().toolArguments}>
            <text fg={context.theme.text.faint}>{`args: ${truncate(pi().toolArguments, innerW() * 2)}`}</text>
          </Show>
          <Show when={pi().suggestedDirectoryScope}>
            <text fg={context.theme.text.faint}>{`scope: ${truncate(pi().suggestedDirectoryScope, innerW() - 7)}`}</text>
          </Show>

          {/* Question flow vs Option / Optionless approval */}
          <Show
            when={currentQuestion()}
            fallback={
              <box flexDirection="column" marginTop={1}>
                <Show
                  when={pi().options.length > 0}
                  fallback={
                    <box flexDirection="row" gap={2}>
                      <text fg={context.theme.text.feedback.success.base} onMouseDown={() => submitDefaultAllow()}>
                        {"[y] Allow"}
                      </text>
                      <text fg={context.theme.text.feedback.error.base} onMouseDown={() => submitDeny()}>
                        {"[n] Deny"}
                      </text>
                      <text fg={context.theme.text.muted} onMouseDown={() => submitSkip()}>
                        {"[s] Skip"}
                      </text>
                    </box>
                  }
                >
                  <For each={pi().options}>
                    {(opt, idx) => (
                      <text
                        fg={
                          opt.isDeny
                            ? context.theme.text.feedback.error.base
                            : opt.id === pi().defaultOptionId
                              ? context.theme.text.feedback.success.base
                              : context.theme.text.base
                        }
                        onMouseDown={() => chooseOptionByIndex(idx())}
                      >
                        {`  [${idx() + 1}] ${opt.text || opt.id}${opt.isDeny ? " (deny)" : ""}`}
                      </text>
                    )}
                  </For>
                  <box flexDirection="row" gap={2} marginTop={1}>
                    <text fg={context.theme.text.faint}>{"y=allow · n=deny · s=skip"}</text>
                    <Show when={pi().hasWriteIn}>
                      <text fg={context.theme.text.action.primary.base} onMouseDown={() => void promptWriteIn()}>
                        {`[w] ${pi().writeInLabel || "write-in"}`}
                      </text>
                    </Show>
                  </box>
                </Show>
              </box>
            }
          >
            {(q) => (
              <box flexDirection="column" marginTop={1}>
                <Show when={q().question}>
                  <text fg={context.theme.text.base}>{truncate(q().question, innerW() * 2)}</text>
                </Show>
                <For each={q().options}>
                  {(opt, idx) => {
                    const checked = () => multiSelected().includes(opt.id)
                    return (
                      <text
                        fg={
                          checked()
                            ? context.theme.text.feedback.success.base
                            : opt.isDeny
                              ? context.theme.text.feedback.error.base
                              : context.theme.text.base
                        }
                        onMouseDown={() => chooseOptionByIndex(idx())}
                      >
                        {q().isMultiSelect
                          ? `  [${idx() + 1}] ${checked() ? "[x]" : "[ ]"} ${opt.text || opt.id}`
                          : `  [${idx() + 1}] ${opt.text || opt.id}`}
                      </text>
                    )
                  }}
                </For>
                <box flexDirection="row" gap={2} marginTop={1}>
                  <Show when={q().isMultiSelect}>
                    <text
                      fg={context.theme.text.feedback.success.base}
                      onMouseDown={() => confirmMultiSelect()}
                    >
                      {`[Enter] Confirm (${multiSelected().length} selected)`}
                    </text>
                  </Show>
                  <Show when={q().hasWriteIn}>
                    <text fg={context.theme.text.action.primary.base} onMouseDown={() => void promptWriteIn()}>
                      {"[w] Custom answer"}
                    </text>
                  </Show>
                  <text fg={context.theme.text.muted} onMouseDown={() => submitSkip()}>
                    {"[s] Skip"}
                  </text>
                </box>
              </box>
            )}
          </Show>

          <Show when={props.submitting()}>
            <text fg={context.theme.text.feedback.info.base}>Submitting response…</text>
          </Show>
          <Show when={props.error()}>
            <text fg={context.theme.text.feedback.error.base}>{`Error: ${props.error()}`}</text>
          </Show>
        </box>
      )}
    </Show>
  )
}
