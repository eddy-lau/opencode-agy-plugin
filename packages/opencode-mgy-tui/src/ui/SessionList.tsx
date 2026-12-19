import { usePlugin } from "@opencode/plugin/tui"
import type { InputRenderable } from "@opentui/core"
import { For, Show, createEffect } from "solid-js"
import type { RpcSessionSummary } from "../rpc.ts"
import { formatShortAge, shortDirName, truncate } from "./rpc-client.ts"
import { statusColor, statusShortLabel } from "./theme.ts"

export interface SessionListProps {
  sessions: () => RpcSessionSummary[]
  loading: () => boolean
  error: () => string
  workspaceDir: () => string
  scope: () => "cwd" | "all"
  searchQuery: () => string
  searchFocused: () => boolean
  selectedIndex: () => number
  activeCascadeId: () => string | null
  cachedModelBySession: () => Record<string, string>
  width: () => number
  height: () => number
  focused: () => boolean
  onSelectIndex: (idx: number) => void
  onOpenSession: (session: RpcSessionSummary) => void
  onNewSession: () => void
  onDeleteSession: (session: RpcSessionSummary) => void
  onCopyAttach: (session: RpcSessionSummary) => void
  onToggleScope: () => void
  onSearchChange: (q: string) => void
  onSearchBlur: () => void
  onFocusSearch: () => void
  onRefresh: () => void
}

