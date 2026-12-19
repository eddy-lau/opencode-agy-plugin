import { Plugin } from "@opencode/plugin/tui"
import { formatRpcError, type RpcSessionSummary } from "./rpc.ts"
import { MgyApp } from "./ui/MgyApp.tsx"
import { MgyHomeFooterSlot, MgyPromptFooterSlot, MgySidebarSlot } from "./ui/StatusSlots.tsx"
import {
  canonicalizeDir,
  createTypedMgyRpc,
  formatShortAge,
  truncate,
} from "./ui/rpc-client.ts"

const PICKER_NEW_VALUE = "__mgy_new__"
const PICKER_BOARD_VALUE = "__mgy_board__"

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
 * OpenCode V2 TUI plugin for Multigravity (`mgy`) / Antigravity CLI sessions.
 *
 * - `/mgy [new|<id>]`: opens OpenCode's native `dialog.select` session picker and
 *   attaches/creates sessions directly inside OpenCode's 100% built-in session view
 *   backed by the `mgy/*` provider.
 * - `/mgy-board [new|<id>]`: preserves the optional custom full-screen multi-session board.
 * - `/mgy-auto [on|off|global|menu]`: toggles permission auto-approve for `mgy/*` sessions.
 * - `prompt.footer.status`: clickable `mgy:ask` / `mgy:auto` pill (only shown on `mgy/*` models).
 * - `sidebar.content` & `home.footer.status`: live gateway/cascade status & quick controls.
 */
