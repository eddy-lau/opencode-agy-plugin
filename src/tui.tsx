import { Plugin } from "@opencode/plugin/tui"
import { Show, createSignal } from "solid-js"
import { formatRpcError, type RpcPendingInteraction, type RpcSessionSummary } from "./rpc.ts"
import { AgyApp } from "./ui/AgyApp.tsx"
import { AgyPendingActionSlot } from "./ui/PendingActionSlot.tsx"
import { AgyHomeFooterSlot, AgyPromptFooterSlot, AgySidebarSlot } from "./ui/StatusSlots.tsx"
import { TrafficPane, type TrafficPanePreset } from "./ui/TrafficPane.tsx"
import {
  canonicalizeDir,
  createTypedAgyRpc,
  formatShortAge,
  truncate,
} from "./ui/rpc-client.ts"

const PICKER_NEW_VALUE = "__agy_new__"
const PICKER_BOARD_VALUE = "__agy_board__"
const TRAFFIC_PANEL_NAME = "agy.traffic"
const APPROVAL_CUSTOM_VALUE = "__agy_custom__"
const APPROVAL_SKIP_VALUE = "__agy_skip__"

function statusTag(s: RpcSessionSummary): string {
  switch (s.resolvedStatus) {
    case "ACTION":
      return "[ACTION]"
    case "RUNNING":
      return "[RUN]"
    case "ERROR":
      return "[ERR]"
    default:
      return "[IDLE]"
  }
}

/**
 * OpenCode V2 TUI plugin for Antigravity CLI (`agy acp`) sessions.
 *
 * Strictly a UI frontend for display and explicit user input — all agent reasoning,
 * tool execution, approvals, and compaction stay inside Antigravity (`agy`).
 *
 * - `/agy [new|<id>]`: opens OpenCode's native `dialog.select` session picker and
 *   attaches/creates sessions directly inside OpenCode's 100% built-in session view
 *   backed by the `agy/*` provider.
 * - `/agy-board [new|<id>]`: preserves the optional custom full-screen multi-session board.
 * - `/agy-approve`: opens a modal to explicitly answer a pending `agy` approval or question.
 * - `/agy-traffic [all|session|gateway|aisdk|noise|full|clear|close]`: opens the native
 *   `session.panel` pane streaming raw prompt & response traffic between `agy` and the plugin.
 * - `prompt.footer.status`: read-only `agy:<cascade>` indicator (only shown on `agy/*` models).
 * - `sidebar.content` & `home.footer.status`: live gateway/cascade status & quick navigation.
 */