export function SessionList(props: SessionListProps) {
  const context = usePlugin()
  let searchRef: InputRenderable | undefined

  createEffect(() => {
    if (props.searchFocused()) {
      searchRef?.focus()
    } else {
      searchRef?.blur()
    }
  })

  createEffect(() => {
    const q = props.searchQuery()
    if (searchRef && searchRef.value !== q) {
      searchRef.value = q
    }
  })

  const maxVisibleRows = () => Math.max(3, Math.floor((props.height() - 9) / 2))
  const windowStart = () => {
    const total = props.sessions().length
    const limit = maxVisibleRows()
    const sel = props.selectedIndex()
    return Math.max(0, Math.min(sel - limit + 1, Math.max(0, total - limit)))
  }
  const visibleSessions = () => props.sessions().slice(windowStart(), windowStart() + maxVisibleRows())
  const innerWidth = () => Math.max(16, props.width() - 4)

  const rowSubtitle = (s: RpcSessionSummary) => {
    const ws = s.repoName || s.workspaceName || (s.paths[0] ? shortDirName(s.paths[0]) : "chat")
    const branch = s.currentBranch ? `:${s.currentBranch}` : ""
    const model = props.cachedModelBySession()[s.cascadeId]
    const parts = [
      `${ws}${branch}`,
      `${s.stepCount}s`,
      formatShortAge(s.lastModifiedTime),
      s.resolvedStatus === "ACTION" && s.actionKind ? s.actionKind : "",
      model ? truncate(model, 16) : "",
    ].filter(Boolean)
    return truncate(parts.join(" · "), innerWidth() - 2)
  }

  return (
    <box
      flexDirection="column"
      flexShrink={0}
      width={props.width()}
      height="100%"
      border
      borderColor={props.focused() ? context.theme.text.action.primary.base : context.theme.border.base}
      backgroundColor={context.theme.background.raised.base}
      paddingLeft={1}
      paddingRight={1}
    >
      {/* Header */}
      <box flexDirection="row" flexShrink={0} justifyContent="space-between" width="100%">
        <text fg={context.theme.text.action.primary.base}>
          {`mgy · ${truncate(shortDirName(props.workspaceDir()), Math.max(8, innerWidth() - 14))}`}
        </text>
        <text
          fg={context.theme.text.action.secondary.base}
          onMouseDown={() => props.onToggleScope()}
        >
          {props.scope() === "cwd" ? "[CWD]" : "[All]"}
        </text>
      </box>

      {/* Search */}
      <box
        flexDirection="row"
        flexShrink={0}
        width="100%"
        backgroundColor={context.theme.background.formfield.base}
        onMouseDown={() => props.onFocusSearch()}
      >
        <text fg={context.theme.text.faint}>{"/ "}</text>
        <input
          ref={(el) => {
            searchRef = el
          }}
          value={props.searchQuery()}
          focused={props.searchFocused()}
          placeholder="filter sessions…"
          width={Math.max(8, innerWidth() - 2)}
          backgroundColor={context.theme.background.formfield.base}
          focusedBackgroundColor={context.theme.background.formfield.focused}
          textColor={context.theme.text.formfield.base}
          focusedTextColor={context.theme.text.formfield.focused}
          placeholderColor={context.theme.text.faint}
          onInput={(val) => props.onSearchChange(val)}
          onSubmit={() => props.onSearchBlur()}
        />
      </box>

      {/* Quick actions row */}
      <box flexDirection="row" flexShrink={0} gap={1} width="100%">
        <text fg={context.theme.text.feedback.success.base} onMouseDown={() => props.onNewSession()}>
          {"[n] New"}
        </text>
        <text fg={context.theme.text.muted} onMouseDown={() => props.onToggleScope()}>
          {"[f] Scope"}
        </text>
        <text fg={context.theme.text.muted} onMouseDown={() => props.onRefresh()}>
          {"[r] Sync"}
        </text>
      </box>

      {/* Error / loading */}
      <Show when={props.error()}>
        <text fg={context.theme.text.feedback.error.base}>{truncate(props.error(), innerWidth())}</text>
      </Show>
      <Show when={props.loading() && props.sessions().length === 0}>
        <text fg={context.theme.text.muted}>Loading sessions…</text>
      </Show>
      <Show when={!props.loading() && props.sessions().length === 0 && !props.error()}>
        <box flexDirection="column" marginTop={1}>
          <text fg={context.theme.text.muted}>
            {props.scope() === "cwd" ? "No sessions in this folder." : "No sessions found."}
          </text>
          <text fg={context.theme.text.faint}>Press [n] new or [f] all.</text>
        </box>
      </Show>

      {/* Session rows */}
      <box flexDirection="column" flexGrow={1} minHeight={0} width="100%" marginTop={1}>
        <For each={visibleSessions()}>
          {(session, localIdx) => {
            const globalIdx = () => windowStart() + localIdx()
            const isSelected = () => globalIdx() === props.selectedIndex()
            const isActive = () => session.cascadeId === props.activeCascadeId()
            const bg = () =>
              isSelected()
                ? context.theme.background.raised.high
                : isActive()
                  ? context.theme.background.raised.max
                  : undefined
            const unreadDot = () => (session.isUnread ? "● " : "")
            const marker = () => (isActive() ? "▸ " : isSelected() ? "› " : "  ")
            const titleBudget = () => Math.max(8, innerWidth() - 8)
            return (
              <box
                flexDirection="column"
                width="100%"
                backgroundColor={bg()}
                onMouseDown={() => {
                  props.onSelectIndex(globalIdx())
                  props.onOpenSession(session)
                }}
              >
                <box flexDirection="row" justifyContent="space-between" width="100%">
                  <text fg={isActive() || isSelected() ? context.theme.text.base : context.theme.text.muted}>
                    {`${marker()}${unreadDot()}${truncate(session.title, titleBudget())}`}
                  </text>
                  <text fg={statusColor(session.resolvedStatus, context.theme)}>
                    {statusShortLabel(session.resolvedStatus)}
                  </text>
                </box>
                <text fg={context.theme.text.faint}>{`  ${rowSubtitle(session)}`}</text>
              </box>
            )
          }}
        </For>
      </box>

      {/* Footer count & actions */}
      <box flexDirection="column" flexShrink={0} width="100%">
        <Show when={props.sessions().length > maxVisibleRows()}>
          <text fg={context.theme.text.faint}>
            {`${windowStart() + 1}-${Math.min(props.sessions().length, windowStart() + maxVisibleRows())} / ${props.sessions().length}`}
          </text>
        </Show>
        <text fg={context.theme.text.faint}>
          {truncate("j/k nav · Enter open · d del · c copy", innerWidth())}
        </text>
      </box>
    </box>
  )
}
