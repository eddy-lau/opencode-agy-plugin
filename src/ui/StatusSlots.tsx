import { usePlugin } from "@opencode/plugin/tui"
import { Show, createEffect, createSignal, onCleanup, onMount } from "solid-js"
import { formatRpcError, type RpcGatewayStatus, type RpcSessionBindingState } from "../rpc.ts"
import { copyToClipboard } from "./clipboard.ts"
import { createTypedAgyRpc } from "./rpc-client.ts"

const SLOT_POLL_INTERVAL_MS = 20_000

const [sharedStatus, setSharedStatus] = createSignal<RpcGatewayStatus | null>(null)

let activeSubscribers = 0
let pollTimer: ReturnType<typeof setInterval> | null = null
let unsubscribeStatusEvent: (() => void) | null = null
let inflight = false

export function getSharedGatewayStatus(): RpcGatewayStatus | null {
  return sharedStatus()
}

export function updateSharedGatewayStatus(next: RpcGatewayStatus) {
  setSharedStatus(next)
}

/**
 * Single ref-counted status watcher shared across all slot renders (sidebar + home footer).
 * Never spawns per-slot pollers.
 */
export function subscribeSharedGatewayStatus(context: ReturnType<typeof usePlugin>): () => void {
  activeSubscribers += 1
  const rpc = createTypedAgyRpc(context.client, () => context.location ?? context.data.location.default())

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
 * Read-only Antigravity cascade indicator rendered in OpenCode's native
 * `prompt.footer.status` slot ONLY when the active model is `agy/*`.
 * Clicking opens the `/agy-traffic` raw traffic inspector pane.
 */
export function AgyPromptFooterSlot(props: {
  sessionID?: string
  mode: "normal" | "shell"
  showDetails: boolean
}) {
  const context = usePlugin()
  const rpc = createTypedAgyRpc(context.client, () => context.location ?? context.data.location.default())
  const [binding, setBinding] = createSignal<RpcSessionBindingState | null>(null)

  const isAgyModel = () => context.ui.model.current()?.providerID === "agy"

  const refreshBinding = async (sid?: string) => {
    try {
      const st = await rpc.sessionBindingGet(sid ? { sessionID: sid } : {})
      setBinding(st)
    } catch {}
  }

  createEffect(() => {
    const sid = props.sessionID
    if (!isAgyModel()) return
    void refreshBinding(sid)
  })

  onMount(() => {
    const release = subscribeSharedGatewayStatus(context)
    const unsub = rpc.on("session.bound", (event) => {
      const here = context.location?.directory
      if (here && event.location?.directory && event.location.directory !== here) return
      const payload = event.data
      if (typeof payload.skipPermissions === "boolean") {
        setBinding((prev) => (prev ? { ...prev, skipPermissions: payload.skipPermissions } : prev))
      }
      const sid = props.sessionID
      if (!payload.sessionID || !sid || payload.sessionID === sid) {
        void refreshBinding(sid)
      }
    })
    onCleanup(() => {
      release()
      unsub()
    })
  })

  const skipPermissions = () => Boolean(binding()?.skipPermissions ?? sharedStatus()?.skipPermissions)

  const label = () => {
    const cid = binding()?.cascadeId
    const base = cid ? `agy:${cid.slice(0, 8)}` : "agy"
    return skipPermissions() ? `${base} [skip-perms]` : base
  }

  const fg = () => (skipPermissions() ? context.theme.text.feedback.warning.base : context.theme.text.muted)

  return (
    <Show when={isAgyModel()}>
      <box flexShrink={0} onMouseDown={() => context.keymap.dispatch("agy.traffic")}>
        <text fg={fg()} wrapMode="none">{` · ${label()}`}</text>
      </box>
    </Show>
  )
}

export function AgySidebarSlot(props: { sessionID?: string; onRestorePermissions?: () => void }) {
  const context = usePlugin()
  const rpc = createTypedAgyRpc(context.client, () => context.location ?? context.data.location.default())
  const [binding, setBinding] = createSignal<RpcSessionBindingState | null>(null)

  const refreshBinding = async (sid?: string) => {
    try {
      const st = await rpc.sessionBindingGet(sid ? { sessionID: sid } : {})
      setBinding(st)
    } catch {}
  }

  onMount(() => {
    const release = subscribeSharedGatewayStatus(context)
    const unsubBound = rpc.on("session.bound", (event) => {
      const here = context.location?.directory
      if (here && event.location?.directory && event.location.directory !== here) return
      const payload = event.data
      if (typeof payload.skipPermissions === "boolean") {
        setBinding((prev) => (prev ? { ...prev, skipPermissions: payload.skipPermissions } : prev))
      }
      const sid = props.sessionID
      if (!payload.sessionID || !sid || payload.sessionID === sid) {
        void refreshBinding(sid)
      }
    })
    onCleanup(() => {
      release()
      unsubBound()
    })
  })

  createEffect(() => {
    const sid = props.sessionID
    // Re-query when sessionID changes or when active model switches to/from agy.
    void context.ui.model.current()?.providerID
    void refreshBinding(sid)
  })

  const isAgyActive = () =>
    context.ui.model.current()?.providerID === "agy" || Boolean(binding()?.cascadeId)

  const skipPermissions = () => Boolean(binding()?.skipPermissions ?? sharedStatus()?.skipPermissions)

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
    if (!st) return "agy: checking…"
    if (!st.connected) return "agy: offline"
    if (!st.upstreamHealthy) return "agy: upstream disconnected"
    const parts: string[] = [`${st.summary.totalActive} sessions`]
    if (st.summary.runningCount > 0) parts.push(`${st.summary.runningCount} running`)
    if (st.summary.actionCount > 0) parts.push(`${st.summary.actionCount} action`)
    if (st.summary.errorCount > 0) parts.push(`${st.summary.errorCount} err`)
    return `agy: ${parts.join(" · ")}`
  }

  const restorePermissions = async () => {
    if (props.onRestorePermissions) {
      props.onRestorePermissions()
      return
    }
    try {
      const res = await rpc.skipPermissionsSet({ enabled: false })
      context.ui.toast.show({
        title: "Antigravity",
        message: res.restarted
          ? "Normal agy acp permissions restored"
          : "Already using normal interactive permissions",
        variant: "info",
        duration: 2800,
      })
    } catch (err) {
      context.ui.toast.show({
        title: "Antigravity",
        message: formatRpcError(err),
        variant: "error",
      })
    }
  }

  const copyAttachCmd = async () => {
    const cid = binding()?.cascadeId
    if (!cid) return
    const cmd = skipPermissions()
      ? `agy --dangerously-skip-permissions --resume ${cid}`
      : `agy --resume ${cid}`
    const ok = await copyToClipboard(cmd)
    context.ui.toast.show({
      title: "Antigravity",
      message: ok ? `Copied: ${cmd}` : cmd,
      variant: ok ? "success" : "info",
      duration: 2500,
    })
  }

  const activeMode = () => {
    const cur = context.ui.model.current()
    if (cur?.providerID === "agy") {
      const sid = props.sessionID
      const agent = sid ? (context.data.session.get(sid)?.agent || "").toLowerCase() : ""
      if (agent === "plan" || agent === "agy-plan") return "plan"
      if (cur.variant === "accept-edits" || cur.variant === "auto") return cur.variant
      return "default"
    }
    return binding()?.mode || "default"
  }

  return (
    <box flexDirection="column" paddingLeft={1} paddingRight={1} marginTop={1}>
      <box onMouseDown={() => context.keymap.dispatch("agy.open")}>
        <text fg={stateColor()}>{label()}</text>
      </box>
      <Show when={skipPermissions()}>
        <box onMouseDown={() => void restorePermissions()}>
          <text fg={context.theme.text.feedback.warning.base}>⚠ skip-perms (click to restore)</text>
        </box>
      </Show>
      <Show
        when={isAgyActive()}
        fallback={
          <box onMouseDown={() => context.keymap.dispatch("agy.open")}>
            <text fg={context.theme.text.faint}>/agy to attach</text>
          </box>
        }
      >
        <Show when={binding()?.cascadeId}>
          {(cid) => (
            <box onMouseDown={() => void copyAttachCmd()}>
              <text fg={context.theme.text.muted}>{`session ${cid().slice(0, 8)} (click to copy)`}</text>
            </box>
          )}
        </Show>
        <box onMouseDown={() => context.keymap.dispatch("agy.mode")}>
          <text fg={activeMode() === "plan" ? context.theme.text.feedback.info.base : context.theme.text.faint}>
            {`mode: ${activeMode()} (/agy-mode)`}
          </text>
        </box>
        <box onMouseDown={() => context.keymap.dispatch("agy.traffic")}>
          <text fg={context.theme.text.faint}>open /agy-traffic</text>
        </box>
      </Show>
    </box>
  )
}

