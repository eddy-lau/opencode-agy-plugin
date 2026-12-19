import { usePlugin } from "@opencode/plugin/tui"
import type { ScrollBoxRenderable, SyntaxStyle } from "@opentui/core"
import { Show, createEffect, createMemo, createSignal, onCleanup, onMount } from "solid-js"
import {
  formatRpcError,
  type RpcErrorShape,
  type RpcGatewayStatus,
  type RpcModelInfo,
  type RpcPendingInteraction,
  type RpcSessionSnapshot,
  type RpcSessionSummary,
  type RpcSlashCommand,
} from "../rpc.ts"
import { ApprovalOverlay, type ApprovalSubmitPayload } from "./ApprovalOverlay.tsx"
import { ChatView } from "./ChatView.tsx"
import { Composer } from "./Composer.tsx"
import { SessionList } from "./SessionList.tsx"
import { updateSharedGatewayStatus } from "./StatusSlots.tsx"
import { copyToClipboard } from "./clipboard.ts"
import { canonicalizeDir, createTypedAgyRpc, shortDirName, truncate } from "./rpc-client.ts"
import { buildSyntaxStyle } from "./theme.ts"

const HEARTBEAT_INTERVAL_MS = 10_000
const DEFAULT_HISTORY_LIMIT = 50
const WIDE_BREAKPOINT = 100

interface AgyPersistentPrefs {
  lastSessionByDir: Record<string, string>
  draftBySession: Record<string, string>
  newDraftByDir: Record<string, string>
  filterModeByDir: Record<string, "cwd" | "all">
  defaultNewSessionModel: string | null
}

interface AgyPaneMemory {
  activeCascadeId: string | null
  searchQuery: string
  scrollPaused: boolean
  showListOnNarrow: boolean
  modelOverrideBySession: Record<string, string>
  cachedModelBySession: Record<string, string>
  historyLimit: number
}

export interface AgyAppProps {
  initialData?: Record<string, any>
}

