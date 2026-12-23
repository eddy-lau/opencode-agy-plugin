import { usePlugin } from "@opencode/plugin/tui"
import type { PanelInput } from "@opencode/plugin/tui/context"
import type { ScrollBoxRenderable } from "@opentui/core"
import { For, Show, createEffect, createMemo, createSignal, onCleanup, onMount } from "solid-js"
import { formatRpcError, type RpcTrafficEntry } from "../rpc.ts"
import { copyToClipboard } from "./clipboard.ts"
import { createTypedAgyRpc, truncate } from "./rpc-client.ts"

const SUBSCRIBE_HEARTBEAT_MS = 25_000
const MAX_CLIENT_ENTRIES = 300
const WIDE_PANEL_BREAKPOINT = 100

export type TrafficScope = "session" | "all"
export type TrafficLayerFilter = "all" | "acp" | "aisdk"

export interface TrafficPanePreset {
  scope?: TrafficScope
  layer?: TrafficLayerFilter
  includeNoise?: boolean
  version: number
}

export interface TrafficPaneProps {
  panel: PanelInput
  preset: () => TrafficPanePreset
}

function formatClock(iso: string): string {
  const d = new Date(iso)
  if (Number.isNaN(d.getTime())) return iso.slice(11, 19) || "--:--:--"
  const hh = String(d.getHours()).padStart(2, "0")
  const mm = String(d.getMinutes()).padStart(2, "0")
  const ss = String(d.getSeconds()).padStart(2, "0")
  return `${hh}:${mm}:${ss}`
}

function formatBytes(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes < 0) return "0B"
  if (bytes >= 1_048_576) return `${(bytes / 1_048_576).toFixed(1)}MB`
  if (bytes >= 1024) return `${(bytes / 1024).toFixed(1)}KB`
  return `${bytes}B`
}

export function directionBadge(entry: Pick<RpcTrafficEntry, "layer" | "direction">): string {
  if (entry.layer === "acp") {
    if (entry.direction === "out") return "aisdk → acp"
    if (entry.direction === "in") return "aisdk ← acp"
    return "aisdk • acp"
  }
  if (entry.direction === "in") return "oc → aisdk "
  if (entry.direction === "out") return "oc ← aisdk "
  return "oc • aisdk "
}

function formatRawPayload(payload: string, pretty: boolean): string {
  if (!payload) return "(empty payload)"
  try {
    const parsed = JSON.parse(payload)
    return pretty ? JSON.stringify(parsed, null, 2) : JSON.stringify(parsed)
  } catch {
    return payload
  }
}

