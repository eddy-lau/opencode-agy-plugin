import { usePlugin } from "@opencode/plugin/tui"
import { Show, createEffect, createSignal, onCleanup, onMount } from "solid-js"
import type { RpcAutoApproveState, RpcGatewayStatus } from "../rpc.ts"
import { copyToClipboard } from "./clipboard.ts"
import { createTypedMgyRpc } from "./rpc-client.ts"

const SLOT_POLL_INTERVAL_MS = 20_000

const [sharedStatus, setSharedStatus] = createSignal<RpcGatewayStatus | null>(null)

let activeSubscribers = 0
let pollTimer: ReturnType<typeof setInterval> | null = null
let unsubscribeStatusEvent: (() => void) | null = null
let inflight = false

export function updateSharedGatewayStatus(next: RpcGatewayStatus) {
  setSharedStatus(next)
}

/**
 * Single ref-counted status watcher shared across all slot renders (sidebar + home footer).
 * Never spawns per-slot pollers.
 */
export function subscribeSharedGatewayStatus(context: ReturnType<typeof usePlugin>): () => void {
  activeSubscribers += 1
  const rpc = createTypedMgyRpc(context.client, () => context.location ?? context.data.location.default())

  const refresh = async () => {
    if (inflight) return
    inflight = true
    try {
      const st = await rpc.status()
      setSharedStatus(st)
    } catch {
      setSharedStatus((prev) =>
        prev
          ? { ...prev, connected: false, status: "offline", upstreamHealthy: false }
          : {
              connected: false,
              status: "offline",
              upstreamHealthy: false,
              summary: {
                runningCount: 0,
                actionCount: 0,
                unreadCount: 0,
                errorCount: 0,
                queuedCount: 0,
                totalActive: 0,
              },
            },
      )
    } finally {
      inflight = false
    }
  }

  if (activeSubscribers === 1) {
    void refresh()
    pollTimer = setInterval(() => void refresh(), SLOT_POLL_INTERVAL_MS)
    pollTimer.unref?.()
    unsubscribeStatusEvent = rpc.on("gateway.status", (event) => {
      const here = context.location?.directory
      if (here && event.location?.directory && event.location.directory !== here) return
      setSharedStatus(event.data)
    })
  }

  let released = false
  return () => {
    if (released) return
    released = true
    activeSubscribers = Math.max(0, activeSubscribers - 1)
    if (activeSubscribers === 0) {
      if (pollTimer) {
        clearInterval(pollTimer)
        pollTimer = null
      }
      if (unsubscribeStatusEvent) {
        unsubscribeStatusEvent()
        unsubscribeStatusEvent = null
      }
    }
  }
}

/**
 * Clickable `mgy:ask` / `mgy:auto` permission toggle rendered in OpenCode's native
 * `prompt.footer.status` slot ONLY when the active model is `mgy/*`.
 */
