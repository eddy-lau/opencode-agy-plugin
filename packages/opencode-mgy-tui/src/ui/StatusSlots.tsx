import { usePlugin } from "@opencode/plugin/tui"
import { Show, createSignal, onCleanup, onMount } from "solid-js"
import type { RpcGatewayStatus } from "../rpc.ts"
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
            }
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

export function MgySidebarSlot() {
  const context = usePlugin()
  onMount(() => {
    const release = subscribeSharedGatewayStatus(context)
    onCleanup(release)
  })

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

  return (
    <box
      flexDirection="column"
      paddingLeft={1}
      paddingRight={1}
      marginTop={1}
      onMouseDown={() => context.ui.router.navigate({ type: "plugin", name: "mgy" })}
    >
      <text fg={stateColor()}>{label()}</text>
      <text fg={context.theme.text.faint}>/mgy to open</text>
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
      <text fg={fg()}>{` · ${summaryText()}`}</text>
    </Show>
  )
}