export function AgyApp(props: AgyAppProps) {
  const context = usePlugin()
  const rpc = createTypedAgyRpc(context.client, () => context.location ?? context.data.location.default())
  const clientId = `agy-tui-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`

  const rawDir = () => context.location?.directory ?? context.data.location.default().directory
  const canonicalDir = createMemo(() => canonicalizeDir(rawDir()))

  // Durable state (live-synced across TUI instances) — strictly keyed by workspace/session
  const [prefs, updatePrefs] = context.storage.store<AgyPersistentPrefs>("agy.prefs", {
    initial: {
      lastSessionByDir: {},
      draftBySession: {},
      newDraftByDir: {},
      filterModeByDir: {},
      defaultNewSessionModel: null,
    },
  })

  // Pane-local state — isolated per TUI instance
  const [pane, updatePane] = context.storage.memory<AgyPaneMemory>("agy.pane", {
    initial: {
      activeCascadeId: null,
      searchQuery: "",
      scrollPaused: false,
      showListOnNarrow: false,
      modelOverrideBySession: {},
      cachedModelBySession: {},
      historyLimit: DEFAULT_HISTORY_LIMIT,
    },
  })

  const [gatewayStatus, setGatewayStatus] = createSignal<RpcGatewayStatus | null>(null)
  const [sessions, setSessions] = createSignal<RpcSessionSummary[]>([])
  const [sessionsLoading, setSessionsLoading] = createSignal(false)
  const [sessionsError, setSessionsError] = createSignal("")
  const [selectedIdx, setSelectedIdx] = createSignal(0)

  const [snapshot, setSnapshot] = createSignal<RpcSessionSnapshot | null>(null)
  const [chatLoading, setChatLoading] = createSignal(false)
  const [chatError, setChatError] = createSignal("")
  const [sending, setSending] = createSignal(false)

  const [pendingApproval, setPendingApproval] = createSignal<RpcPendingInteraction | null>(null)
  const [approvalSubmitting, setApprovalSubmitting] = createSignal(false)
  const [approvalError, setApprovalError] = createSignal("")

  const [models, setModels] = createSignal<RpcModelInfo[]>([])
  const [slashCommands, setSlashCommands] = createSignal<RpcSlashCommand[]>([])

  const [focusZone, setFocusZone] = createSignal<"composer" | "list" | "chat" | "search">("composer")
  const [dialogOpen, setDialogOpen] = createSignal(false)
  const [resizeTick, setResizeTick] = createSignal(0)
  const [syntaxStyle, setSyntaxStyle] = createSignal<SyntaxStyle | undefined>(undefined)

  let scrollboxRef: ScrollBoxRenderable | undefined
  let locallySubmittedApprovalKey: string | null = null
  let previousBusy = false

  const activeCascadeId = () => pane.activeCascadeId
  const scope = (): "cwd" | "all" => prefs.filterModeByDir[canonicalDir()] ?? "cwd"
  const composerFocused = () => focusZone() === "composer" && !dialogOpen() && !pendingApproval()
  const searchFocused = () => focusZone() === "search" && !dialogOpen()
  const singleKeyEnabled = () =>
    !composerFocused() && !searchFocused() && !dialogOpen() && !pendingApproval()

  const termWidth = () => {
    void resizeTick()
    return process.stdout.columns || 120
  }
  const termHeight = () => {
    void resizeTick()
    return process.stdout.rows || 40
  }
  const isWide = () => termWidth() >= WIDE_BREAKPOINT
  const listWidth = () => (isWide() ? Math.min(38, Math.max(28, Math.floor(termWidth() * 0.28))) : termWidth())
  const chatWidth = () => (isWide() ? Math.max(40, termWidth() - listWidth()) : termWidth())

  // SyntaxStyle owned by host nativeScene; recreated on themeMode change and destroyed on idle
  createEffect(() => {
    void context.themeMode
    const next = buildSyntaxStyle(context.theme, context.renderer.nativeScene)
    setSyntaxStyle(next)
    onCleanup(() => {
      void context.renderer.idle().then(() => next.destroy())
    })
  })

  // Draft accessor keyed per-session or per-dir for new sessions
  const currentDraft = () => {
    const cid = activeCascadeId()
    if (cid) return prefs.draftBySession[cid] ?? ""
    return prefs.newDraftByDir[canonicalDir()] ?? ""
  }

  const setCurrentDraft = (text: string) => {
    const cid = activeCascadeId()
    const dir = canonicalDir()
    void updatePrefs((draft) => {
      if (cid) {
        if (text) draft.draftBySession[cid] = text
        else delete draft.draftBySession[cid]
      } else {
        if (text) draft.newDraftByDir[dir] = text
        else delete draft.newDraftByDir[dir]
      }
    })
  }

  // Validated default new-session model (only applied to new sessions)
  const validatedDefaultNewModel = createMemo(() => {
    const saved = prefs.defaultNewSessionModel
    if (!saved) return undefined
    const list = models()
    if (list.length === 0) return undefined
    return list.some((m) => m.id === saved) ? saved : undefined
  })

  const currentModelDisplay = createMemo(() => {
    const cid = activeCascadeId()
    const list = models()
    const findName = (id: string) => list.find((m) => m.id === id)?.name || id
    if (!cid) {
      const defNew = validatedDefaultNewModel()
      return {
        label: defNew ? `${findName(defNew)} (new default)` : "agy default",
        isOverride: Boolean(defNew),
      }
    }
    const override = pane.modelOverrideBySession[cid]
    if (override) {
      return { label: `${findName(override)} (override)`, isOverride: true }
    }
    const snap = snapshot()
    const label = snap?.activeModelName || (snap?.activeModel ? findName(snap.activeModel) : "session default")
    return { label, isOverride: false }
  })

  const loadStatus = async () => {
    try {
      const st = await rpc.status()
      setGatewayStatus(st)
      updateSharedGatewayStatus(st)
    } catch (err) {
      const offline: RpcGatewayStatus = {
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
        error: formatRpcError(err),
      }
      setGatewayStatus(offline)
      updateSharedGatewayStatus(offline)
    }
  }

  const loadSessions = async () => {
    setSessionsLoading(true)
    setSessionsError("")
    try {
      const res = await rpc.sessionsList({
        workspaceDir: canonicalDir(),
        scope: scope(),
        query: pane.searchQuery,
      })
      setSessions(res.sessions)
      if (selectedIdx() >= res.sessions.length) {
        setSelectedIdx(Math.max(0, res.sessions.length - 1))
      }
    } catch (err) {
      setSessionsError(formatRpcError(err))
    } finally {
      setSessionsLoading(false)
    }
  }

  const loadMetadata = async () => {
    try {
      const [modelsRes, slashRes] = await Promise.all([rpc.modelsList(), rpc.slashCommandsList()])
      setModels(modelsRes.models)
      setSlashCommands(slashRes.commands)
    } catch {
      // Gateway may be temporarily offline; retried on refresh
    }
  }

  const applyIncomingSnapshot = (snap: RpcSessionSnapshot) => {
    setSnapshot(snap)
    setChatError(snap.hasError && snap.errorMessage ? snap.errorMessage : "")
    if (snap.activeModelName || snap.activeModel) {
      const modelLabel = snap.activeModelName || snap.activeModel || ""
      if (modelLabel && pane.cachedModelBySession[snap.cascadeId] !== modelLabel) {
        updatePane((d) => {
          d.cachedModelBySession[snap.cascadeId] = modelLabel
        })
      }
    }
    if (snap.pendingInteraction) {
      setPendingApproval(snap.pendingInteraction)
    } else if (pendingApproval()) {
      setPendingApproval(null)
    }
    // Notify on turn completion while blurred and refresh sidebar status/title
    if (previousBusy && !snap.isBusy) {
      void loadSessions()
      if (!snap.pendingInteraction) {
        void context.attention.notify({
          title: "Antigravity",
          message: `${truncate(snap.title, 48)} finished (${snap.totalSteps} steps)`,
          notification: { when: "blurred" },
          sound: { name: "done", when: "blurred" },
        })
      }
    }
    previousBusy = snap.isBusy
  }

  const attachToSession = (cascadeId: string, { persist = true } = {}) => {
    setChatError("")
    setApprovalError("")
    setPendingApproval(null)
    previousBusy = false
    updatePane((d) => {
      d.activeCascadeId = cascadeId
      d.scrollPaused = false
      d.showListOnNarrow = false
      d.historyLimit = DEFAULT_HISTORY_LIMIT
    })
    if (persist) {
      const dir = canonicalDir()
      void updatePrefs((d) => {
        d.lastSessionByDir[dir] = cascadeId
      })
    }
    setFocusZone("composer")
  }

  const startNewSessionMode = () => {
    setSnapshot(null)
    setChatError("")
    setApprovalError("")
    setPendingApproval(null)
    previousBusy = false
    updatePane((d) => {
      d.activeCascadeId = null
      d.scrollPaused = false
      d.showListOnNarrow = false
      d.historyLimit = DEFAULT_HISTORY_LIMIT
    })
    setFocusZone("composer")
  }

  // Watch + 10s heartbeat lifecycle for the active cascadeId
  createEffect(() => {
    const cid = activeCascadeId()
    const limit = pane.historyLimit
    if (!cid) return

    let cancelled = false
    setChatLoading(true)

    void rpc
      .watch({ clientId, cascadeId: cid, limit })
      .then((res) => {
        if (cancelled) return
        if (res.snapshot) applyIncomingSnapshot(res.snapshot)
      })
      .catch((err) => {
        if (cancelled) return
        const e = err as RpcErrorShape
        if (e?.type === "not_found") {
          handleSessionRemoved(cid, "Session no longer exists on gateway")
        } else {
          setChatError(formatRpcError(err))
        }
      })
      .finally(() => {
        if (!cancelled) setChatLoading(false)
      })

    const hb = setInterval(() => {
      void rpc.heartbeat({ clientId, cascadeId: cid }).catch(() => {})
    }, HEARTBEAT_INTERVAL_MS)
    hb.unref?.()

    onCleanup(() => {
      cancelled = true
      clearInterval(hb)
      void rpc.unwatch({ clientId, cascadeId: cid }).catch(() => {})
    })
  })

  const handleSessionRemoved = (cascadeId: string, toastMessage: string) => {
    const dir = canonicalDir()
    if (prefs.lastSessionByDir[dir] === cascadeId) {
      void updatePrefs((d) => {
        delete d.lastSessionByDir[dir]
        delete d.draftBySession[cascadeId]
      })
    }
    if (activeCascadeId() === cascadeId) {
      setSnapshot(null)
      setPendingApproval(null)
      updatePane((d) => {
        d.activeCascadeId = null
        delete d.modelOverrideBySession[cascadeId]
      })
    }
    context.ui.toast.show({ title: "agy", message: toastMessage, variant: "info" })
    void loadSessions()
  }

  // Reload session list when scope or search changes
  createEffect(() => {
    void scope()
    void pane.searchQuery
    void loadSessions()
  })

  // Mount: push keymap mode, subscribe RPC events (location & cascadeId filtered), resize listener, initial load
  onMount(() => {
    const popMode = context.keymap.mode.push("agy")
    const onResize = () => setResizeTick((t) => t + 1)
    process.stdout.on("resize", onResize)

    const matchesLocation = (evLoc?: { readonly directory?: string }) => {
      if (!evLoc?.directory) return true
      return canonicalizeDir(evLoc.directory) === canonicalDir()
    }

    const unsubs = [
      rpc.on("session.updated", (event) => {
        if (!matchesLocation(event.location)) return
        if (event.data.cascadeId !== activeCascadeId()) return
        applyIncomingSnapshot(event.data.snapshot)
      }),
      rpc.on("approval.pending", (event) => {
        if (!matchesLocation(event.location)) return
        if (event.data.cascadeId !== activeCascadeId()) return
        if (!event.data.interaction) return
        setPendingApproval(event.data.interaction)
        setApprovalError("")
        void context.attention.notify({
          title: "Antigravity approval",
          message: event.data.interaction.title || event.data.interaction.type,
          notification: { when: "blurred" },
          sound: { name: "permission", when: "blurred" },
        })
      }),
      rpc.on("approval.cleared", (event) => {
        if (!matchesLocation(event.location)) return
        if (event.data.cascadeId !== activeCascadeId()) return
        const prevKey = event.data.previousKey || pendingApproval()?.key || null
        setPendingApproval(null)
        setApprovalError("")
        if (prevKey && prevKey === locallySubmittedApprovalKey) {
          locallySubmittedApprovalKey = null
        } else {
          context.ui.toast.show({
            title: "agy",
            message: "Approval resolved on another client",
            variant: "info",
          })
        }
      }),
      rpc.on("session.deleted", (event) => {
        if (!matchesLocation(event.location)) return
        if (
          event.data.cascadeId === activeCascadeId() ||
          prefs.lastSessionByDir[canonicalDir()] === event.data.cascadeId
        ) {
          handleSessionRemoved(event.data.cascadeId, "Session was deleted")
        } else {
          void loadSessions()
        }
      }),
      rpc.on("session.error", (event) => {
        if (!matchesLocation(event.location)) return
        if (event.data.cascadeId !== activeCascadeId()) return
        setChatError(event.data.message)
      }),
      rpc.on("gateway.status", (event) => {
        if (!matchesLocation(event.location)) return
        setGatewayStatus(event.data)
        updateSharedGatewayStatus(event.data)
      }),
    ]

    void loadStatus()
    void loadMetadata()

    // Initial route target: explicit arg (/agy new or /agy <id>) > pane active > per-workspace auto-reattach
    const arg = typeof props.initialData?.arg === "string" ? props.initialData.arg.trim() : ""
    if (arg.toLowerCase() === "new") {
      startNewSessionMode()
    } else if (arg) {
      void rpc
        .sessionsList({ workspaceDir: canonicalDir(), scope: "all", query: arg })
        .then((res) => {
          const exact = res.sessions.find((s) => s.cascadeId === arg || s.cascadeId.startsWith(arg))
          const target = exact ?? res.sessions[0]
          if (target) attachToSession(target.cascadeId)
          else {
            context.ui.toast.show({ title: "agy", message: `Session not found: ${arg}`, variant: "warning" })
          }
        })
        .catch(() => {})
    } else if (!activeCascadeId()) {
      const lastForDir = prefs.lastSessionByDir[canonicalDir()]
      if (lastForDir) {
        attachToSession(lastForDir, { persist: false })
      }
    }

    onCleanup(() => {
      popMode()
      process.stdout.off("resize", onResize)
      for (const u of unsubs) u()
      void rpc.unwatch({ clientId }).catch(() => {})
    })
  })

  // ---------- actions ----------

  const handleCopyAttach = (cascadeId?: string | null) => {
    const id = cascadeId ?? activeCascadeId()
    if (!id) {
      context.ui.toast.show({ title: "agy", message: "No active session to copy", variant: "warning" })
      return
    }
    const cmd = `agy --resume ${id}`
    const copied = copyToClipboard(cmd)
    context.ui.toast.show({
      title: "agy",
      message: copied ? `Copied: ${cmd}` : cmd,
      variant: copied ? "success" : "info",
    })
  }

  const handleDeleteSession = async (target?: RpcSessionSummary | null) => {
    const cid = target?.cascadeId ?? activeCascadeId()
    if (!cid) return
    const title = target?.title ?? snapshot()?.title ?? cid.slice(0, 8)
    setDialogOpen(true)
    try {
      const ok = await context.ui.dialog.confirm({
        title: "Delete agy session?",
        message: `Permanently delete "${title}" (${cid.slice(0, 8)}) via \`agy conversations clean\`?`,
        label: { confirm: "Delete", cancel: "Cancel" },
      })
      if (!ok) return
      await rpc.sessionDelete({ cascadeId: cid })
      handleSessionRemoved(cid, `Deleted "${truncate(title, 36)}"`)
    } catch (err) {
      context.ui.toast.show({ title: "agy", message: `Delete failed: ${formatRpcError(err)}`, variant: "error" })
    } finally {
      setDialogOpen(false)
    }
  }

  const handleStop = async () => {
    const cid = activeCascadeId()
    if (!cid) return
    try {
      const res = await rpc.stop({ cascadeId: cid })
      context.ui.toast.show({
        title: "agy",
        message: res.isBusy ? "Stop sent (background tasks still active)" : "Stopped cascade",
        variant: res.isBusy ? "warning" : "success",
      })
      const refreshed = await rpc.sessionMessages({ cascadeId: cid, limit: pane.historyLimit })
      applyIncomingSnapshot(refreshed)
    } catch (err) {
      context.ui.toast.show({ title: "agy", message: `Stop failed: ${formatRpcError(err)}`, variant: "error" })
    }
  }

  const handleProceed = async () => {
    const cid = activeCascadeId()
    const snap = snapshot()
    if (!cid || !snap?.canProceed) return
    try {
      const override = pane.modelOverrideBySession[cid]
      await rpc.proceed({
        cascadeId: cid,
        proceedArtifactUri: snap.proceedArtifactUri,
        model: override,
      })
      context.ui.toast.show({ title: "agy", message: "Plan proceed sent", variant: "success" })
    } catch (err) {
      context.ui.toast.show({ title: "agy", message: `Proceed failed: ${formatRpcError(err)}`, variant: "error" })
    }
  }

  const handlePickModel = async () => {
    setDialogOpen(true)
    try {
      let list = models()
      if (list.length === 0) {
        const res = await rpc.modelsList({ force: true })
        list = res.models
        setModels(list)
      }
      if (list.length === 0) {
        context.ui.toast.show({ title: "agy", message: "No models returned by Antigravity CLI", variant: "warning" })
        return
      }
      const cid = activeCascadeId()
      const currentValue = cid ? pane.modelOverrideBySession[cid] ?? "__clear__" : prefs.defaultNewSessionModel ?? "__clear__"
      const options = [
        {
          title: cid ? "Use session default (clear override)" : "Use agy default for new sessions",
          value: "__clear__",
          description: cid ? "Preserve session active model selection" : "Let agy pick default model",
        },
        ...list.map((m) => ({
          title: m.name,
          value: m.id,
          description: `${m.id}${m.tag ? ` · ${m.tag}` : ""}`,
        })),
      ]
      const chosen = await context.ui.dialog.select<string>({
        title: cid ? "Session model override (this session only)" : "Default model for new agy sessions",
        placeholder: "Search models…",
        current: currentValue,
        options,
      })
      if (!chosen) return
      if (cid) {
        updatePane((d) => {
          if (chosen === "__clear__") delete d.modelOverrideBySession[cid]
          else d.modelOverrideBySession[cid] = chosen
        })
        context.ui.toast.show({
          title: "agy",
          message:
            chosen === "__clear__"
              ? "Cleared session model override"
              : `Session model override set to ${chosen}`,
          variant: "success",
        })
      } else {
        await updatePrefs((d) => {
          d.defaultNewSessionModel = chosen === "__clear__" ? null : chosen
        })
        context.ui.toast.show({
          title: "agy",
          message:
            chosen === "__clear__"
              ? "Cleared default model for new sessions"
              : `Default new-session model set to ${chosen}`,
          variant: "success",
        })
      }
    } catch (err) {
      context.ui.toast.show({ title: "agy", message: `Model list failed: ${formatRpcError(err)}`, variant: "error" })
    } finally {
      setDialogOpen(false)
    }
  }

  const handleLoadHistory = async (requestedLimit?: number) => {
    const cid = activeCascadeId()
    if (!cid) return
    const nextLimit = Math.max(10, Math.min(200, requestedLimit ?? pane.historyLimit + 30))
    updatePane((d) => {
      d.historyLimit = nextLimit
    })
    try {
      const snap = await rpc.sessionMessages({ cascadeId: cid, limit: nextLimit })
      applyIncomingSnapshot(snap)
    } catch (err) {
      setChatError(formatRpcError(err))
    }
  }

  const showHelpDialog = async () => {
    setDialogOpen(true)
    try {
      await context.ui.dialog.alert({
        title: "Antigravity (/agy-board) shortcuts & commands",
        message: [
          "Composer local commands (// escapes so /plan etc. go to agy):",
          "  //new [prompt]   start a new session in this workspace",
          "  //history [N]    load N messages",
          "  //model          open model picker",
          "  //proceed        proceed with pending plan",
          "  //stop           stop running cascade tree",
          "  //copy           copy `agy --resume <id>`",
          "  //delete         delete active session (confirmed)",
          "  //list           focus/toggle session browser",
          "  //refresh        refresh gateway status & sessions",
          "  //back           return to OpenCode",
          "",
          "Global shortcuts in /agy-board:",
          "  Ctrl+N new · Ctrl+M model · Ctrl+X stop · Ctrl+P proceed",
          "  Ctrl+L toggle list · Ctrl+R refresh · Ctrl+Y copy CLI · Esc unfocus/exit",
          "Nav mode (after Esc): i composer · / search · j/k move/scroll · f scope · d delete · q back",
        ].join("\n"),
      })
    } finally {
      setDialogOpen(false)
    }
  }

  const handleSubmitApproval = async (payload: ApprovalSubmitPayload) => {
    const cid = activeCascadeId()
    const pi = pendingApproval()
    if (!cid || !pi || approvalSubmitting()) return
    setApprovalSubmitting(true)
    setApprovalError("")
    try {
      locallySubmittedApprovalKey = pi.key
      await rpc.submitInteraction({
        cascadeId: cid,
        trajectoryId: pi.trajectoryId || snapshot()?.trajectoryId || "",
        stepIndex: pi.stepIndex,
        substepIndex: pi.substepIndex,
        type: pi.type,
        optionId: payload.optionId,
        allow: payload.allow,
        scope: payload.scope,
        target: payload.target ?? pi.target,
        writeInResponse: payload.writeInResponse,
        skipped: payload.skipped,
        questionResponses: payload.questionResponses,
      })
      setPendingApproval(null)
      context.ui.toast.show({ title: "agy", message: "Response submitted", variant: "success" })
    } catch (err) {
      locallySubmittedApprovalKey = null
      setApprovalError(formatRpcError(err))
    } finally {
      setApprovalSubmitting(false)
    }
  }

  const handleComposerSubmit = async (rawText: string): Promise<boolean> => {
    const trimmed = rawText.trim()
    if (!trimmed) return true

    // Local route escape commands (`//cmd`), leaving single-slash `/plan` etc. for agy
    if (trimmed.startsWith("//")) {
      const m = trimmed.match(/^\/\/([^\s]+)(?:\s+([\s\S]*))?$/)
      const cmd = (m?.[1] || "").toLowerCase()
      const arg = (m?.[2] || "").trim()
      setCurrentDraft("")
      switch (cmd) {
        case "help":
          await showHelpDialog()
          return true
        case "new":
          startNewSessionMode()
          if (arg) return await handleComposerSubmit(arg)
          return true
        case "list":
          if (!isWide()) {
            updatePane((d) => {
              d.showListOnNarrow = !d.showListOnNarrow
            })
          }
          setFocusZone("list")
          return true
        case "history": {
          const n = arg ? parseInt(arg, 10) : undefined
          await handleLoadHistory(Number.isFinite(n) ? n : undefined)
          return true
        }
        case "model":
          await handlePickModel()
          return true
        case "stop":
        case "cancel":
          await handleStop()
          return true
        case "proceed":
          await handleProceed()
          return true
        case "copy":
          handleCopyAttach()
          return true
        case "delete":
          await handleDeleteSession()
          return true
        case "refresh":
          await Promise.all([loadStatus(), loadSessions(), loadMetadata()])
          return true
        case "back":
        case "quit":
        case "exit":
          context.ui.router.navigate({ type: "home" })
          return true
        default:
          context.ui.toast.show({
            title: "agy",
            message: `Unknown local command //${cmd} (try //help)`,
            variant: "warning",
          })
          return true
      }
    }

    setSending(true)
    setChatError("")
    try {
      const cid = activeCascadeId()
      if (!cid) {
        const created = await rpc.sessionCreate({
          workspaceDir: canonicalDir(),
          prompt: trimmed,
          model: validatedDefaultNewModel(),
        })
        setCurrentDraft("")
        attachToSession(created.cascadeId)
        void loadSessions()
        context.ui.toast.show({
          title: "agy",
          message: `Created session ${created.cascadeId.slice(0, 8)}`,
          variant: "success",
        })
        return true
      }

      const override = pane.modelOverrideBySession[cid]
      const res = await rpc.sendMessage({
        cascadeId: cid,
        text: trimmed,
        model: override,
        queueIfBusy: "auto",
      })
      setCurrentDraft("")
      if (res.queued) {
        context.ui.toast.show({
          title: "agy",
          message: `Queued: ${truncate(res.display, 50)}`,
          variant: "info",
        })
      }
      updatePane((d) => {
        d.scrollPaused = false
      })
      return true
    } catch (err) {
      const e = err as RpcErrorShape
      if (e?.data?.cascadeId) {
        // Session was created before follow-up slash send failed; attach so it isn't orphaned
        attachToSession(e.data.cascadeId)
        void loadSessions()
      }
      const msg = formatRpcError(err)
      setChatError(msg)
      context.ui.toast.show({ title: "agy", message: msg, variant: "error" })
      return false
    } finally {
      setSending(false)
    }
  }

  // ---------- keymap layers (mode: "agy") ----------

  context.keymap.layer(() => ({
    mode: "agy",
    priority: 50,
    enabled: () => !dialogOpen(),
    commands: [
      { id: "agy.ctrl.new", bind: "ctrl+n", run: () => startNewSessionMode() },
      { id: "agy.ctrl.model", bind: "ctrl+m", run: () => void handlePickModel() },
      { id: "agy.ctrl.stop", bind: "ctrl+x", run: () => void handleStop() },
      {
        id: "agy.ctrl.proceed",
        bind: "ctrl+p",
        enabled: () => Boolean(snapshot()?.canProceed && !snapshot()?.isBusy),
        run: () => void handleProceed(),
      },
      {
        id: "agy.ctrl.list",
        bind: "ctrl+l",
        run: () => {
          if (!isWide()) {
            updatePane((d) => {
              d.showListOnNarrow = !d.showListOnNarrow
            })
            setFocusZone(pane.showListOnNarrow ? "list" : "composer")
          } else {
            setFocusZone((z) => (z === "list" ? "composer" : "list"))
          }
        },
      },
      {
        id: "agy.ctrl.refresh",
        bind: "ctrl+r",
        run: () => {
          void loadStatus()
          void loadSessions()
          void loadMetadata()
        },
      },
      { id: "agy.ctrl.copy", bind: "ctrl+y", run: () => handleCopyAttach() },
      {
        id: "agy.escape",
        bind: "escape",
        run: () => {
          if (focusZone() === "search") {
            setFocusZone("list")
            return
          }
          if (focusZone() === "composer") {
            setFocusZone(isWide() ? "chat" : "list")
            return
          }
          context.ui.router.navigate({ type: "home" })
        },
      },
      // Single-key shortcuts — strictly disabled while composer/search/dialog/approval active
      {
        id: "agy.nav.composer",
        bind: "i",
        enabled: singleKeyEnabled,
        run: () => {
          if (!isWide()) {
            updatePane((d) => {
              d.showListOnNarrow = false
            })
          }
          setFocusZone("composer")
        },
      },
      {
        id: "agy.nav.search",
        bind: "/",
        enabled: singleKeyEnabled,
        run: () => {
          if (!isWide()) {
            updatePane((d) => {
              d.showListOnNarrow = true
            })
          }
          setFocusZone("search")
        },
      },
      {
        id: "agy.nav.down",
        bind: "j",
        enabled: singleKeyEnabled,
        run: () => {
          if (focusZone() === "list") {
            setSelectedIdx((i) => Math.min(Math.max(0, sessions().length - 1), i + 1))
          } else {
            updatePane((d) => {
              d.scrollPaused = true
            })
            scrollboxRef?.scrollBy(3)
          }
        },
      },
      {
        id: "agy.nav.up",
        bind: "k",
        enabled: singleKeyEnabled,
        run: () => {
          if (focusZone() === "list") {
            setSelectedIdx((i) => Math.max(0, i - 1))
          } else {
            updatePane((d) => {
              d.scrollPaused = true
            })
            scrollboxRef?.scrollBy(-3)
          }
        },
      },
      {
        id: "agy.nav.arrow-down",
        bind: "down",
        enabled: singleKeyEnabled,
        run: () => {
          if (focusZone() === "list") {
            setSelectedIdx((i) => Math.min(Math.max(0, sessions().length - 1), i + 1))
          } else {
            updatePane((d) => {
              d.scrollPaused = true
            })
            scrollboxRef?.scrollBy(3)
          }
        },
      },
      {
        id: "agy.nav.arrow-up",
        bind: "up",
        enabled: singleKeyEnabled,
        run: () => {
          if (focusZone() === "list") {
            setSelectedIdx((i) => Math.max(0, i - 1))
          } else {
            updatePane((d) => {
              d.scrollPaused = true
            })
            scrollboxRef?.scrollBy(-3)
          }
        },
      },
      {
        id: "agy.nav.pgup",
        bind: "pageup",
        enabled: singleKeyEnabled,
        run: () => {
          updatePane((d) => {
            d.scrollPaused = true
          })
          scrollboxRef?.scrollBy(-1, "viewport")
        },
      },
      {
        id: "agy.nav.pgdn",
        bind: "pagedown",
        enabled: singleKeyEnabled,
        run: () => scrollboxRef?.scrollBy(1, "viewport"),
      },
      {
        id: "agy.nav.top",
        bind: "g",
        enabled: singleKeyEnabled,
        run: () => {
          updatePane((d) => {
            d.scrollPaused = true
          })
          scrollboxRef?.scrollTo(0)
        },
      },
      {
        id: "agy.nav.bottom",
        bind: "shift+g",
        enabled: singleKeyEnabled,
        run: () => {
          updatePane((d) => {
            d.scrollPaused = false
          })
          scrollboxRef?.scrollBy(Number.MAX_SAFE_INTEGER)
        },
      },
      {
        id: "agy.nav.open",
        bind: "return",
        enabled: () => singleKeyEnabled() && focusZone() === "list",
        run: () => {
          const s = sessions()[selectedIdx()]
          if (s) attachToSession(s.cascadeId)
        },
      },
      {
        id: "agy.nav.open-enter",
        bind: "enter",
        enabled: () => singleKeyEnabled() && focusZone() === "list",
        run: () => {
          const s = sessions()[selectedIdx()]
          if (s) attachToSession(s.cascadeId)
        },
      },
      {
        id: "agy.nav.new",
        bind: "n",
        enabled: singleKeyEnabled,
        run: () => startNewSessionMode(),
      },
      {
        id: "agy.nav.model",
        bind: "m",
        enabled: singleKeyEnabled,
        run: () => void handlePickModel(),
      },
      {
        id: "agy.nav.proceed",
        bind: "p",
        enabled: () => singleKeyEnabled() && Boolean(snapshot()?.canProceed && !snapshot()?.isBusy),
        run: () => void handleProceed(),
      },
      {
        id: "agy.nav.stop",
        bind: "s",
        enabled: singleKeyEnabled,
        run: () => void handleStop(),
      },
      {
        id: "agy.nav.delete",
        bind: "d",
        enabled: singleKeyEnabled,
        run: () => {
          const target = focusZone() === "list" ? sessions()[selectedIdx()] : null
          void handleDeleteSession(target)
        },
      },
      {
        id: "agy.nav.copy",
        bind: "c",
        enabled: singleKeyEnabled,
        run: () => {
          const target = focusZone() === "list" ? sessions()[selectedIdx()] : null
          handleCopyAttach(target?.cascadeId)
        },
      },
      {
        id: "agy.nav.scope",
        bind: "f",
        enabled: singleKeyEnabled,
        run: () => {
          const dir = canonicalDir()
          const next: "cwd" | "all" = scope() === "cwd" ? "all" : "cwd"
          void updatePrefs((d) => {
            d.filterModeByDir[dir] = next
          })
        },
      },
      {
        id: "agy.nav.refresh",
        bind: "r",
        enabled: singleKeyEnabled,
        run: () => {
          void loadStatus()
          void loadSessions()
          void loadMetadata()
        },
      },
      {
        id: "agy.nav.toggle-pane",
        bind: "tab",
        enabled: singleKeyEnabled,
        run: () => {
          if (!isWide()) {
            updatePane((d) => {
              d.showListOnNarrow = !d.showListOnNarrow
            })
            setFocusZone(pane.showListOnNarrow ? "list" : "chat")
          } else {
            setFocusZone((z) => (z === "list" ? "chat" : "list"))
          }
        },
      },
      {
        id: "agy.nav.quit",
        bind: "q",
        enabled: singleKeyEnabled,
        run: () => context.ui.router.navigate({ type: "home" }),
      },
    ],
  }))

  const gwBannerText = () => {
    const st = gatewayStatus()
    if (!st) return ""
    if (!st.connected) return `agy acp unavailable: ${st.error || "unreachable"} — verify \`agy --version\` / \`agy acp --login\` then [r]`
    if (!st.upstreamHealthy) return "agy acp disconnected — verify `agy --version` / `agy acp --login`"
    return ""
  }

  return (
    <box
      flexDirection="column"
      width="100%"
      height="100%"
      backgroundColor={context.theme.background.base}
    >
      {/* Top gateway warning banner if offline / degraded */}
      <Show when={gwBannerText()}>
        <box
          flexDirection="row"
          flexShrink={0}
          justifyContent="space-between"
          width="100%"
          paddingLeft={1}
          paddingRight={1}
          backgroundColor={context.theme.background.feedback.warning.base}
        >
          <text fg={context.theme.text.feedback.warning.base}>
            {truncate(gwBannerText(), termWidth() - 12)}
          </text>
          <text
            fg={context.theme.text.action.primary.base}
            onMouseDown={() => {
              void loadStatus()
              void loadSessions()
            }}
          >
            {"[r] Retry"}
          </text>
        </box>
      </Show>

      {/* Main layout: side-by-side on wide terminals, switched view on narrow terminals */}
      <box flexDirection="row" flexGrow={1} minHeight={0} width="100%">
        <Show when={isWide() || pane.showListOnNarrow}>
          <SessionList
            sessions={sessions}
            loading={sessionsLoading}
            error={sessionsError}
            workspaceDir={canonicalDir}
            scope={scope}
            searchQuery={() => pane.searchQuery}
            searchFocused={searchFocused}
            selectedIndex={selectedIdx}
            activeCascadeId={activeCascadeId}
            cachedModelBySession={() => pane.cachedModelBySession}
            width={listWidth}
            height={termHeight}
            focused={() => focusZone() === "list" || focusZone() === "search"}
            onSelectIndex={(idx) => setSelectedIdx(idx)}
            onOpenSession={(s) => attachToSession(s.cascadeId)}
            onNewSession={startNewSessionMode}
            onDeleteSession={(s) => void handleDeleteSession(s)}
            onCopyAttach={(s) => handleCopyAttach(s.cascadeId)}
            onToggleScope={() => {
              const dir = canonicalDir()
              const next: "cwd" | "all" = scope() === "cwd" ? "all" : "cwd"
              void updatePrefs((d) => {
                d.filterModeByDir[dir] = next
              })
            }}
            onSearchChange={(q) =>
              updatePane((d) => {
                d.searchQuery = q
              })
            }
            onSearchBlur={() => setFocusZone("list")}
            onFocusSearch={() => setFocusZone("search")}
            onRefresh={() => {
              void loadStatus()
              void loadSessions()
            }}
          />
        </Show>

        <Show when={isWide() || !pane.showListOnNarrow}>
          <box flexDirection="column" flexGrow={1} minHeight={0} width={chatWidth()} height="100%">
            <ChatView
              snapshot={snapshot}
              activeCascadeId={activeCascadeId}
              workspaceDir={canonicalDir}
              modelLabel={() => currentModelDisplay().label}
              isModelOverride={() => currentModelDisplay().isOverride}
              loading={chatLoading}
              error={chatError}
              scrollPaused={() => pane.scrollPaused}
              syntaxStyle={syntaxStyle}
              width={chatWidth}
              onScrollRef={(el) => {
                scrollboxRef = el
              }}
              onResumeFollow={() => {
                updatePane((d) => {
                  d.scrollPaused = false
                })
                scrollboxRef?.scrollBy(Number.MAX_SAFE_INTEGER)
              }}
              onLoadMoreHistory={() => void handleLoadHistory()}
              onProceed={() => void handleProceed()}
              onStop={() => void handleStop()}
              onPickModel={() => void handlePickModel()}
              onCopyAttach={() => handleCopyAttach()}
            />

            <ApprovalOverlay
              interaction={pendingApproval}
              submitting={approvalSubmitting}
              error={approvalError}
              width={chatWidth}
              onSubmit={handleSubmitApproval}
              onDialogStateChange={setDialogOpen}
            />

            <Composer
              draft={currentDraft}
              focused={composerFocused}
              busy={() => Boolean(snapshot()?.isBusy)}
              sending={sending}
              hasActiveSession={() => Boolean(activeCascadeId())}
              slashCommands={slashCommands}
              width={chatWidth}
              onDraftChange={setCurrentDraft}
              onSubmit={handleComposerSubmit}
              onFocus={() => setFocusZone("composer")}
              onBlur={() => setFocusZone("chat")}
            />
          </box>
        </Show>
      </box>

      {/* Bottom status bar */}
      <box
        flexDirection="row"
        flexShrink={0}
        justifyContent="space-between"
        width="100%"
        paddingLeft={1}
        paddingRight={1}
        backgroundColor={context.theme.background.raised.base}
      >
        <text fg={context.theme.text.faint}>
          {truncate(
            `${shortDirName(canonicalDir())} · ${focusZone()} · ${isWide() ? "Ctrl+L list" : "Ctrl+L sessions/chat"} · i compose · Esc back`,
            Math.max(20, termWidth() - 24)
          )}
        </text>
        <text fg={context.theme.text.faint}>
          {gatewayStatus()?.connected
            ? `agy acp v${gatewayStatus()?.gatewayVersion || "?"} · ${gatewayStatus()?.summary.totalActive ?? 0}`
            : "agy offline"}
        </text>
      </box>
    </box>
  )
}