export function MgyPromptFooterSlot(props: {
  sessionID?: string
  mode: "normal" | "shell"
  showDetails: boolean
}) {
  const context = usePlugin()
  const rpc = createTypedMgyRpc(context.client, () => context.location ?? context.data.location.default())
  const [autoState, setAutoState] = createSignal<RpcAutoApproveState | null>(null)
  const [toggling, setToggling] = createSignal(false)

  const isMgyModel = () => context.ui.model.current()?.providerID === "mgy"

  const refreshAuto = async (sid?: string) => {
    try {
      const st = await rpc.autoApproveGet(sid ? { sessionID: sid } : {})
      setAutoState(st)
    } catch {}
  }

  createEffect(() => {
    const sid = props.sessionID
    if (!isMgyModel()) return
    void refreshAuto(sid)
  })

  onMount(() => {
    const unsub = rpc.on("autoApprove.updated", (event) => {
      const here = context.location?.directory
      if (here && event.location?.directory && event.location.directory !== here) return
      const payload = event.data
      const sid = props.sessionID
      if (!payload.sessionID || !sid || payload.sessionID === sid) {
        void refreshAuto(sid)
      }
    })
    onCleanup(unsub)
  })

  const toggle = async () => {
    if (toggling()) return
    setToggling(true)
    try {
      const sid = props.sessionID
      const currentEffective = Boolean(autoState()?.effective)
      const next = await rpc.autoApproveSet({
        ...(sid ? { sessionID: sid } : {}),
        enabled: !currentEffective,
        scope: sid ? "session" : "global",
      })
      setAutoState(next)
      context.ui.toast.show({
        title: "Multigravity permissions",
        message: next.effective
          ? `Auto-approve ON (${sid ? "this session" : "global"})`
          : `Auto-approve OFF (${sid ? "this session" : "global"})`,
        variant: next.effective ? "warning" : "info",
        duration: 2500,
      })
    } catch (err) {
      context.ui.toast.show({
        title: "Multigravity",
        message: `Failed to toggle auto-approve: ${err instanceof Error ? err.message : String(err)}`,
        variant: "error",
      })
    } finally {
      setToggling(false)
    }
  }

  const label = () => (autoState()?.effective ? "mgy:auto" : "mgy:ask")
  const fg = () =>
    autoState()?.effective
      ? context.theme.text.feedback.warning.base
      : context.theme.text.muted

  return (
    <Show when={isMgyModel()}>
      <box flexShrink={0} onMouseDown={() => void toggle()}>
        <text fg={fg()} wrapMode="none">{` · ${label()}`}</text>
      </box>
    </Show>
  )
}

