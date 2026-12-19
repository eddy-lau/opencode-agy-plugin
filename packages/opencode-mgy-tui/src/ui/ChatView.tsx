import { usePlugin } from "@opencode/plugin/tui"
import type { ScrollBoxRenderable, SyntaxStyle } from "@opentui/core"
import { For, Match, Show, Switch } from "solid-js"
import type { RpcMessage, RpcSessionSnapshot } from "../rpc.ts"
import { formatTokens, shortDirName, truncate } from "./rpc-client.ts"
import { statusColor } from "./theme.ts"

export interface ChatViewProps {
  snapshot: () => RpcSessionSnapshot | null
  activeCascadeId: () => string | null
  workspaceDir: () => string
  modelLabel: () => string
  isModelOverride: () => boolean
  loading: () => boolean
  error: () => string
  scrollPaused: () => boolean
  syntaxStyle: () => SyntaxStyle | undefined
  width: () => number
  onScrollRef: (el: ScrollBoxRenderable | undefined) => void
  onResumeFollow: () => void
  onLoadMoreHistory: () => void
  onProceed: () => void
  onStop: () => void
  onPickModel: () => void
  onCopyAttach: () => void
}

function imagePlaceholder(url: string): string {
  const clean = url.split("?")[0] || url
  const name = clean.slice(clean.lastIndexOf("/") + 1)
  return name && name.length <= 40 ? `[image: ${name}]` : "[image attachment]"
}

