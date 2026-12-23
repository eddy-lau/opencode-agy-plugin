import { usePlugin } from "@opencode/plugin/tui"
import type { PanelInput } from "@opencode/plugin/tui/context"
import type { ScrollBoxRenderable } from "@opentui/core"
import { For, Show, createEffect, createMemo, createSignal, onCleanup } from "solid-js"
import {
  formatRpcError,
  type RpcArtifactReadResponse,
  type RpcArtifactSummary,
} from "../rpc.ts"
import { copyToClipboard } from "./clipboard.ts"
import { createTypedAgyRpc, formatShortAge, truncate } from "./rpc-client.ts"

const WIDE_PANEL_BREAKPOINT = 100

export interface ArtifactPanePreset {
  name?: string
  version: number
}

export interface ArtifactPaneProps {
  panel: PanelInput
  preset: () => ArtifactPanePreset
  onPickArtifact: () => void
}

export type ArtifactRenderedLineKind =
  | "h1"
  | "h2"
  | "h3"
  | "hr"
  | "code_fence"
  | "code_line"
  | "quote"
  | "alert_note"
  | "alert_tip"
  | "alert_important"
  | "alert_warning"
  | "alert_caution"
  | "table"
  | "list"
  | "blank"
  | "text"

export interface ArtifactRenderedLine {
  kind: ArtifactRenderedLineKind
  text: string
}

function formatBytes(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes < 0) return "0B"
  if (bytes >= 1_048_576) return `${(bytes / 1_048_576).toFixed(1)}MB`
  if (bytes >= 1024) return `${(bytes / 1024).toFixed(1)}KB`
  return `${bytes}B`
}