export function MgySidebarSlot(props: { sessionID?: string }) {
  const context = usePlugin()
  const rpc = createTypedMgyRpc(context.client, () => context.location ?? context.data.location.default())
  const [autoState, setAutoState] = createSignal<RpcAutoApproveState | null>(null)

  const refreshAuto = async (sid?: string) => {
    try {
      const st = await rpc.autoApproveGet(sid ? { sessionID: sid } : {})
      setAutoState(st)
    } catch {}
  }

  onMount(() => {
    const release = subscribeSharedGatewayStatus(context)
    const unsubAuto = rpc.on("autoApprove.updated", (event) => {
      const here = context.location?.directory
      if (here && event.location?.directory && event.location.directory !== here) return
      const payload = event.data
      const sid = props.sessionID
      if (!payload.sessionID || !sid || payload.sessionID === sid) {
        void refreshAuto(sid)
      }
    })
    onCleanup(() => {
      release()
      unsubAuto()
    })
  })

  createEffect(() => {
    const sid = props.sessionID
    // Re-query when sessionID changes or when active model switches to/from mgy.
    void context.ui.model.current()?.providerID
    void refreshAuto(sid)
  })

  const isMgyActive = () =>
    context.ui.model.current()?.providerID === "mgy" || Boolean(autoState()?.cascadeId)

  const stateColor = () => {
    const st = sharedStatus()
    if (!st) return context.theme.text.muted
    if (!st.connected) return context.theme.text.feedback.error.base
    if (!st.upstreamHealthy) return context.theme.text.feedback.warning.base
    if (st.summary.actionCount > 0) return context.theme.text.feedback.info.base
    if (st.summary.runningCount > 0) return context.theme.text.feedback.warning.base
    return context.theme.text.feedback.success.base
  }

  const label = () => {
    const st = sharedStatus()
    if (!st) return "mgy: checking…"
    if (!st.connected) return "mgy: offline"
    if (!st.upstreamHealthy) return "mgy: upstream disconnected"
    const parts: string[] = [`${st.summary.totalActive} sessions`]
    if (st.summary.runningCount > 0) parts.push(`${st.summary.runningCount} running`)
    if (st.summary.actionCount > 0) parts.push(`${st.summary.actionCount} action`)
    if (st.summary.errorCount > 0) parts.push(`${st.summary.errorCount} err`)
    return `mgy: ${parts.join(" · ")}`
  }

  const toggleAuto = async () => {
    const sid = props.sessionID
    const nextEnabled = !Boolean(autoState()?.effective)
    try {
      const next = await rpc.autoApproveSet({
        ...(sid ? { sessionID: sid } : {}),
        enabled: nextEnabled,
        scope: sid ? "session" : "global",
      })
      setAutoState(next)
      context.ui.toast.show({
        title: "Multigravity permissions",
        message: next.effective ? "Auto-approve ON (this session)" : "Auto-approve OFF (this session)",
        variant: next.effective ? "warning" : "info",
        duration: 2500,
      })
    } catch {}
  }

  const copyAttachCmd = async () => {
    const cid = autoState()?.cascadeId
    if (!cid) return
    const cmd = `mgy-cli --attach ${cid}`
    const ok = await copyToClipboard(cmd)
    context.ui.toast.show({
      title: "Multigravity",
      message: ok ? `Copied: ${cmd}` : cmd,
      variant: ok ? "success" : "info",
      duration: 2500,
    })
  }

  return (
    <box flexDirection="column" paddingLeft={1} paddingRight={1} marginTop={1}>
      <box onMouseDown={() => context.keymap.dispatch("mgy.open")}>
        <text fg={stateColor()}>{label()}</text>
      </box>
      <Show
        when={isMgyActive()}
        fallback={
          <box onMouseDown={() => context.keymap.dispatch("mgy.open")}>
            <text fg={context.theme.text.faint}>/mgy to attach · /mgy-board</text>
          </box>
        }
      >
        <Show when={autoState()?.cascadeId}>
          {(cid) => (
            <box onMouseDown={() => void copyAttachCmd()}>
              <text fg={context.theme.text.muted}>{`cascade ${cid().slice(0, 8)} (click to copy)`}</text>
            </box>
          )}
        </Show>
        <box onMouseDown={() => void toggleAuto()}>
          <text
            fg={
              autoState()?.effective
                ? context.theme.text.feedback.warning.base
                : context.theme.text.faint
            }
          >
            {autoState()?.effective ? "auto-approve: ON (click to ask)" : "auto-approve: off (click to enable)"}
          </text>
        </box>
        <box onMouseDown={() => context.ui.router.navigate({ type: "plugin", name: "mgy-board" })}>
          <text fg={context.theme.text.faint}>open /mgy-board</text>
        </box>
        <box onMouseDown={() => context.keymap.dispatch("mgy.traffic")}>
          <text fg={context.theme.text.faint}>open /mgy-traffic</text>
        </box>
      </Show>
    </box>
  )
}

export function MgyHomeFooterSlot() {
  const context = usePlugin()
  onMount(() => {
    const release = subscribeSharedGatewayStatus(context)
    onCleanup(release)
  })

  const summaryText = () => {
    const st = sharedStatus()
    if (!st) return ""
    if (!st.connected) return "mgy:off"
    if (!st.upstreamHealthy) return "mgy:warn"
    const tags: string[] = []
    if (st.summary.runningCount > 0) tags.push(`${st.summary.runningCount} run`)
    if (st.summary.actionCount > 0) tags.push(`${st.summary.actionCount} act`)
    return tags.length > 0 ? `mgy:${tags.join("/")}` : `mgy:${st.summary.totalActive}`
  }

  const fg = () => {
    const st = sharedStatus()
    if (!st || !st.connected) return context.theme.text.faint
    if (!st.upstreamHealthy) return context.theme.text.feedback.warning.base
    if (st.summary.actionCount > 0) return context.theme.text.feedback.info.base
    if (st.summary.runningCount > 0) return context.theme.text.feedback.warning.base
    return context.theme.text.muted
  }

  return (
    <Show when={summaryText()}>
      <box flexShrink={0} onMouseDown={() => context.keymap.dispatch("mgy.open")}>
        <text fg={fg()} wrapMode="none">{` · ${summaryText()}`}</text>
      </box>
    </Show>
  )
}