export function ChatView(props: ChatViewProps) {
  const context = usePlugin()
  const innerW = () => Math.max(24, props.width() - 4)

  const contextLabel = () => {
    const cm = props.snapshot()?.contextMeter
    if (!cm) return ""
    const pct = typeof cm.percentage === "number" ? `${Math.round(cm.percentage)}%` : ""
    const used = formatTokens(cm.usedTokens)
    const max = formatTokens(cm.maxTokens)
    if (used && max && pct) return `ctx ${used}/${max} (${pct})`
    if (pct) return `ctx ${pct}`
    return ""
  }

  const planLabel = () => {
    const plan = props.snapshot()?.activePlan
    if (!plan || plan.totalCount === 0) return ""
    return `plan ${plan.doneCount}/${plan.totalCount}`
  }

  const toolsSummary = (m: RpcMessage) => {
    let base = m.text?.trim() || ""
    if (!base) {
      const count = m.toolCount ?? m.toolNames?.length ?? 0
      const uniqueNames = m.toolNames ? [...new Set(m.toolNames)].slice(0, 4).join(", ") : ""
      base = count
        ? `ran ${count} tool${count === 1 ? "" : "s"}${uniqueNames ? ` (${uniqueNames})` : ""}`
        : "tools"
    }
    if (m.focusText) base += ` — ${m.focusText}`
    return truncate(base, innerW() - 4)
  }

  return (
    <box flexDirection="column" flexGrow={1} minHeight={0} width="100%">
      {/* Header */}
      <box
        flexDirection="column"
        flexShrink={0}
        width="100%"
        border
        borderColor={context.theme.border.base}
        backgroundColor={context.theme.background.raised.base}
        paddingLeft={1}
        paddingRight={1}
      >
        <box flexDirection="row" justifyContent="space-between" width="100%">
          <text fg={context.theme.text.base}>
            {props.activeCascadeId()
              ? truncate(props.snapshot()?.title || "Loading session…", Math.max(12, innerW() - 16))
              : `New session · ${shortDirName(props.workspaceDir())}`}
          </text>
          <Show when={props.snapshot()}>
            {(snap) => (
              <text fg={statusColor(snap().resolvedStatus, context.theme)}>
                {`${snap().resolvedStatus}${snap().queuedMessages.length > 0 ? ` (+${snap().queuedMessages.length}q)` : ""}`}
              </text>
            )}
          </Show>
        </box>

        <box flexDirection="row" justifyContent="space-between" width="100%">
          <box flexDirection="row" gap={1}>
            <text
              fg={
                props.isModelOverride()
                  ? context.theme.text.feedback.info.base
                  : context.theme.text.muted
              }
              onMouseDown={() => props.onPickModel()}
            >
              {`model: ${truncate(props.modelLabel(), 30)}`}
            </text>
            <Show when={props.snapshot()}>
              {(snap) => <text fg={context.theme.text.faint}>{`${snap().totalSteps} steps`}</text>}
            </Show>
            <Show when={contextLabel()}>
              <text
                fg={
                  props.snapshot()?.contextMeter?.isOverflow
                    ? context.theme.text.feedback.error.base
                    : context.theme.text.faint
                }
              >
                {contextLabel()}
              </text>
            </Show>
            <Show when={planLabel()}>
              <text fg={context.theme.text.feedback.info.base}>{planLabel()}</text>
            </Show>
          </box>

          <box flexDirection="row" gap={1}>
            <Show when={props.snapshot()?.isBusy}>
              <text fg={context.theme.text.feedback.error.base} onMouseDown={() => props.onStop()}>
                {"[Ctrl+X Stop]"}
              </text>
            </Show>
            <Show when={props.activeCascadeId()}>
              <text fg={context.theme.text.faint} onMouseDown={() => props.onCopyAttach()}>
                {"[c] Copy CLI"}
              </text>
            </Show>
          </box>
        </box>
      </box>

      {/* Plan Proceed banner (ACTION state without pendingInteraction) */}
      <Show when={props.snapshot()?.canProceed && !props.snapshot()?.isBusy}>
        <box
          flexDirection="row"
          flexShrink={0}
          justifyContent="space-between"
          width="100%"
          border
          borderColor={context.theme.text.feedback.info.base}
          backgroundColor={context.theme.background.raised.high}
          paddingLeft={1}
          paddingRight={1}
        >
          <text fg={context.theme.text.feedback.info.base}>
            {"Plan ready to proceed — review above or send feedback"}
          </text>
          <text fg={context.theme.text.feedback.success.base} onMouseDown={() => props.onProceed()}>
            {"[Ctrl+P / p] Proceed"}
          </text>
        </box>
      </Show>

      {/* Error banner */}
      <Show when={props.error()}>
        <box flexShrink={0} paddingLeft={1} paddingRight={1} backgroundColor={context.theme.background.feedback.error.base}>
          <text fg={context.theme.text.feedback.error.base}>{truncate(props.error(), innerW())}</text>
        </box>
      </Show>

      {/* Transcript scrollbox */}
      <scrollbox
        ref={(el) => props.onScrollRef(el)}
        width="100%"
        flexGrow={1}
        minHeight={0}
        stickyScroll={!props.scrollPaused()}
        stickyStart="bottom"
        paddingLeft={1}
        paddingRight={1}
      >
        <Show
          when={props.activeCascadeId()}
          fallback={
            <box flexDirection="column" gap={1} paddingTop={1}>
              <text fg={context.theme.text.base}>Start a new Antigravity (`agy`) session</text>
              <text fg={context.theme.text.muted}>{`Workspace: ${props.workspaceDir()}`}</text>
              <text fg={context.theme.text.faint}>
                {"Sessions are created on your mgy gateway and appear live in Multigravity iOS & mgy-cli."}
              </text>
              <text fg={context.theme.text.faint}>
                {"Type a prompt or agy slash command (e.g. /plan) below. Use //help for local route commands."}
              </text>
            </box>
          }
        >
          <Show when={props.loading() && !props.snapshot()}>
            <text fg={context.theme.text.muted}>Loading transcript…</text>
          </Show>

          <Show when={props.snapshot()?.hasMore}>
            <text fg={context.theme.text.action.primary.base} onMouseDown={() => props.onLoadMoreHistory()}>
              {"↑ Older history hidden — click or run //history N to load more"}
            </text>
          </Show>

          <For each={props.snapshot()?.messages ?? []}>
            {(msg) => (
              <box flexDirection="column" width="100%" marginTop={msg.type === "user" || msg.type === "agent" ? 1 : 0}>
                <Switch>
                  <Match when={msg.type === "user"}>
                    <box flexDirection="column" width="100%">
                      <box flexDirection="row" gap={1}>
                        <text fg={context.theme.text.action.primary.base}>{"you"}</text>
                        <Show when={msg.slashCommands && msg.slashCommands.length > 0}>
                          <text fg={context.theme.text.feedback.info.base}>
                            {msg.slashCommands!.map((c) => `/${c}`).join(" ")}
                          </text>
                        </Show>
                        <Show when={msg.imageUrls && msg.imageUrls.length > 0}>
                          <text fg={context.theme.text.faint}>
                            {msg.imageUrls!.map(imagePlaceholder).join(" ")}
                          </text>
                        </Show>
                      </box>
                      <Show when={msg.text}>
                        <text fg={context.theme.text.base}>{msg.text}</text>
                      </Show>
                    </box>
                  </Match>

                  <Match when={msg.type === "agent"}>
                    <box flexDirection="column" width="100%">
                      <box flexDirection="row" gap={1}>
                        <text fg={context.theme.text.feedback.success.base}>{"agy"}</text>
                        <Show when={msg.modelName}>
                          <text fg={context.theme.text.faint}>{msg.modelName}</text>
                        </Show>
                      </box>
                      <Show
                        when={props.syntaxStyle()}
                        fallback={<text fg={context.theme.text.base}>{msg.text}</text>}
                      >
                        <markdown content={msg.text} syntaxStyle={props.syntaxStyle()!} conceal />
                      </Show>
                    </box>
                  </Match>

                  <Match when={msg.type === "tools"}>
                    <box flexDirection="column" width="100%">
                      <text fg={context.theme.text.faint}>{`  · ${toolsSummary(msg)}`}</text>
                      <Show when={msg.thinkingSummary}>
                        <text fg={context.theme.text.faint}>
                          {`    thought${typeof msg.thinkingDuration === "number" ? ` (${msg.thinkingDuration.toFixed(1)}s)` : ""}: ${truncate(msg.thinkingSummary, innerW() - 16)}`}
                        </text>
                      </Show>
                    </box>
                  </Match>

                  <Match when={msg.type === "error"}>
                    <text fg={context.theme.text.feedback.error.base}>{`[error] ${msg.text}`}</text>
                  </Match>

                  <Match when={msg.type === "step_plan"}>
                    <text fg={context.theme.text.feedback.info.base}>
                      {`  plan: ${msg.planDoneCount ?? 0}/${msg.planTotalCount ?? 0} done`}
                    </text>
                  </Match>

                  <Match when={msg.type === "subagent"}>
                    <text fg={context.theme.text.muted}>{`  subagent: ${msg.subagentLabel || msg.text || "running"}`}</text>
                  </Match>

                  <Match when={msg.type === "workflow"}>
                    <text fg={context.theme.text.muted}>{`  workflow: ${msg.workflowLabel || msg.text || "running"}`}</text>
                  </Match>

                  <Match when={msg.type === "ask_question"}>
                    <text fg={context.theme.text.faint}>{"  · question answered"}</text>
                  </Match>

                  <Match when={Boolean(msg.text)}>
                    <text fg={context.theme.text.muted}>{`  ${msg.text}`}</text>
                  </Match>
                </Switch>
              </box>
            )}
          </For>

          {/* Server queued messages (from TUI, iOS, or mgy-cli) */}
          <Show when={(props.snapshot()?.queuedMessages?.length ?? 0) > 0}>
            <box flexDirection="column" marginTop={1} paddingLeft={1}>
              <text fg={context.theme.text.feedback.warning.base}>
                {`Queued (${props.snapshot()!.queuedMessages.length}, WHEN_IDLE):`}
              </text>
              <For each={props.snapshot()!.queuedMessages}>
                {(q) => <text fg={context.theme.text.muted}>{`  ⏳ ${truncate(q.text, innerW() - 6)}`}</text>}
              </For>
            </box>
          </Show>

          {/* Running indicator */}
          <Show when={props.snapshot()?.isBusy}>
            <box marginTop={1}>
              <text fg={context.theme.text.feedback.warning.base}>
                {props.snapshot()?.hasRunningSubagents
                  ? "● agy is working (subagents running)…"
                  : (props.snapshot()?.runningTaskCount ?? 0) > 0
                    ? `● agy is working (${props.snapshot()!.runningTaskCount} running task${props.snapshot()!.runningTaskCount === 1 ? "" : "s"})…`
                    : "● agy is working…"}
              </text>
            </box>
          </Show>
        </Show>
      </scrollbox>

      {/* Scroll pause indicator */}
      <Show when={props.scrollPaused()}>
        <box
          flexDirection="row"
          flexShrink={0}
          justifyContent="space-between"
          paddingLeft={1}
          paddingRight={1}
          backgroundColor={context.theme.background.raised.high}
        >
          <text fg={context.theme.text.feedback.warning.base}>{"Scroll paused (manual)"}</text>
          <text fg={context.theme.text.action.primary.base} onMouseDown={() => props.onResumeFollow()}>
            {"[G] Jump to bottom"}
          </text>
        </box>
      </Show>
    </box>
  )
}