export function AgyHomeFooterSlot() {
  const context = usePlugin()
  onMount(() => {
    const release = subscribeSharedGatewayStatus(context)
    onCleanup(release)
  })

  const summaryText = () => {
    const st = sharedStatus()
    if (!st) return ""
    if (!st.connected) return "agy:off"
    if (!st.upstreamHealthy) return "agy:warn"
    const tags: string[] = []
    if (st.summary.runningCount > 0) tags.push(`${st.summary.runningCount} run`)
    if (st.summary.actionCount > 0) tags.push(`${st.summary.actionCount} act`)
    const base = tags.length > 0 ? `agy:${tags.join("/")}` : `agy:${st.summary.totalActive}`
    return st.skipPermissions ? `${base} [skip-perms]` : base
  }

  const fg = () => {
    const st = sharedStatus()
    if (!st || !st.connected) return context.theme.text.faint
    if (!st.upstreamHealthy || st.skipPermissions) return context.theme.text.feedback.warning.base
    if (st.summary.actionCount > 0) return context.theme.text.feedback.info.base
    if (st.summary.runningCount > 0) return context.theme.text.feedback.warning.base
    return context.theme.text.muted
  }

  return (
    <Show when={summaryText()}>
      <box flexShrink={0} onMouseDown={() => context.keymap.dispatch("agy.open")}>
        <text fg={fg()} wrapMode="none">{` · ${summaryText()}`}</text>
      </box>
    </Show>
  )
}