function cleanInlineMarkdown(line: string): string {
  return line
    // Replace markdown image syntax ![alt](url) -> [image: alt]
    .replace(/!\[([^\]]*)\]\([^)]+\)/g, (_m, alt: string) => `[image: ${alt || "file"}]`)
    // Replace markdown links [label](url) -> label (keeping readable text)
    .replace(/\[([^\]]+)\]\((?:file:\/\/|https?:\/\/|#)[^)]+\)/g, "$1")
    // Strip bold/italic emphasis markers cleanly without eating snake_case
    .replace(/\*\*([^*]+)\*\*/g, "$1")
    .replace(/(^|[\s(])\*([^*\s][^*]*?)\*(?=[\s).,;:!?]|$)/g, "$1$2")
}

/**
 * Lightweight, zero-dependency Markdown line classifier for OpenTUI rendering.
 * Preserves full fidelity in raw mode while giving headings, code fences, alerts,
 * quotes, tables, rules, and lists clean theme-aware visual hierarchy.
 */
export function parseArtifactLines(content: string, rawMode: boolean): ArtifactRenderedLine[] {
  if (!content) return []
  const rawLines = content.replace(/\r\n/g, "\n").split("\n")
  if (rawMode) {
    return rawLines.map((line) => ({ kind: line ? "text" : "blank", text: line }))
  }

  const out: ArtifactRenderedLine[] = []
  let inFence = false
  let fenceChar = "`"
  let fenceLen = 3
  let activeAlert: ArtifactRenderedLineKind | null = null

  for (const raw of rawLines) {
    const trimmed = raw.trim()

    // Fenced code blocks (``` or ~~~, supporting 4-backtick carousels)
    const fenceMatch = trimmed.match(/^(`{3,}|~{3,})(.*)$/)
    if (fenceMatch) {
      const marker = fenceMatch[1]!
      const lang = (fenceMatch[2] || "").trim()
      if (!inFence) {
        inFence = true
        fenceChar = marker[0]!
        fenceLen = marker.length
        activeAlert = null
        out.push({ kind: "code_fence", text: lang ? `─── ${lang} ───` : "───────────" })
        continue
      }
      if (marker[0] === fenceChar && marker.length >= fenceLen && !lang) {
        inFence = false
        out.push({ kind: "code_fence", text: "───────────" })
        continue
      }
    }

    if (inFence) {
      out.push({ kind: "code_line", text: `  ${raw}` })
      continue
    }

    if (!trimmed) {
      activeAlert = null
      out.push({ kind: "blank", text: "" })
      continue
    }

    // Horizontal rules
    if (/^(-{3,}|\*{3,}|_{3,})$/.test(trimmed)) {
      activeAlert = null
      out.push({ kind: "hr", text: "────────────────────────────────────────" })
      continue
    }

    // Headings
    const headingMatch = raw.match(/^(#{1,6})\s+(.*)$/)
    if (headingMatch) {
      activeAlert = null
      const level = headingMatch[1]!.length
      const body = cleanInlineMarkdown(headingMatch[2]!.trim())
      if (level === 1) {
        out.push({ kind: "h1", text: body.toUpperCase() })
      } else if (level === 2) {
        out.push({ kind: "h2", text: `▌ ${body}` })
      } else {
        out.push({ kind: "h3", text: `${"#".repeat(level)} ${body}` })
      }
      continue
    }

    // Blockquotes & GitHub alerts (> [!IMPORTANT], etc.)
    const quoteMatch = raw.match(/^\s*>\s?(.*)$/)
    if (quoteMatch) {
      const inner = quoteMatch[1]!.trim()
      const alertMatch = inner.match(/^\[!(NOTE|TIP|IMPORTANT|WARNING|CAUTION)\]\s*(.*)$/i)
      if (alertMatch) {
        const tag = alertMatch[1]!.toUpperCase()
        const rest = cleanInlineMarkdown(alertMatch[2]!.trim())
        const kindMap: Record<string, ArtifactRenderedLineKind> = {
          NOTE: "alert_note",
          TIP: "alert_tip",
          IMPORTANT: "alert_important",
          WARNING: "alert_warning",
          CAUTION: "alert_caution",
        }
        activeAlert = kindMap[tag] ?? "quote"
        out.push({ kind: activeAlert, text: rest ? `│ [${tag}] ${rest}` : `│ [${tag}]` })
      } else {
        out.push({
          kind: activeAlert ?? "quote",
          text: `│ ${cleanInlineMarkdown(quoteMatch[1]!)}`,
        })
      }
      continue
    }

    activeAlert = null

    // Markdown tables
    if (trimmed.startsWith("|") && trimmed.endsWith("|")) {
      out.push({ kind: "table", text: cleanInlineMarkdown(raw) })
      continue
    }

    // Bullet / numbered lists & task checkboxes
    const listMatch = raw.match(/^(\s*)([-*+]|\d+\.)\s+(.*)$/)
    if (listMatch) {
      const indent = listMatch[1]!
      const marker = listMatch[2]!
      let body = cleanInlineMarkdown(listMatch[3]!)
      body = body.replace(/^\[x\]\s+/i, "[✓] ").replace(/^\[\s\]\s+/, "[ ] ")
      const bullet = /^\d+\.$/.test(marker) ? marker : "•"
      out.push({ kind: "list", text: `${indent}${bullet} ${body}` })
      continue
    }

    out.push({ kind: "text", text: cleanInlineMarkdown(raw) })
  }

  return out
}

export function ArtifactPane(props: ArtifactPaneProps) {
  const context = usePlugin()
  const rpc = createTypedAgyRpc(context.client, () => context.location ?? context.data.location.default())

  const [artifacts, setArtifacts] = createSignal<RpcArtifactSummary[]>([])
  const [cascadeId, setCascadeId] = createSignal("")
  const [selectedName, setSelectedName] = createSignal("")
  const [loaded, setLoaded] = createSignal<RpcArtifactReadResponse | null>(null)
  const [rawMode, setRawMode] = createSignal(false)
  const [subFocus, setSubFocus] = createSignal<"list" | "content">("content")
  const [loading, setLoading] = createSignal(false)
  const [error, setError] = createSignal("")

  let listScrollRef: ScrollBoxRenderable | undefined
  let contentScrollRef: ScrollBoxRenderable | undefined
  let listSeq = 0
  let readSeq = 0

  const showSideList = () => props.panel.width >= WIDE_PANEL_BREAKPOINT && artifacts().length > 1
  const listWidth = () =>
    showSideList() ? Math.min(36, Math.max(24, Math.floor(props.panel.width * 0.28))) : 0

  const selectedIndex = createMemo(() => {
    const cur = selectedName()
    if (!cur) return -1
    return artifacts().findIndex((a) => a.name === cur)
  })

  const renderedLines = createMemo<ArtifactRenderedLine[]>(() => {
    const doc = loaded()
    if (!doc || doc.isBinary) return []
    const treatRaw = rawMode() || doc.artifact.kind !== "markdown"
    return parseArtifactLines(doc.content, treatRaw)
  })

  const loadContent = async (name: string) => {
    const sid = props.panel.sessionID
    if (!sid || !name) {
      setLoaded(null)
      return
    }
    const ticket = ++readSeq
    setLoading(true)
    setError("")
    try {
      const res = await rpc.artifactRead({ sessionID: sid, name })
      if (ticket !== readSeq) return
      setLoaded(res)
      queueMicrotask(() => contentScrollRef?.scrollTo(0))
    } catch (err) {
      if (ticket !== readSeq) return
      setError(formatRpcError(err))
      setLoaded(null)
    } finally {
      if (ticket === readSeq) setLoading(false)
    }
  }

  const refreshList = async (preferredName?: string) => {
    const sid = props.panel.sessionID
    if (!sid) return
    const ticket = ++listSeq
    setLoading(true)
    setError("")
    try {
      const res = await rpc.artifactsList({ sessionID: sid })
      if (ticket !== listSeq) return
      setCascadeId(res.cascadeId || "")
      setArtifacts(res.artifacts)
      if (res.artifacts.length === 0) {
        setSelectedName("")
        setLoaded(null)
        return
      }
      const wanted = preferredName || selectedName()
      const target =
        (wanted && res.artifacts.find((a) => a.name === wanted)?.name) ||
        res.artifacts[0]!.name
      setSelectedName(target)
      await loadContent(target)
    } catch (err) {
      if (ticket !== listSeq) return
      setError(formatRpcError(err))
    } finally {
      if (ticket === listSeq) setLoading(false)
    }
  }

  // Reload whenever session or `/artifact <name>` preset changes
  createEffect(() => {
    void props.panel.sessionID
    const p = props.preset()
    void p.version
    void refreshList(p.name)
  })

  // Keep subFocus valid if panel narrows and hides the side list
  createEffect(() => {
    if (!showSideList() && subFocus() === "list") {
      setSubFocus("content")
    }
  })

  const selectRelative = (delta: number) => {
    const list = artifacts()
    if (list.length === 0) return
    const cur = selectedIndex()
    const base = cur < 0 ? 0 : cur
    const nextIdx = Math.max(0, Math.min(list.length - 1, base + delta))
    const next = list[nextIdx]
    if (!next || next.name === selectedName()) return
    setSelectedName(next.name)
    void loadContent(next.name)
  }

  const handleCopyContent = () => {
    const doc = loaded()
    if (!doc) return
    if (doc.isBinary) {
      handleCopyPath()
      return
    }
    const ok = copyToClipboard(doc.content)
    context.ui.toast.show({
      title: "Antigravity artifact",
      message: ok
        ? `Copied ${doc.artifact.name} (${formatBytes(doc.artifact.sizeBytes)})`
        : "Clipboard copy failed",
      variant: ok ? "success" : "warning",
      duration: 2200,
    })
  }

  const handleCopyPath = () => {
    const doc = loaded()
    const pathText = doc?.artifact.path
    if (!pathText) return
    const ok = copyToClipboard(pathText)
    context.ui.toast.show({
      title: "Antigravity artifact",
      message: ok ? `Copied path: ${pathText}` : pathText,
      variant: ok ? "success" : "info",
      duration: 2400,
    })
  }

  const hasFileViewer = () =>
    context.keymap.commands().some((c) => c.id === "fileviewer.view")

  const handleOpenInFileViewer = () => {
    const doc = loaded()
    if (!doc?.artifact.path || !hasFileViewer()) return
    props.panel.close()
    context.keymap.dispatch("fileviewer.view", doc.artifact.path)
  }

  // Focused-only keymap: never steals keys while typing in OpenCode's prompt.
  context.keymap.layer(() => ({
    mode: "global",
    priority: 25,
    enabled: () => props.panel.focused,
    commands: [
      {
        id: "agy.artifact.down",
        bind: "j",
        run: () => {
          if (subFocus() === "list") selectRelative(1)
          else contentScrollRef?.scrollBy(3)
        },
      },
      {
        id: "agy.artifact.down.arrow",
        bind: "down",
        run: () => {
          if (subFocus() === "list") selectRelative(1)
          else contentScrollRef?.scrollBy(3)
        },
      },
      {
        id: "agy.artifact.up",
        bind: "k",
        run: () => {
          if (subFocus() === "list") selectRelative(-1)
          else contentScrollRef?.scrollBy(-3)
        },
      },
      {
        id: "agy.artifact.up.arrow",
        bind: "up",
        run: () => {
          if (subFocus() === "list") selectRelative(-1)
          else contentScrollRef?.scrollBy(-3)
        },
      },
      {
        id: "agy.artifact.fast.down",
        bind: "shift+j",
        run: () => contentScrollRef?.scrollBy(12),
      },
      {
        id: "agy.artifact.fast.up",
        bind: "shift+k",
        run: () => contentScrollRef?.scrollBy(-12),
      },
      {
        id: "agy.artifact.pgdn",
        bind: "pagedown",
        run: () => contentScrollRef?.scrollBy(1, "viewport"),
      },
      {
        id: "agy.artifact.pgup",
        bind: "pageup",
        run: () => contentScrollRef?.scrollBy(-1, "viewport"),
      },
      {
        id: "agy.artifact.top",
        bind: "g",
        run: () => contentScrollRef?.scrollTo(0),
      },
      {
        id: "agy.artifact.bottom",
        bind: "shift+g",
        run: () => contentScrollRef?.scrollBy(Number.MAX_SAFE_INTEGER),
      },
      {
        id: "agy.artifact.next",
        bind: "n",
        run: () => selectRelative(1),
      },
      {
        id: "agy.artifact.prev",
        bind: "p",
        run: () => selectRelative(-1),
      },
      {
        id: "agy.artifact.switch-pane",
        bind: "tab",
        run: () => {
          if (showSideList()) {
            setSubFocus((z) => (z === "list" ? "content" : "list"))
          }
        },
      },
      {
        id: "agy.artifact.pick",
        bind: "o",
        run: () => props.onPickArtifact(),
      },
      {
        id: "agy.artifact.raw",
        bind: "w",
        run: () => setRawMode((v) => !v),
      },
      {
        id: "agy.artifact.copy-content",
        bind: "y",
        run: () => handleCopyContent(),
      },
      {
        id: "agy.artifact.copy-path",
        bind: "c",
        run: () => handleCopyPath(),
      },
      {
        id: "agy.artifact.fileviewer",
        bind: "v",
        run: () => handleOpenInFileViewer(),
      },
      {
        id: "agy.artifact.refresh",
        bind: "r",
        run: () => void refreshList(selectedName()),
      },
      {
        id: "agy.artifact.fullscreen",
        bind: "f",
        run: () => props.panel.toggleFullscreen(),
      },
      {
        id: "agy.artifact.close",
        bind: "escape",
        run: () => props.panel.close(),
      },
    ],
  }))

  // Auto-refresh quietly when panel mounts/unmounts cleanup placeholder
  onCleanup(() => {
    listSeq += 1
    readSeq += 1
  })

  const lineColor = (kind: ArtifactRenderedLineKind) => {
    switch (kind) {
      case "h1":
      case "h2":
      case "h3":
        return context.theme.markdown.heading
      case "hr":
        return context.theme.markdown.horizontalRule
      case "code_fence":
        return context.theme.text.faint
      case "code_line":
        return context.theme.markdown.codeBlock
      case "quote":
        return context.theme.markdown.blockQuote
      case "alert_note":
        return context.theme.text.feedback.info.base
      case "alert_tip":
        return context.theme.text.feedback.success.base
      case "alert_important":
        return context.theme.text.action.primary.base
      case "alert_warning":
        return context.theme.text.feedback.warning.base
      case "alert_caution":
        return context.theme.text.feedback.error.base
      case "table":
        return context.theme.markdown.code
      case "list":
        return context.theme.markdown.text
      default:
        return context.theme.markdown.text
    }
  }

  const activeSummary = () => loaded()?.artifact ?? artifacts().find((a) => a.name === selectedName())

  const headerTitle = () => {
    const active = activeSummary()
    if (active) {
      const reviewTag = active.requestFeedback ? " [review]" : ""
      return `${active.name}${reviewTag}`
    }
    const cid = cascadeId()
    return cid ? `artifacts · ${cid.slice(0, 8)}` : "artifacts"
  }

  const metaLine = () => {
    const doc = loaded()
    if (!doc) return ""
    const parts = [
      formatBytes(doc.artifact.sizeBytes),
      doc.isBinary ? "binary" : `${doc.lineCount} lines`,
      formatShortAge(doc.artifact.updatedAt),
    ]
    if (doc.truncated) parts.push("TRUNCATED")
    return parts.join(" · ")
  }

  return (
    <box
      flexDirection="column"
      width="100%"
      height="100%"
      backgroundColor={context.theme.background.base}
      onMouseDown={() => props.panel.focus()}
    >
      {/* Top header + action controls */}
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
            {truncate(headerTitle(), Math.max(14, props.panel.width - 18))}
          </text>
          <box flexDirection="row" gap={1} flexShrink={0}>
            <Show when={artifacts().length > 0}>
              <text fg={context.theme.text.faint} wrapMode="none">
                {`${Math.max(1, selectedIndex() + 1)}/${artifacts().length}`}
              </text>
            </Show>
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
              fg={context.theme.text.action.primary.base}
              wrapMode="none"
              onMouseDown={() => props.onPickArtifact()}
            >
              {"[o] list"}
            </text>
            <Show when={loaded()?.artifact.kind === "markdown"}>
              <text
                fg={rawMode() ? context.theme.text.feedback.info.base : context.theme.text.muted}
                wrapMode="none"
                onMouseDown={() => setRawMode((v) => !v)}
              >
                {rawMode() ? "[w] raw" : "[w] md"}
              </text>
            </Show>
            <text
              fg={context.theme.text.muted}
              wrapMode="none"
              onMouseDown={() => handleCopyContent()}
            >
              {"[y] copy"}
            </text>
            <text
              fg={context.theme.text.faint}
              wrapMode="none"
              onMouseDown={() => handleCopyPath()}
            >
              {"[c] path"}
            </text>
            <Show when={hasFileViewer()}>
              <text
                fg={context.theme.text.feedback.info.base}
                wrapMode="none"
                onMouseDown={() => handleOpenInFileViewer()}
              >
                {"[v] viewer"}
              </text>
            </Show>
          </box>

          <box flexDirection="row" gap={1} flexShrink={0}>
            <text
              fg={context.theme.text.faint}
              wrapMode="none"
              onMouseDown={() => void refreshList(selectedName())}
            >
              {"[r]"}
            </text>
            <text
              fg={context.theme.text.muted}
              wrapMode="none"
              onMouseDown={() => props.panel.toggleFullscreen()}
            >
              {props.panel.presentation === "fullscreen" ? "[f] pane" : "[f] full"}
            </text>
          </box>
        </box>
      </box>

      {/* Main area: optional side list when wide + scrollable viewer */}
      <box flexDirection="row" flexGrow={1} minHeight={0} width="100%">
        <Show when={showSideList()}>
          <box
            flexDirection="column"
            width={listWidth()}
            height="100%"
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
            <scrollbox ref={listScrollRef} width="100%" flexGrow={1} minHeight={0}>
              <For each={artifacts()}>
                {(item) => {
                  const isSel = () => selectedName() === item.name
                  const rowMax = () => Math.max(12, listWidth() - 4)
                  return (
                    <box
                      flexDirection="column"
                      width="100%"
                      paddingLeft={1}
                      paddingRight={1}
                      backgroundColor={isSel() ? context.theme.background.raised.high : undefined}
                      onMouseDown={() => {
                        props.panel.focus()
                        setSubFocus("list")
                        if (selectedName() !== item.name) {
                          setSelectedName(item.name)
                          void loadContent(item.name)
                        }
                      }}
                    >
                      <text
                        fg={
                          isSel()
                            ? context.theme.text.action.primary.base
                            : item.requestFeedback
                              ? context.theme.text.feedback.info.base
                              : context.theme.text.base
                        }
                        wrapMode="none"
                      >
                        {truncate(`${isSel() ? "▸ " : "  "}${item.name}`, rowMax())}
                      </text>
                      <text fg={context.theme.text.faint} wrapMode="none">
                        {truncate(
                          `  ${formatShortAge(item.updatedAt)} · ${formatBytes(item.sizeBytes)}${item.requestFeedback ? " · review" : ""}`,
                          rowMax(),
                        )}
                      </text>
                    </box>
                  )
                }}
              </For>
            </scrollbox>
          </box>
        </Show>

        {/* Artifact content pane */}
        <box
          flexDirection="column"
          flexGrow={1}
          minHeight={0}
          border
          borderColor={
            props.panel.focused && subFocus() === "content"
              ? context.theme.text.action.primary.base
              : context.theme.border.base
          }
          backgroundColor={context.theme.background.base}
          onMouseDown={() => {
            props.panel.focus()
            setSubFocus("content")
          }}
        >
          <Show when={error()}>
            <box padding={1}>
              <text fg={context.theme.text.feedback.error.base}>{error()}</text>
            </box>
          </Show>

          <Show
            when={loaded()}
            fallback={
              <box flexDirection="column" padding={1} gap={1} flexGrow={1}>
                <text fg={context.theme.text.muted}>
                  {loading() ? "Loading artifact…" : "No artifacts found for this agy session."}
                </text>
                <text fg={context.theme.text.faint}>
                  {cascadeId()
                    ? `Brain dir: ~/.gemini/antigravity-cli/brain/${cascadeId()}`
                    : "Open or attach an agy session with /agy first."}
                </text>
              </box>
            }
          >
            {(doc) => (
              <>
                <box
                  flexDirection="column"
                  flexShrink={0}
                  width="100%"
                  paddingLeft={1}
                  paddingRight={1}
                  backgroundColor={context.theme.background.raised.base}
                >
                  <text fg={context.theme.text.faint} wrapMode="none">
                    {truncate(metaLine(), Math.max(16, props.panel.width - listWidth() - 4))}
                  </text>
                  <Show when={doc().artifact.summary}>
                    {(sum) => (
                      <text fg={context.theme.text.muted} wrapMode="word">
                        {truncate(sum(), 240)}
                      </text>
                    )}
                  </Show>
                </box>

                <Show
                  when={!doc().isBinary}
                  fallback={
                    <box flexDirection="column" padding={1} gap={1} flexGrow={1}>
                      <text fg={context.theme.text.feedback.info.base}>
                        {`Binary artifact (${doc().artifact.name})`}
                      </text>
                      <text fg={context.theme.text.muted}>
                        {`Size: ${formatBytes(doc().artifact.sizeBytes)} · Updated: ${formatShortAge(doc().artifact.updatedAt)}`}
                      </text>
                      <text fg={context.theme.text.faint} wrapMode="word">
                        {`Path: ${doc().artifact.path}`}
                      </text>
                      <text fg={context.theme.text.action.primary.base} onMouseDown={() => handleCopyPath()}>
                        {"Press [c] to copy file path to clipboard."}
                      </text>
                    </box>
                  }
                >
                  <scrollbox ref={contentScrollRef} width="100%" flexGrow={1} minHeight={0} paddingLeft={1} paddingRight={1}>
                    <For each={renderedLines()}>
                      {(line) => (
                        <box
                          width="100%"
                          backgroundColor={
                            line.kind === "code_line" ? context.theme.background.raised.base : undefined
                          }
                        >
                          <text fg={lineColor(line.kind)} wrapMode="word">
                            {line.text || " "}
                          </text>
                        </box>
                      )}
                    </For>
                  </scrollbox>
                </Show>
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
              ? `↑↓/jk scroll · J/K fast · n/p file · o list · w md/raw · y copy · c path${hasFileViewer() ? " · v viewer" : ""} · r reload · f full · esc close`
              : "click pane to focus · /artifact",
            Math.max(18, props.panel.width - 2),
          )}
        </text>
      </box>
    </box>
  )
}