export default Plugin.define({
  id: "agy.tui",
  setup(context) {
    const rpc = createTypedAgyRpc(context.client, () => context.location ?? context.data.location.default())

    const resolveWorkspaceDir = () =>
      canonicalizeDir((context.location ?? context.data.location.default())?.directory)

    const currentSessionID = (): string | undefined => {
      const route = context.ui.router.current()
      return route.type === "session" ? route.sessionID : undefined
    }

    const openNativeSession = async (cascadeId?: string) => {
      const workspaceDir = resolveWorkspaceDir()
      try {
        const res = await rpc.sessionAttachNative({
          ...(cascadeId ? { cascadeId } : {}),
          workspaceDir,
        })
        context.ui.router.navigate({ type: "session", sessionID: res.sessionID })
        if (cascadeId) {
          const short = cascadeId.slice(0, 8)
          const detail =
            typeof res.stepCount === "number" && res.stepCount > 0
              ? ` (${res.stepCount} steps · ${res.resolvedStatus ?? "IDLE"})`
              : ""
          context.ui.toast.show({
            title: "Antigravity",
            message: res.created
              ? `Attached cascade ${short}${detail}`
              : `Switched to cascade ${short}`,
            variant: "info",
            duration: 3000,
          })
        } else {
          context.ui.toast.show({
            title: "Antigravity",
            message: "New agy session ready (model: agy/default)",
            variant: "success",
            duration: 2500,
          })
        }
      } catch (err) {
        context.ui.toast.show({
          title: "Antigravity",
          message: formatRpcError(err),
          variant: "error",
        })
      }
    }

    const openSessionPicker = async (rawArg?: string) => {
      const arg = (rawArg ?? "").trim()
      const workspaceDir = resolveWorkspaceDir()

      if (arg.toLowerCase() === "new") {
        await openNativeSession()
        return
      }
      if (arg.toLowerCase() === "board") {
        context.ui.router.navigate({ type: "plugin", name: "agy-board" })
        return
      }

      let sessions: RpcSessionSummary[] = []
      try {
        const res = await rpc.sessionsList({ workspaceDir, scope: "all" })
        sessions = res.sessions
      } catch (err) {
        context.ui.toast.show({
          title: "Antigravity CLI (agy acp) unavailable",
          message: formatRpcError(err),
          variant: "error",
        })
        return
      }

      // Direct attach when user passed `/agy <cascade-id-prefix>`
      if (arg) {
        const lower = arg.toLowerCase()
        const exact = sessions.find((s) => s.cascadeId.toLowerCase() === lower)
        const prefix =
          exact ||
          sessions.find((s) => s.cascadeId.toLowerCase().startsWith(lower)) ||
          sessions.find((s) => s.title.toLowerCase().includes(lower))
        if (prefix) {
          await openNativeSession(prefix.cascadeId)
          return
        }
        context.ui.toast.show({
          title: "Antigravity",
          message: `No cascade matching "${arg}". Opening session picker…`,
          variant: "warning",
          duration: 2500,
        })
      }

      const options: Array<{
        title: string
        value: string
        category?: string
        description?: string
        footer?: string
      }> = [
        {
          title: "+ New agy session",
          value: PICKER_NEW_VALUE,
          category: "Actions",
          description: "Start a new native OpenCode session backed by agy/default",
        },
        {
          title: "Open full /agy-board dashboard",
          value: PICKER_BOARD_VALUE,
          category: "Actions",
          description: "Multi-session split board with full transcript & approval overlay",
        },
      ]

      // Current-workspace matches first, then other workspaces
      const ordered = [...sessions].sort((a, b) => {
        const aLocal = (a.cwdMatchRank ?? 0) > 0 ? 1 : 0
        const bLocal = (b.cwdMatchRank ?? 0) > 0 ? 1 : 0
        if (aLocal !== bLocal) return bLocal - aLocal
        return String(b.lastModifiedTime).localeCompare(String(a.lastModifiedTime))
      })

      for (const s of ordered) {
        const ws = s.repoName || s.workspaceName || ""
        const branch = s.currentBranch ? `@${s.currentBranch}` : ""
        const meta = [ws + branch, `${s.stepCount} steps`, s.cascadeId.slice(0, 8)]
          .filter(Boolean)
          .join(" · ")
        options.push({
          title: `${statusTag(s)} ${truncate(s.title, 64)}`,
          value: s.cascadeId,
          category: (s.cwdMatchRank ?? 0) > 0 ? "Current Workspace" : "Other Workspaces",
          description: meta,
          footer: formatShortAge(s.lastModifiedTime),
        })
      }

      const picked = await context.ui.dialog.select<string>({
        title: "Antigravity CLI (agy) Sessions",
        placeholder: "Filter sessions by title, repo, or ID…",
        options,
      })

      if (!picked) return
      if (picked === PICKER_NEW_VALUE) {
        await openNativeSession()
        return
      }
      if (picked === PICKER_BOARD_VALUE) {
        context.ui.router.navigate({ type: "plugin", name: "agy-board" })
        return
      }
      await openNativeSession(picked)
    }

    const [trafficPreset, setTrafficPreset] = createSignal<TrafficPanePreset>({ version: 0 })

    const handleTrafficCommand = async (rawArg?: string) => {
      const tokens = (rawArg ?? "")
        .trim()
        .toLowerCase()
        .split(/\s+/)
        .filter(Boolean)

      if (tokens.includes("close") || tokens.includes("off")) {
        context.ui.panel.close()
        return
      }

      if (tokens.includes("clear")) {
        const sid = currentSessionID()
        const clearAll = tokens.includes("all") || !sid
        try {
          const res = await rpc.trafficClear(clearAll ? {} : { sessionID: sid })
          context.ui.toast.show({
            title: "Antigravity traffic",
            message: clearAll
              ? `Cleared ${res.cleared} traffic entr${res.cleared === 1 ? "y" : "ies"}`
              : `Cleared ${res.cleared} session traffic entr${res.cleared === 1 ? "y" : "ies"}`,
            variant: "info",
            duration: 2200,
          })
        } catch (err) {
          context.ui.toast.show({
            title: "Antigravity traffic",
            message: formatRpcError(err),
            variant: "error",
          })
        }
        return
      }

      const patch: Partial<Omit<TrafficPanePreset, "version">> = {}
      let presentation: "panel" | "fullscreen" | undefined

      for (const tok of tokens) {
        if (tok === "all") patch.scope = "all"
        else if (tok === "session" || tok === "ses") patch.scope = "session"
        else if (tok === "acp" || tok === "gateway" || tok === "gw") patch.layer = "acp"
        else if (tok === "aisdk" || tok === "sdk") patch.layer = "aisdk"
        else if (tok === "both") patch.layer = "all"
        else if (tok === "noise") patch.includeNoise = true
        else if (tok === "quiet") patch.includeNoise = false
        else if (tok === "full" || tok === "fullscreen") presentation = "fullscreen"
        else if (tok === "pane" || tok === "panel") presentation = "panel"
      }

      if (Object.keys(patch).length > 0) {
        setTrafficPreset((prev) => ({ ...patch, version: prev.version + 1 }))
      }

      const opened = context.ui.panel.open(
        TRAFFIC_PANEL_NAME,
        presentation ? { presentation } : undefined,
      )
      if (!opened) {
        context.ui.toast.show({
          title: "Antigravity traffic",
          message: "Open a session first — /agy-traffic opens in the session pane (use /agy)",
          variant: "warning",
          duration: 3000,
        })
      }
    }

    // Track pending hydration timers so they clean up cleanly on plugin unload.
    const hydrationTimers = new Set<ReturnType<typeof setTimeout>>()

    const ensureFormHydrated = (sessionID: string, expectedFormID?: string) => {
      if (!sessionID) return
      const runSync = () => {
        const list = context.data.session.form.list(sessionID)
        if (expectedFormID && list?.some((f) => f.id === expectedFormID)) return
        if (!expectedFormID && list && list.length > 0) return
        context.data.session.form.invalidate(sessionID)
        void context.data.session.form.sync(sessionID).catch(() => {})
      }
      queueMicrotask(runSync)
      const timer = setTimeout(() => {
        hydrationTimers.delete(timer)
        runSync()
      }, 350)
      timer.unref?.()
      hydrationTimers.add(timer)
    }

    const answerOpenCodeForm = async (
      sessionID: string,
      form: NonNullable<ReturnType<typeof context.data.session.form.list>>[number],
    ): Promise<boolean> => {
      const answer: Record<string, string | string[]> = {}
      for (const field of form.fields) {
        if (field.type === "external") continue
        const title = field.title || form.title || "Approval"
        const desc = field.description?.trim() || ""

        if (field.type === "string" || field.type === "multiselect") {
          const fieldOpts = "options" in field && Array.isArray(field.options) ? field.options : []
          if (fieldOpts.length > 0) {
            const options: Array<{ title: string; value: string; description?: string; category?: string }> =
              fieldOpts.map((opt) => ({
                title: opt.label || opt.value,
                value: opt.value,
                ...(opt.description ? { description: opt.description } : {}),
                category: desc ? truncate(desc.replace(/\s+/g, " "), 72) : undefined,
              }))
            if ("custom" in field && field.custom) {
              options.push({
                title: "Type a custom response…",
                value: APPROVAL_CUSTOM_VALUE,
                description: "Send custom instructions to agy",
                category: "Other",
              })
            }
            const picked = await context.ui.dialog.select<string>({
              title,
              placeholder: desc ? truncate(desc.replace(/\s+/g, " "), 72) : "Choose an option…",
              options,
            })
            if (!picked) return false
            let chosen = picked
            if (picked === APPROVAL_CUSTOM_VALUE) {
              const typed = await context.ui.dialog.prompt({
                title,
                description: desc || undefined,
                placeholder: "Type your response…",
              })
              if (!typed || !typed.trim()) return false
              chosen = typed.trim()
            }
            answer[field.key] = field.type === "multiselect" ? [chosen] : chosen
            continue
          }
        }

        const typed = await context.ui.dialog.prompt({
          title,
          description: desc || undefined,
          placeholder: "Type your response…",
        })
        if (typed === undefined) return false
        answer[field.key] = field.type === "multiselect" ? [typed] : typed
      }

      await context.data.session.form.reply({
        sessionID,
        formID: form.id,
        answer,
      })
      return true
    }

    const answerAgyInteractionDirect = async (
      cascadeId: string,
      pi: RpcPendingInteraction,
    ): Promise<boolean> => {
      const title = pi.title?.trim() || `${pi.type.replace(/_/g, " ")} approval`
      const risk = [pi.riskLevel?.trim(), pi.riskReason?.trim()].filter(Boolean).join(" · ")
      const summaryLine = [risk ? `[${risk}]` : "", pi.target?.trim(), pi.description?.trim()]
        .filter(Boolean)
        .join(" — ")

      const rawOptions =
        pi.options.length > 0
          ? pi.options
          : [
              { id: "1", text: "Allow", isDeny: false, scope: 1 },
              { id: "5", text: "Deny", isDeny: true, scope: 0 },
            ]

      const options: Array<{ title: string; value: string; description?: string; category?: string }> =
        rawOptions.map((opt) => {
          const hints: string[] = []
          if (opt.id === pi.defaultOptionId) hints.push("Default")
          if (opt.isDeny) hints.push("Deny")
          return {
            title: opt.text || opt.id,
            value: `opt:${opt.id}`,
            ...(hints.length > 0 ? { description: hints.join(" · ") } : {}),
            category: summaryLine ? truncate(summaryLine, 72) : undefined,
          }
        })

      if (pi.hasWriteIn) {
        options.push({
          title: pi.writeInLabel || "Type a custom response…",
          value: APPROVAL_CUSTOM_VALUE,
          description: "Send custom instructions to agy",
          category: "Actions",
        })
      }
      options.push({
        title: "Skip",
        value: APPROVAL_SKIP_VALUE,
        description: "Skip without selecting an option",
        category: "Actions",
      })

      const picked = await context.ui.dialog.select<string>({
        title,
        placeholder: summaryLine ? truncate(summaryLine, 72) : "Choose an option…",
        options,
      })
      if (!picked) return false

      if (picked === APPROVAL_SKIP_VALUE) {
        await rpc.submitInteraction({
          cascadeId,
          trajectoryId: pi.trajectoryId || undefined,
          stepIndex: pi.stepIndex,
          substepIndex: pi.substepIndex,
          type: pi.type,
          skipped: true,
          target: pi.target,
        })
        return true
      }

      if (picked === APPROVAL_CUSTOM_VALUE) {
        const typed = await context.ui.dialog.prompt({
          title,
          description: summaryLine || undefined,
          placeholder: "Tell agy what to do instead…",
        })
        if (!typed || !typed.trim()) return false
        await rpc.submitInteraction({
          cascadeId,
          trajectoryId: pi.trajectoryId || undefined,
          stepIndex: pi.stepIndex,
          substepIndex: pi.substepIndex,
          type: pi.type,
          optionId: "__write_in__",
          allow: false,
          scope: 0,
          target: pi.target,
          writeInResponse: typed.trim(),
        })
        return true
      }

      const optId = picked.replace(/^opt:/, "")
      const matched = rawOptions.find((o) => o.id === optId)
      const deny = Boolean(matched?.isDeny) || /\b(deny|reject)\b/i.test(matched?.text || "")
      await rpc.submitInteraction({
        cascadeId,
        trajectoryId: pi.trajectoryId || undefined,
        stepIndex: pi.stepIndex,
        substepIndex: pi.substepIndex,
        type: pi.type,
        optionId: matched?.id ?? optId,
        allow: !deny,
        scope: matched?.scope ?? (deny ? 0 : 1),
        target: pi.target,
      })
      return true
    }

    const openApprovalDialog = async (explicitSessionID?: string) => {
      const sid = explicitSessionID || currentSessionID()
      if (!sid) {
        context.ui.toast.show({
          title: "Antigravity",
          message: "Open a session first to answer pending approvals",
          variant: "warning",
          duration: 2500,
        })
        return
      }

      try {
        context.data.session.form.invalidate(sid)
        const [, pending] = await Promise.all([
          context.data.session.form.sync(sid).catch(() => {}),
          rpc.pendingInteractionGet({ sessionID: sid }).catch(() => null),
        ])

        // Path A: prefer replying to OpenCode's live native form so questionTool.execute() settles cleanly.
        const forms = context.data.session.form.list(sid)
        const firstForm = forms?.[0]
        if (firstForm) {
          try {
            const replied = await answerOpenCodeForm(sid, firstForm)
            if (replied) {
              context.ui.toast.show({
                title: "Antigravity",
                message: "Submitted approval response",
                variant: "success",
                duration: 2000,
              })
            }
            return
          } catch (err) {
            // If form was stale or failed, fall through to direct gateway submission when available.
            if (!pending?.interaction && !pending?.proceedArtifactUri) throw err
          }
        }

        // Path B: direct ACP interaction or plan proceed fallback.
        if (pending?.cascadeId && pending.interaction) {
          const submitted = await answerAgyInteractionDirect(pending.cascadeId, pending.interaction)
          if (submitted) {
            context.ui.toast.show({
              title: "Antigravity",
              message: "Submitted approval to agy",
              variant: "success",
              duration: 2000,
            })
          }
          return
        }

        if (pending?.cascadeId && pending.proceedArtifactUri) {
          const artifactName = pending.proceedArtifactUri.split("/").filter(Boolean).pop() || "plan"
          const picked = await context.ui.dialog.select<string>({
            title: "Plan ready to proceed",
            placeholder: artifactName,
            options: [
              { title: "Proceed with plan", value: "proceed", description: "Approve the plan and let agy execute" },
              { title: "Wait (reply with feedback)", value: "wait", description: "Keep paused to reply in chat" },
            ],
          })
          if (picked === "proceed") {
            await rpc.proceed({
              cascadeId: pending.cascadeId,
              proceedArtifactUri: pending.proceedArtifactUri,
            })
            context.ui.toast.show({
              title: "Antigravity",
              message: "Proceeding with agy plan",
              variant: "success",
              duration: 2000,
            })
          }
          return
        }

        context.ui.toast.show({
          title: "Antigravity",
          message: "No pending approval for this session",
          variant: "info",
          duration: 2200,
        })
      } catch (err) {
        context.ui.toast.show({
          title: "Antigravity",
          message: formatRpcError(err),
          variant: "error",
        })
      }
    }

    // Work around @opencode/client dropping `form.created` when `!event.location` or hitting #59759 sync races.
    const unsubFormHydration = context.data.listen(({ details: event }) => {
      if (event.type !== "form.created") return
      const form = event.data?.form
      const sid = form?.sessionID
      if (!sid || sid === "global") return
      ensureFormHydrated(sid, form.id)
    })

    const unsubApprovalPending = rpc.on("approval.pending", (event) => {
      const here = context.location?.directory
      if (here && event.location?.directory && event.location.directory !== here) return
      const sid = event.data.sessionID
      if (!sid) return
      ensureFormHydrated(sid)
      const label =
        event.data.interaction?.title ||
        event.data.interaction?.type ||
        (event.data.proceedArtifactUri ? "Plan ready to proceed" : "Approval required")
      const target = event.data.interaction?.target
      void context.attention.notify({
        title: "Antigravity approval needed",
        message: target ? `${label}: ${target}` : label,
        notification: { when: "blurred" },
        sound: { name: "permission", when: "blurred" },
      })
    })

    const unregisterRoute = context.ui.router.register({
      name: "agy-board",
      render: (input) => <AgyApp initialData={input.data} />,
    })

    const unregisterTrafficPanel = context.ui.slot({
      append: "session.panel",
      render: (panel) => (
        <Show when={panel.name === TRAFFIC_PANEL_NAME}>
          <TrafficPane panel={panel} preset={trafficPreset} />
        </Show>
      ),
    })

    const unregisterComposerTop = context.ui.slot({
      append: "session.composer.top",
      render: (input) => (
        <AgyPendingActionSlot
          sessionID={input.sessionID}
          onOpenApproval={(sid) => void openApprovalDialog(sid)}
        />
      ),
    })

    const unregisterPromptFooter = context.ui.slot({
      append: "prompt.footer.status",
      render: (input) => <AgyPromptFooterSlot {...input} />,
    })

    const unregisterSidebar = context.ui.slot({
      append: "sidebar.content",
      render: (input) => <AgySidebarSlot sessionID={input.sessionID} />,
    })

    const unregisterFooter = context.ui.slot({
      append: "home.footer.status",
      render: () => <AgyHomeFooterSlot />,
    })

    context.keymap.layer(() => ({
      mode: "global",
      priority: 10,
      commands: [
        {
          id: "agy.open",
          title: "Antigravity: open agy session (native)",
          group: "Antigravity",
          description: "Pick or create a live Antigravity CLI (agy acp) session in OpenCode's native UI",
          palette: true,
          suggested: true,
          slash: { name: "agy", arguments: true },
          run: (input) => void openSessionPicker(input),
        },
        {
          id: "agy.new",
          title: "Antigravity: new agy session",
          group: "Antigravity",
          description: "Start a new native OpenCode session backed by agy/default (agy acp)",
          palette: true,
          run: () => void openNativeSession(),
        },
        {
          id: "agy.approve",
          title: "Antigravity: answer pending approval",
          group: "Antigravity",
          description: "Open a modal to approve, deny, or respond to a pending agy permission or question",
          palette: true,
          slash: { name: "agy-approve" },
          run: () => void openApprovalDialog(),
        },
        {
          id: "agy.traffic",
          title: "Antigravity: open raw ACP traffic pane",
          group: "Antigravity",
          description:
            "Open the OpenCode side pane showing raw ACP JSON-RPC & AI SDK traffic between agy and the plugin",
          palette: true,
          slash: { name: "agy-traffic", arguments: true },
          run: (input) => void handleTrafficCommand(input),
        },
        {
          id: "agy.board",
          title: "Antigravity: open custom /agy-board dashboard",
          group: "Antigravity",
          description: "Open the full-screen multi-session Antigravity CLI dashboard",
          palette: true,
          slash: { name: "agy-board", arguments: true },
          run: (input) => {
            const arg = (input ?? "").trim()
            context.ui.router.navigate({
              type: "plugin",
              name: "agy-board",
              data: arg ? { arg } : undefined,
            })
          },
        },
      ],
    }))

    return () => {
      for (const timer of hydrationTimers) clearTimeout(timer)
      hydrationTimers.clear()
      unsubFormHydration()
      unsubApprovalPending()
      unregisterRoute()
      unregisterTrafficPanel()
      unregisterComposerTop()
      unregisterPromptFooter()
      unregisterSidebar()
      unregisterFooter()
    }
  },
})