export function TrafficPane(props: TrafficPaneProps) {
  const context = usePlugin()
  const rpc = createTypedAgyRpc(context.client, () => context.location ?? context.data.location.default())
  const clientId = `agy-traffic-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`

  const [scope, setScope] = createSignal<TrafficScope>("session")
  const [layer, setLayer] = createSignal<TrafficLayerFilter>("all")
  const [includeNoise, setIncludeNoise] = createSignal(false)
  const [prettyJson, setPrettyJson] = createSignal(true)
  const [showHeaders, setShowHeaders] = createSignal(false)
  const [autoFollow, setAutoFollow] = createSignal(true)
  const [subFocus, setSubFocus] = createSignal<"list" | "raw">("list")

  const [entries, setEntries] = createSignal<RpcTrafficEntry[]>([])
  const [boundCascadeId, setBoundCascadeId] = createSignal("")
  const [totalBuffered, setTotalBuffered] = createSignal(0)
  const [selectedSeq, setSelectedSeq] = createSignal<number | null>(null)
  const [loading, setLoading] = createSignal(false)
  const [error, setError] = createSignal("")

  let listScrollRef: ScrollBoxRenderable | undefined
  let rawScrollRef: ScrollBoxRenderable | undefined
  let lastAppliedPresetVersion = -1
  let loadSeq = 0

  const isWide = () => props.panel.width >= WIDE_PANEL_BREAKPOINT
  const listWidth = () =>
    isWide() ? Math.min(60, Math.max(40, Math.floor(props.panel.width * 0.42))) : props.panel.width

  const selectedEntry = createMemo<RpcTrafficEntry | undefined>(() => {
    const list = entries()
    if (list.length === 0) return undefined
    const target = selectedSeq()
    if (target !== null) {
      const found = list.find((e) => e.seq === target)
      if (found) return found
    }
    return list[list.length - 1]
  })

  const selectedIndex = createMemo<number>(() => {
    const list = entries()
    const current = selectedEntry()
    if (!current) return -1
    return list.findIndex((e) => e.seq === current.seq)
  })

  const formattedPayload = createMemo<string>(() => {
    const cur = selectedEntry()
    if (!cur) return ""
    return formatRawPayload(cur.payload, prettyJson())
  })

  const matchesCurrentFilter = (entry: RpcTrafficEntry): boolean => {
    if (!includeNoise() && entry.isNoise) return false
    const activeLayer = layer()
    if (activeLayer !== "all" && entry.layer !== activeLayer) return false
    if (scope() === "session") {
      const sid = props.panel.sessionID
      const cid = boundCascadeId()
      const matchSession = Boolean(sid && entry.sessionID === sid)
      const matchCascade = Boolean(cid && entry.cascadeId === cid)
      if (!matchSession && !matchCascade) return false
    }
    return true
  }

  const entryColor = (entry: RpcTrafficEntry) => {
    if (entry.isError) return context.theme.text.feedback.error.base
    if (entry.isNoise) return context.theme.text.faint
    if (entry.layer === "acp") {
      if (entry.direction === "out") return context.theme.text.action.primary.base
      if (entry.direction === "in") return context.theme.text.feedback.success.base
      return context.theme.text.muted
    }
    if (entry.direction === "in") return context.theme.text.feedback.warning.base
    if (entry.direction === "out") return context.theme.text.feedback.info.base
    return context.theme.text.muted
  }

  const scrollListToBottom = () => {
    queueMicrotask(() => {
      listScrollRef?.scrollBy(Number.MAX_SAFE_INTEGER)
    })
  }

  const loadEntries = async () => {
    const ticket = ++loadSeq
    setLoading(true)
    setError("")
    try {
      const currentScope = scope()
      const sid = props.panel.sessionID
      const res = await rpc.trafficList({
        ...(currentScope === "session" && sid ? { sessionID: sid } : {}),
        includeNoise: includeNoise(),
        layer: layer(),
        limit: MAX_CLIENT_ENTRIES,
      })
      if (ticket !== loadSeq) return
      if (currentScope === "session") {
        setBoundCascadeId(res.boundCascadeId ?? "")
      }
      setTotalBuffered(res.totalBuffered)
      setEntries(res.entries)
      if (res.entries.length === 0) {
        setSelectedSeq(null)
      } else if (autoFollow()) {
        setSelectedSeq(res.entries[res.entries.length - 1]!.seq)
        scrollListToBottom()
      } else {
        const cur = selectedSeq()
        if (cur === null || !res.entries.some((e) => e.seq === cur)) {
          setSelectedSeq(res.entries[res.entries.length - 1]!.seq)
        }
      }
    } catch (err) {
      if (ticket !== loadSeq) return
      setError(formatRpcError(err))
    } finally {
      if (ticket === loadSeq) setLoading(false)
    }
  }

  // Apply presets from `/agy-traffic <args>` when opened or re-invoked with flags.
  createEffect(() => {
    const p = props.preset()
    if (p.version === lastAppliedPresetVersion) return
    lastAppliedPresetVersion = p.version
    if (p.scope) setScope(p.scope)
    if (p.layer) setLayer(p.layer)
    if (typeof p.includeNoise === "boolean") setIncludeNoise(p.includeNoise)
  })

  // Reload whenever sessionID, scope, layer, or noise filter changes.
  createEffect(() => {
    void props.panel.sessionID
    void scope()
    void layer()
    void includeNoise()
    void loadEntries()
  })

  const moveSelection = (delta: number) => {
    const list = entries()
    if (list.length === 0) return
    const curIdx = selectedIndex()
    const base = curIdx < 0 ? list.length - 1 : curIdx
    const nextIdx = Math.max(0, Math.min(list.length - 1, base + delta))
    const next = list[nextIdx]
    if (!next) return
    setSelectedSeq(next.seq)
    setAutoFollow(nextIdx === list.length - 1)
    rawScrollRef?.scrollTo(0)
  }

  const jumpLatest = () => {
    const list = entries()
    setAutoFollow(true)
    if (list.length > 0) {
      setSelectedSeq(list[list.length - 1]!.seq)
      rawScrollRef?.scrollTo(0)
    }
    scrollListToBottom()
  }

  const handleClear = async () => {
    try {
      const sid = props.panel.sessionID
      const isSession = scope() === "session"
      await rpc.trafficClear(isSession && sid ? { sessionID: sid } : {})
      setEntries([])
      setSelectedSeq(null)
      context.ui.toast.show({
        title: "Antigravity traffic",
        message: isSession ? "Cleared session traffic" : "Cleared all buffered traffic",
        variant: "info",
        duration: 2000,
      })
    } catch (err) {
      context.ui.toast.show({
        title: "Antigravity traffic",
        message: formatRpcError(err),
        variant: "error",
      })
    }
  }

  const handleCopy = async () => {
    const cur = selectedEntry()
    if (!cur) return
    const text = formatRawPayload(cur.payload, prettyJson())
    const ok = await copyToClipboard(text)
    context.ui.toast.show({
      title: "Antigravity traffic",
      message: ok ? `Copied #${cur.seq} raw payload (${formatBytes(cur.bytes)})` : "Clipboard copy failed",
      variant: ok ? "success" : "warning",
      duration: 2200,
    })
  }

  const cycleLayer = () => {
    setLayer((cur) => (cur === "all" ? "acp" : cur === "acp" ? "aisdk" : "all"))
  }

  onMount(() => {
    void rpc.trafficSubscribe({ clientId }).catch(() => {})
    const hb = setInterval(() => {
      void rpc.trafficSubscribe({ clientId }).catch(() => {})
    }, SUBSCRIBE_HEARTBEAT_MS)
    hb.unref?.()

    const unsubEntry = rpc.on("traffic.entry", (event) => {
      const here = context.location?.directory
      if (here && event.location?.directory && event.location.directory !== here) return
      const incoming = event.data?.entry
      if (!incoming) return

      // Learn newly bound cascadeId on turn 1 immediately.
      if (incoming.sessionID && incoming.sessionID === props.panel.sessionID && incoming.cascadeId) {
        if (boundCascadeId() !== incoming.cascadeId) {
          setBoundCascadeId(incoming.cascadeId)
        }
      }

      setTotalBuffered((n) => Math.min(MAX_CLIENT_ENTRIES, n + 1))

      if (!matchesCurrentFilter(incoming)) return

      setEntries((prev) => {
        if (prev.some((e) => e.seq === incoming.seq)) return prev
        const next = [...prev, incoming]
        return next.length > MAX_CLIENT_ENTRIES ? next.slice(next.length - MAX_CLIENT_ENTRIES) : next
      })

      if (autoFollow()) {
        setSelectedSeq(incoming.seq)
        rawScrollRef?.scrollTo(0)
        scrollListToBottom()
      }
    })

    const unsubCleared = rpc.on("traffic.cleared", (event) => {
      const here = context.location?.directory
      if (here && event.location?.directory && event.location.directory !== here) return
      const payload = event.data || {}
      const sid = props.panel.sessionID
      const cid = boundCascadeId()
      if (
        !payload.sessionID &&
        !payload.cascadeId
      ) {
        setEntries([])
        setSelectedSeq(null)
        setTotalBuffered(0)
        return
      }
      if (
        scope() === "all" ||
        (payload.sessionID && payload.sessionID === sid) ||
        (payload.cascadeId && payload.cascadeId === cid)
      ) {
        void loadEntries()
      }
    })

    const unsubBound = rpc.on("session.bound", (event) => {
      const here = context.location?.directory
      if (here && event.location?.directory && event.location.directory !== here) return
      const data = event.data
      if (data.sessionID === props.panel.sessionID && data.cascadeId && data.cascadeId !== boundCascadeId()) {
        setBoundCascadeId(data.cascadeId)
        if (scope() === "session") void loadEntries()
      }
    })

    onCleanup(() => {
      clearInterval(hb)
      unsubEntry()
      unsubCleared()
      unsubBound()
      void rpc.trafficUnsubscribe({ clientId }).catch(() => {})
    })
  })

  // Focused-only keymap layer: never steals keys while typing in OpenCode's session prompt.
  context.keymap.layer(() => ({
    mode: "global",
    priority: 25,
    enabled: () => props.panel.focused,
    commands: [
      {
        id: "agy.traffic.down",
        bind: "j",
        run: () => {
          if (subFocus() === "raw") rawScrollRef?.scrollBy(4)
          else moveSelection(1)
        },
      },
      {
        id: "agy.traffic.down.arrow",
        bind: "down",
        run: () => {
          if (subFocus() === "raw") rawScrollRef?.scrollBy(4)
          else moveSelection(1)
        },
      },
      {
        id: "agy.traffic.up",
        bind: "k",
        run: () => {
          if (subFocus() === "raw") rawScrollRef?.scrollBy(-4)
          else moveSelection(-1)
        },
      },
      {
        id: "agy.traffic.up.arrow",
        bind: "up",
        run: () => {
          if (subFocus() === "raw") rawScrollRef?.scrollBy(-4)
          else moveSelection(-1)
        },
      },
      {
        id: "agy.traffic.raw.down",
        bind: "shift+j",
        run: () => rawScrollRef?.scrollBy(8),
      },
      {
        id: "agy.traffic.raw.up",
        bind: "shift+k",
        run: () => rawScrollRef?.scrollBy(-8),
      },
      {
        id: "agy.traffic.pgdn",
        bind: "pagedown",
        run: () => {
          if (subFocus() === "list") listScrollRef?.scrollBy(1, "viewport")
          else rawScrollRef?.scrollBy(1, "viewport")
        },
      },
      {
        id: "agy.traffic.pgup",
        bind: "pageup",
        run: () => {
          if (subFocus() === "list") listScrollRef?.scrollBy(-1, "viewport")
          else rawScrollRef?.scrollBy(-1, "viewport")
        },
      },
      {
        id: "agy.traffic.top",
        bind: "g",
        run: () => {
          if (subFocus() === "raw") {
            rawScrollRef?.scrollTo(0)
          } else {
            const list = entries()
            if (list.length > 0) {
              setAutoFollow(false)
              setSelectedSeq(list[0]!.seq)
              listScrollRef?.scrollTo(0)
              rawScrollRef?.scrollTo(0)
            }
          }
        },
      },
      {
        id: "agy.traffic.bottom",
        bind: "shift+g",
        run: () => {
          if (subFocus() === "raw") {
            rawScrollRef?.scrollBy(Number.MAX_SAFE_INTEGER)
          } else {
            jumpLatest()
          }
        },
      },
      {
        id: "agy.traffic.switch-pane",
        bind: "tab",
        run: () => setSubFocus((z) => (z === "list" ? "raw" : "list")),
      },
      {
        id: "agy.traffic.scope",
        bind: "a",
        run: () => setScope((s) => (s === "session" ? "all" : "session")),
      },
      {
        id: "agy.traffic.layer",
        bind: "l",
        run: () => cycleLayer(),
      },
      {
        id: "agy.traffic.noise",
        bind: "n",
        run: () => setIncludeNoise((v) => !v),
      },
      {
        id: "agy.traffic.format",
        bind: "r",
        run: () => setPrettyJson((v) => !v),
      },
      {
        id: "agy.traffic.headers",
        bind: "h",
        run: () => setShowHeaders((v) => !v),
      },
      {
        id: "agy.traffic.copy",
        bind: "y",
        run: () => void handleCopy(),
      },
      {
        id: "agy.traffic.clear",
        bind: "c",
        run: () => void handleClear(),
      },
      {
        id: "agy.traffic.fullscreen",
        bind: "f",
        run: () => props.panel.toggleFullscreen(),
      },
      {
        id: "agy.traffic.close",
        bind: "escape",
        run: () => props.panel.close(),
      },
    ],
  }))

  const headerTitle = () => {
    if (scope() === "all") return "agy traffic · all"
    const cid = boundCascadeId()
    return cid ? `agy traffic · ${cid.slice(0, 8)}` : "agy traffic · session"
  }

  const rawMetaLine = () => {
    const cur = selectedEntry()
    if (!cur) return ""
    const parts: string[] = [`#${cur.seq}`, directionBadge(cur).trim(), cur.kind]
    if (cur.method) parts.push(cur.method)
    parts.push(cur.target)
    if (typeof cur.status === "number") parts.push(`${cur.status}`)
    if (typeof cur.durationMs === "number") parts.push(`${cur.durationMs}ms`)
    parts.push(formatBytes(cur.bytes))
    if (cur.truncated) parts.push("TRUNCATED")
    return parts.join(" · ")
  }

  const rawIdLine = () => {
    const cur = selectedEntry()
    if (!cur) return ""
    const parts: string[] = [formatClock(cur.timestamp)]
    if (cur.cascadeId) parts.push(`cas:${cur.cascadeId.slice(0, 8)}`)
    if (cur.sessionID) parts.push(`ses:${cur.sessionID.slice(0, 12)}`)
    if (cur.isNoise) parts.push("noise")
    return parts.join(" · ")
  }

  const headerEntries = createMemo<Array<[string, string]>>(() => {
    const cur = selectedEntry()
    if (!cur?.headers) return []
    return Object.entries(cur.headers)
  })

  return (
    <box
      flexDirection="column"
      width="100%"
      height="100%"
      backgroundColor={context.theme.background.base}
      onMouseDown={() => props.panel.focus()}
    >
      {/* Top bar: title + live state + filter toggles */}
      <box
        flexDirection="column"
        flexShrink={0}
        width="100%"
        paddingLeft={1}
        paddingRight={1}
        backgroundColor={context.theme.background.raised.base}
        border
        borderColor={props.panel.focused ? context.theme.text.action.primary.base : context.theme.border.base}
      >
        <box flexDirection="row" justifyContent="space-between" width="100%">
          <text fg={context.theme.text.base} wrapMode="none">
            {truncate(headerTitle(), Math.max(16, props.panel.width - 20))}
          </text>
          <box flexDirection="row" gap={1} flexShrink={0}>
            <text
              fg={
                autoFollow()
                  ? context.theme.text.feedback.success.base
                  : context.theme.text.feedback.warning.base
              }
              wrapMode="none"
              onMouseDown={() => jumpLatest()}
            >
              {autoFollow() ? "[LIVE]" : "[PAUSED]"}
            </text>
            <text fg={context.theme.text.faint} wrapMode="none">
              {`${entries().length}/${totalBuffered()}`}
            </text>
            <text
              fg={context.theme.text.muted}
              wrapMode="none"
              onMouseDown={() => props.panel.close()}
            >
              {"[x]"}
            </text>
          </box>
        </box>

        <box flexDirection="row" justifyContent="space-between" width="100%">
          <box flexDirection="row" gap={1} flexShrink={1}>
            <text
              fg={
                scope() === "all"
                  ? context.theme.text.feedback.info.base
                  : context.theme.text.muted
              }
              wrapMode="none"
              onMouseDown={() => setScope((s) => (s === "session" ? "all" : "session"))}
            >
              {`[a] ${scope() === "session" ? "ses" : "all"}`}
            </text>
            <text
              fg={
                layer() !== "all"
                  ? context.theme.text.feedback.info.base
                  : context.theme.text.muted
              }
              wrapMode="none"
              onMouseDown={() => cycleLayer()}
            >
              {`[l] ${layer()}`}
            </text>
            <text
              fg={
                includeNoise()
                  ? context.theme.text.feedback.warning.base
                  : context.theme.text.faint
              }
              wrapMode="none"
              onMouseDown={() => setIncludeNoise((v) => !v)}
            >
              {`[n] noise:${includeNoise() ? "on" : "off"}`}
            </text>
          </box>

          <box flexDirection="row" gap={1} flexShrink={0}>
            <text
              fg={context.theme.text.muted}
              wrapMode="none"
              onMouseDown={() => props.panel.toggleFullscreen()}
            >
              {props.panel.presentation === "fullscreen" ? "[f] pane" : "[f] full"}
            </text>
            <text
              fg={context.theme.text.faint}
              wrapMode="none"
              onMouseDown={() => void handleClear()}
            >
              {"[c] clr"}
            </text>
          </box>
        </box>
      </box>

      {/* Main split: vertical in narrow side-pane, horizontal in wide/fullscreen */}
      <box
        flexDirection={isWide() ? "row" : "column"}
        flexGrow={1}
        minHeight={0}
        width="100%"
      >
        {/* Entry list */}
        <box
          flexDirection="column"
          width={isWide() ? listWidth() : "100%"}
          height={isWide() ? "100%" : "42%"}
          minHeight={6}
          flexShrink={0}
          border
          borderColor={
            props.panel.focused && subFocus() === "list"
              ? context.theme.text.action.primary.base
              : context.theme.border.base
          }
          backgroundColor={context.theme.background.raised.base}
          onMouseDown={() => {
            props.panel.focus()
            setSubFocus("list")
          }}
        >
          <Show when={error()}>
            <box paddingLeft={1} paddingRight={1}>
              <text fg={context.theme.text.feedback.error.base}>
                {truncate(error(), Math.max(16, listWidth() - 4))}
              </text>
            </box>
          </Show>

          <Show
            when={entries().length > 0}
            fallback={
              <box flexDirection="column" padding={1} gap={1} flexGrow={1}>
                <text fg={context.theme.text.muted}>
                  {loading() ? "Loading traffic…" : "No raw traffic captured yet."}
                </text>
                <text fg={context.theme.text.faint}>
                  {scope() === "session"
                    ? "Prompt agy in this session, or press [a] all / [n] noise."
                    : "Send a prompt on any agy/* session, or press [n] noise."}
                </text>
              </box>
            }
          >
            <scrollbox ref={listScrollRef} width="100%" flexGrow={1} minHeight={0}>
              <For each={entries()}>
                {(entry) => {
                  const isSel = () => selectedEntry()?.seq === entry.seq
                  const rowWidth = () => Math.max(20, (isWide() ? listWidth() : props.panel.width) - 4)
                  const headline = () => {
                    const marker = isSel() ? "▸" : " "
                    const badge = directionBadge(entry)
                    const time = formatClock(entry.timestamp)
                    const prefix = `${marker}#${entry.seq} ${time} ${badge} `
                    return truncate(`${prefix}${entry.summary}`, rowWidth())
                  }
                  return (
                    <box
                      flexDirection="column"
                      width="100%"
                      paddingLeft={1}
                      paddingRight={1}
                      backgroundColor={
                        isSel()
                          ? context.theme.background.raised.high
                          : undefined
                      }
                      onMouseDown={() => {
                        props.panel.focus()
                        setSubFocus("list")
                        setSelectedSeq(entry.seq)
                        const list = entries()
                        setAutoFollow(list.length > 0 && list[list.length - 1]?.seq === entry.seq)
                        rawScrollRef?.scrollTo(0)
                      }}
                    >
                      <text fg={entryColor(entry)} wrapMode="none">
                        {headline()}
                      </text>
                    </box>
                  )
                }}
              </For>
            </scrollbox>
          </Show>
        </box>

        {/* Raw payload inspector */}
        <box
          flexDirection="column"
          flexGrow={1}
          minHeight={6}
          width={isWide() ? undefined : "100%"}
          border
          borderColor={
            props.panel.focused && subFocus() === "raw"
              ? context.theme.text.action.primary.base
              : context.theme.border.base
          }
          backgroundColor={context.theme.background.base}
          onMouseDown={() => {
            props.panel.focus()
            setSubFocus("raw")
          }}
        >
          <Show
            when={selectedEntry()}
            fallback={
              <box padding={1} flexGrow={1}>
                <text fg={context.theme.text.faint}>Select an entry to inspect its raw payload.</text>
              </box>
            }
          >
            {(cur) => (
              <>
                {/* Inspector sub-header */}
                <box
                  flexDirection="column"
                  flexShrink={0}
                  width="100%"
                  paddingLeft={1}
                  paddingRight={1}
                  backgroundColor={context.theme.background.raised.base}
                >
                  <box flexDirection="row" justifyContent="space-between" gap={1} width="100%">
                    <text fg={entryColor(cur())} wrapMode="none">
                      {truncate(rawMetaLine(), Math.max(12, (isWide() ? props.panel.width - listWidth() : props.panel.width) - 30))}
                    </text>
                    <box flexDirection="row" gap={1} flexShrink={0}>
                      <Show when={headerEntries().length > 0}>
                        <text
                          fg={
                            showHeaders()
                              ? context.theme.text.feedback.info.base
                              : context.theme.text.faint
                          }
                          wrapMode="none"
                          onMouseDown={() => setShowHeaders((v) => !v)}
                        >
                          {`[h] hdr(${headerEntries().length})`}
                        </text>
                      </Show>
                      <text
                        fg={context.theme.text.muted}
                        wrapMode="none"
                        onMouseDown={() => setPrettyJson((v) => !v)}
                      >
                        {prettyJson() ? "[r] pretty" : "[r] raw"}
                      </text>
                      <text
                        fg={context.theme.text.action.primary.base}
                        wrapMode="none"
                        onMouseDown={() => void handleCopy()}
                      >
                        {"[y] copy"}
                      </text>
                    </box>
                  </box>
                  <text fg={context.theme.text.faint} wrapMode="none">
                    {truncate(rawIdLine(), Math.max(16, (isWide() ? props.panel.width - listWidth() : props.panel.width) - 4))}
                  </text>
                </box>

                {/* Scrollable raw headers (toggleable) + body */}
                <scrollbox ref={rawScrollRef} width="100%" flexGrow={1} minHeight={0} paddingLeft={1} paddingRight={1}>
                  <Show when={showHeaders() && headerEntries().length > 0}>
                    <box flexDirection="column" marginBottom={1}>
                      <text fg={context.theme.text.faint}>{"Headers:"}</text>
                      <For each={headerEntries()}>
                        {([k, v]) => (
                          <text fg={context.theme.text.muted}>{`  ${k}: ${v}`}</text>
                        )}
                      </For>
                    </box>
                  </Show>
                  <text fg={context.theme.text.base}>{formattedPayload()}</text>
                  <Show when={cur().truncated}>
                    <box marginTop={1}>
                      <text fg={context.theme.text.feedback.warning.base}>
                        {`[truncated for RPC safety — original size ${formatBytes(cur().bytes)}]`}
                      </text>
                    </box>
                  </Show>
                </scrollbox>
              </>
            )}
          </Show>
        </box>
      </box>

      {/* Footer keybind hint */}
      <box
        flexDirection="row"
        flexShrink={0}
        justifyContent="space-between"
        width="100%"
        paddingLeft={1}
        paddingRight={1}
        backgroundColor={context.theme.background.raised.base}
      >
        <text fg={context.theme.text.faint} wrapMode="none">
          {truncate(
            props.panel.focused
              ? "↑↓/jk nav · Tab pane · J/K raw · a scope · l layer · n noise · h hdr · r fmt · y copy · f full · esc close"
              : "click pane to focus · live streaming",
            Math.max(18, props.panel.width - 2),
          )}
        </text>
      </box>
    </box>
  )
}