export default Plugin.define({
  id: "mgy.tui",
  setup(context) {
    const rpc = createTypedMgyRpc(context.client, () => context.location ?? context.data.location.default())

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
            title: "Multigravity",
            message: res.created
              ? `Attached cascade ${short}${detail}`
              : `Switched to cascade ${short}`,
            variant: "info",
            duration: 3000,
          })
        } else {
          context.ui.toast.show({
            title: "Multigravity",
            message: "New agy session ready (model: mgy/default)",
            variant: "success",
            duration: 2500,
          })
        }
      } catch (err) {
        context.ui.toast.show({
          title: "Multigravity",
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
        context.ui.router.navigate({ type: "plugin", name: "mgy-board" })
        return
      }

      let sessions: RpcSessionSummary[] = []
      try {
        const res = await rpc.sessionsList({ workspaceDir, scope: "all" })
        sessions = res.sessions
      } catch (err) {
        context.ui.toast.show({
          title: "Multigravity gateway offline",
          message: formatRpcError(err),
          variant: "error",
        })
        return
      }

      // Direct attach when user passed `/mgy <cascade-id-prefix>`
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
          title: "Multigravity",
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
          description: "Start a new native OpenCode session backed by mgy/default",
        },
        {
          title: "Open full /mgy-board dashboard",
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
        title: "Multigravity (agy) Sessions",
        placeholder: "Filter cascades by title, repo, or ID…",
        options,
      })

      if (!picked) return
      if (picked === PICKER_NEW_VALUE) {
        await openNativeSession()
        return
      }
      if (picked === PICKER_BOARD_VALUE) {
        context.ui.router.navigate({ type: "plugin", name: "mgy-board" })
        return
      }
      await openNativeSession(picked)
    }

    const handleAutoApproveCommand = async (rawArg?: string) => {
      const arg = (rawArg ?? "").trim().toLowerCase()
      const sid = currentSessionID()

      try {
        const current = await rpc.autoApproveGet(sid ? { sessionID: sid } : {})

        if (arg === "menu" || arg === "settings") {
          const picked = await context.ui.dialog.select<string>({
            title: "Multigravity Auto-Approve Permissions",
            placeholder: "Choose session or global auto-approve setting…",
            options: [
              ...(sid
                ? [
                    {
                      title: `This session: ON${current.sessionEnabled === true ? " (active)" : ""}`,
                      value: "session:on",
                      category: "Current Session",
                      description: "Auto-approve permission & command prompts in this session only",
                    },
                    {
                      title: `This session: OFF${current.sessionEnabled === false ? " (active)" : ""}`,
                      value: "session:off",
                      category: "Current Session",
                      description: "Prompt interactively via OpenCode's native question modal",
                    },
                  ]
                : []),
              {
                title: `Global default: ON${current.globalEnabled ? " (active)" : ""}`,
                value: "global:on",
                category: "Global Default",
                description: "Auto-approve permissions by default across all mgy sessions",
              },
              {
                title: `Global default: OFF${!current.globalEnabled ? " (active)" : ""}`,
                value: "global:off",
                category: "Global Default",
                description: "Ask interactively by default across all mgy sessions",
              },
            ],
          })
          if (!picked) return
          const [scopePart, valPart] = picked.split(":")
          const scope = scopePart === "global" ? "global" : "session"
          const enabled = valPart === "on"
          const next = await rpc.autoApproveSet({
            ...(sid ? { sessionID: sid } : {}),
            enabled,
            scope,
          })
          context.ui.toast.show({
            title: "Multigravity permissions",
            message: `Auto-approve ${next.effective ? "ON" : "OFF"} (${scope})`,
            variant: next.effective ? "warning" : "info",
            duration: 2500,
          })
          return
        }

        const tokens = arg ? arg.split(/\s+/) : []
        let scope: "session" | "global" = sid ? "session" : "global"
        let enabled: boolean

        if (tokens[0] === "global") {
          scope = "global"
          enabled =
            tokens[1] === "on" || tokens[1] === "true"
              ? true
              : tokens[1] === "off" || tokens[1] === "false"
                ? false
                : !current.globalEnabled
        } else if (tokens[0] === "on" || tokens[0] === "true") {
          enabled = true
        } else if (tokens[0] === "off" || tokens[0] === "false") {
          enabled = false
        } else {
          enabled = !current.effective
        }

        const next = await rpc.autoApproveSet({
          ...(sid ? { sessionID: sid } : {}),
          enabled,
          scope,
        })
        context.ui.toast.show({
          title: "Multigravity permissions",
          message: next.effective
            ? `Auto-approve ON (${scope === "global" ? "global default" : "this session"})`
            : `Auto-approve OFF (${scope === "global" ? "global default" : "this session"})`,
          variant: next.effective ? "warning" : "info",
          duration: 2500,
        })
      } catch (err) {
        context.ui.toast.show({
          title: "Multigravity",
          message: formatRpcError(err),
          variant: "error",
        })
      }
    }

    const unregisterRoute = context.ui.router.register({
      name: "mgy-board",
      render: (input) => <MgyApp initialData={input.data} />,
    })

    const unregisterPromptFooter = context.ui.slot({
      append: "prompt.footer.status",
      render: (input) => <MgyPromptFooterSlot {...input} />,
    })

    const unregisterSidebar = context.ui.slot({
      append: "sidebar.content",
      render: (input) => <MgySidebarSlot sessionID={input.sessionID} />,
    })

    const unregisterFooter = context.ui.slot({
      append: "home.footer.status",
      render: () => <MgyHomeFooterSlot />,
    })

    context.keymap.layer(() => ({
      mode: "global",
      priority: 10,
      commands: [
        {
          id: "mgy.open",
          title: "Multigravity: open agy session (native)",
          group: "Multigravity",
          description: "Pick or create a live Multigravity (agy) cascade in OpenCode's native session UI",
          palette: true,
          suggested: true,
          slash: { name: "mgy", arguments: true },
          run: (input) => void openSessionPicker(input),
        },
        {
          id: "mgy.new",
          title: "Multigravity: new agy session",
          group: "Multigravity",
          description: "Start a new native OpenCode session backed by mgy/default",
          palette: true,
          run: () => void openNativeSession(),
        },
        {
          id: "mgy.auto-approve",
          title: "Multigravity: toggle auto-approve permissions",
          group: "Multigravity",
          description: "Toggle auto-approve for mgy permissions/commands (on | off | global | menu)",
          palette: true,
          slash: { name: "mgy-auto", arguments: true },
          run: (input) => void handleAutoApproveCommand(input),
        },
        {
          id: "mgy.board",
          title: "Multigravity: open custom /mgy-board dashboard",
          group: "Multigravity",
          description: "Open the full-screen multi-session Multigravity dashboard",
          palette: true,
          slash: { name: "mgy-board", arguments: true },
          run: (input) => {
            const arg = (input ?? "").trim()
            context.ui.router.navigate({
              type: "plugin",
              name: "mgy-board",
              data: arg ? { arg } : undefined,
            })
          },
        },
      ],
    }))

    return () => {
      unregisterRoute()
      unregisterPromptFooter()
      unregisterSidebar()
      unregisterFooter()
    }
  },
})
