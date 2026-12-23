import { Plugin } from "@opencode/plugin/tui"
import { Show, Switch, Match, createEffect, createSignal } from "solid-js"
import { formatRpcError, type RpcPendingInteraction, type RpcSessionSummary } from "./rpc.ts"
import { ArtifactPane, type ArtifactPanePreset } from "./ui/ArtifactPane.tsx"
import { copyToClipboard } from "./ui/clipboard.ts"
import { buildOpenCodeImportPayload } from "./ui/history-import.ts"
import { AgyPendingActionSlot } from "./ui/PendingActionSlot.tsx"
import {
  AgyHomeFooterSlot,
  AgyPromptFooterSlot,
  AgySidebarSlot,
  getSharedGatewayStatus,
} from "./ui/StatusSlots.tsx"
import { TrafficPane, type TrafficPanePreset } from "./ui/TrafficPane.tsx"
import {
  canonicalizeDir,
  createTypedAgyRpc,
  formatShortAge,
  truncate,
} from "./ui/rpc-client.ts"

const PICKER_NEW_VALUE = "__agy_new__"
const TRAFFIC_PANEL_NAME = "agy.traffic"
const ARTIFACT_PANEL_NAME = "agy.artifact"
const APPROVAL_CUSTOM_VALUE = "__agy_custom__"
const APPROVAL_PERSIST_VALUE = "__agy_persist__"
const APPROVAL_SKIP_PERMS_VALUE = "__agy_skip_perms__"
const SKIP_PERMS_TOKENS = new Set(["dangerously-skip-permissions", "--dangerously-skip-permissions"])
const SKIP_PERMS_OFF_TOKENS = new Set(["off", "disable", "disabled", "false", "0"])
const SKIP_PERMS_ON_TOKENS = new Set(["on", "enable", "enabled", "true", "1"])

function parseAgyCommandArgs(rawArg?: string): {
  skipPermissions?: boolean
  rest: string
} {
  const tokens = (rawArg ?? "").trim().split(/\s+/).filter(Boolean)
  const flagIdx = tokens.findIndex((t) => SKIP_PERMS_TOKENS.has(t.toLowerCase()))
  if (flagIdx === -1) {
    return { rest: tokens.join(" ") }
  }
  const remaining = [...tokens]
  remaining.splice(flagIdx, 1)

  let skipPermissions = true
  const modifier = remaining[flagIdx]?.toLowerCase()
  if (modifier && SKIP_PERMS_OFF_TOKENS.has(modifier)) {
    skipPermissions = false
    remaining.splice(flagIdx, 1)
  } else if (modifier && SKIP_PERMS_ON_TOKENS.has(modifier)) {
    skipPermissions = true
    remaining.splice(flagIdx, 1)
  }

  return { skipPermissions, rest: remaining.join(" ") }
}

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
 * - `/agy [new|<id>|dangerously-skip-permissions [off]]`: opens OpenCode's native
 *   `dialog.select` session picker (or restarts the single `agy acp` subprocess with/without
 *   Google's official `--dangerously-skip-permissions` flag) and attaches/creates sessions
 *   directly inside OpenCode's 100% built-in session view backed by the `agy/*` provider.
 * - `/agy-mode [default|accept-edits|auto|plan]`: opens a mode picker or switches
 *   official `agy acp` mode directly (synced 1-to-1 with `Shift+Tab` and `Ctrl+T`).
 * - `/agy-approve`: opens a modal to explicitly answer a pending `agy` approval or question.
 * - `/agy-traffic [all|session|acp|aisdk|noise|full|clear|close]`: opens the native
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

    const resolveProjectId = async (workspaceDir: string): Promise<string> => {
      try {
        const curSid = currentSessionID()
        if (curSid) {
          const curSess = context.data.session.get(curSid)
          if (curSess?.projectID) return String(curSess.projectID)
        }
      } catch {}
      try {
        const listed = await context.client.session.list({ directory: workspaceDir, limit: 1 } as never)
        const first = (listed as { data?: Array<{ projectID?: string }> } | undefined)?.data?.[0]
        if (first?.projectID) return String(first.projectID)
      } catch {}
      try {
        const projects = await context.client.project.list()
        const arr = Array.isArray(projects)
          ? projects
          : Array.isArray((projects as { data?: unknown[] } | undefined)?.data)
            ? ((projects as { data: unknown[] }).data)
            : []
        const canonWs = canonicalizeDir(workspaceDir)
        for (const proj of arr) {
          const rec = proj as { id?: string; worktree?: string; sandboxes?: string[] }
          if (!rec?.id) continue
          if (rec.worktree && canonicalizeDir(rec.worktree) === canonWs) return String(rec.id)
          if (Array.isArray(rec.sandboxes) && rec.sandboxes.some((s) => canonicalizeDir(s) === canonWs)) {
            return String(rec.id)
          }
        }
      } catch {}
      return "global"
    }

    const openNativeSession = async (cascadeId?: string) => {
      const workspaceDir = resolveWorkspaceDir()
      try {
        // Option B (primary): import prior `agy` turns directly as native OpenCode multi-turn messages
        // via `context.client.experimental.session.import`, with automatic fallback to Option A below.
        if (cascadeId && typeof context.client.experimental?.session?.import === "function") {
          try {
            const prepared = await rpc.sessionHistoryPrepare({ cascadeId, workspaceDir })
            if (prepared.existingSessionID) {
              context.ui.router.navigate({ type: "session", sessionID: prepared.existingSessionID })
              context.ui.toast.show({
                title: "Antigravity",
                message: `Switched to cascade ${cascadeId.slice(0, 8)}`,
                variant: "info",
                duration: 2800,
              })
              return
            }

            if (prepared.messages.length > 0) {
              const projectID = await resolveProjectId(prepared.workspaceDir)
              const payload = buildOpenCodeImportPayload(prepared, { projectID })
              const imported = await context.client.experimental.session.import(payload as never)
              const importedId = String(imported.id)
              await rpc.sessionBindImported({
                sessionID: importedId,
                cascadeId: prepared.cascadeId,
                workspaceDir: prepared.workspaceDir,
                title: prepared.title,
                mode: prepared.mode,
                lastStepCount: prepared.totalSteps,
                lastMessageCount: prepared.totalMessages,
                isBusy: prepared.isBusy,
                hasPendingInteraction: prepared.hasPendingInteraction,
                resolvedStatus: prepared.resolvedStatus,
              })
              context.ui.router.navigate({ type: "session", sessionID: importedId })
              const short = cascadeId.slice(0, 8)
              context.ui.toast.show({
                title: "Antigravity",
                message: `Imported cascade ${short} (${prepared.messages.length} items · ${prepared.resolvedStatus})`,
                variant: "info",
                duration: 3000,
              })
              return
            }
          } catch (importErr) {
            // Automatic Option A fallback if `experimental.session.import` rejects or drifts
            console.warn(
              `[agy.tui] native session import unavailable, falling back to replay recap: ${
                importErr instanceof Error ? importErr.message : String(importErr)
              }`,
            )
          }
        }

        // Option A fallback (or brand-new empty session): server creates session + read-only history recap if idle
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

    const setSkipPermissions = async (enabled: boolean): Promise<boolean> => {
      try {
        const res = await rpc.skipPermissionsSet({ enabled })
        if (res.skipPermissions) {
          context.ui.toast.show({
            title: "Antigravity (--dangerously-skip-permissions)",
            message: res.restarted
              ? "agy acp restarted with --dangerously-skip-permissions (all prompts bypassed)"
              : "Already running with --dangerously-skip-permissions",
            variant: "warning",
            duration: 3800,
          })
        } else {
          context.ui.toast.show({
            title: "Antigravity",
            message: res.restarted
              ? "Normal agy acp permissions restored"
              : "Already using normal interactive permissions",
            variant: "info",
            duration: 2800,
          })
        }
        return true
      } catch (err) {
        context.ui.toast.show({
          title: "Antigravity",
          message: formatRpcError(err),
          variant: "error",
        })
        return false
      }
    }

    const openSessionPicker = async (rawArg?: string) => {
      const parsed = parseAgyCommandArgs(rawArg)
      const arg = parsed.rest
      const workspaceDir = resolveWorkspaceDir()

      if (parsed.skipPermissions !== undefined) {
        const ok = await setSkipPermissions(parsed.skipPermissions)
        if (!ok) return
        if (!arg) {
          if (!parsed.skipPermissions) return
          const inAgySession = Boolean(
            currentSessionID() && context.ui.model.current()?.providerID === "agy",
          )
          if (inAgySession) return
        }
      }

      if (arg.toLowerCase() === "new") {
        await openNativeSession()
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

      const skipPermsActive = parsed.skipPermissions ?? Boolean(getSharedGatewayStatus()?.skipPermissions)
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
          description: skipPermsActive
            ? "Start a new native OpenCode session backed by agy/default (--dangerously-skip-permissions)"
            : "Start a new native OpenCode session backed by agy/default",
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

      const sessionById = new Map(ordered.map((s) => [s.cascadeId, s]))

      let pendingAction: { kind: "delete" | "fork"; cascadeId: string } | null = null
      const picked = await context.ui.dialog.select<string>({
        title: skipPermsActive
          ? "Antigravity CLI (agy) Sessions [skip-perms]"
          : "Antigravity CLI (agy) Sessions",
        placeholder: "Filter sessions by title, repo, or ID…",
        options,
        actions: [
          {
            bind: "ctrl+f",
            title: "Fork",
            side: "left",
            selection: "required",
            onTrigger: (val) => {
              if (!val || val === PICKER_NEW_VALUE) return
              pendingAction = { kind: "fork", cascadeId: val }
              context.ui.dialog.clear()
            },
          },
          {
            bind: "ctrl+y",
            title: "Copy cmd",
            side: "left",
            selection: "required",
            onTrigger: (val) => {
              if (!val || val === PICKER_NEW_VALUE) return
              const cmd = skipPermsActive
                ? `agy --dangerously-skip-permissions --resume ${val}`
                : `agy --resume ${val}`
              const ok = copyToClipboard(cmd)
              context.ui.toast.show({
                title: "Antigravity",
                message: ok ? `Copied: ${cmd}` : cmd,
                variant: ok ? "success" : "info",
                duration: 2400,
              })
            },
          },
          {
            bind: "ctrl+d",
            title: "Delete",
            side: "right",
            selection: "required",
            onTrigger: (val) => {
              if (!val || val === PICKER_NEW_VALUE) return
              pendingAction = { kind: "delete", cascadeId: val }
              context.ui.dialog.clear()
            },
          },
        ],
      })

      if (pendingAction) {
        const act = pendingAction as { kind: "delete" | "fork"; cascadeId: string }
        const target = sessionById.get(act.cascadeId)
        const short = act.cascadeId.slice(0, 8)
        if (act.kind === "fork") {
          try {
            const forked = await rpc.sessionForkCascade({
              cascadeId: act.cascadeId,
              workspaceDir,
            })
            context.ui.toast.show({
              title: "Antigravity",
              message: `Forked ${short} → ${forked.cascadeId.slice(0, 8)}`,
              variant: "success",
              duration: 2400,
            })
            await openNativeSession(forked.cascadeId)
          } catch (err) {
            context.ui.toast.show({
              title: "Antigravity fork failed",
              message: formatRpcError(err),
              variant: "error",
            })
          }
          return
        }
        if (act.kind === "delete") {
          const confirmed = await context.ui.dialog.confirm({
            title: "Delete Antigravity conversation?",
            message: `Permanently remove "${truncate(target?.title || short, 56)}" (${short}) from Antigravity CLI?`,
            label: { confirm: "Delete", cancel: "Cancel" },
          })
          if (confirmed) {
            try {
              await rpc.sessionDelete({ cascadeId: act.cascadeId })
              context.ui.toast.show({
                title: "Antigravity",
                message: `Deleted conversation ${short}`,
                variant: "info",
                duration: 2400,
              })
            } catch (err) {
              context.ui.toast.show({
                title: "Antigravity delete failed",
                message: formatRpcError(err),
                variant: "error",
              })
            }
          }
          await openSessionPicker()
          return
        }
      }

      if (!picked) return
      if (picked === PICKER_NEW_VALUE) {
        await openNativeSession()
        return
      }
      await openNativeSession(picked)
    }

    const [localAgentMap, setLocalAgentMap] = createSignal<Record<string, string>>({})
    const savedNonPlanVariantBySession = new Map<string, "accept-edits" | "auto" | undefined>()
    let suppressVariantTrackUntil = 0
    let pendingExpectedVariant: {
      sessionID: string
      variant: "accept-edits" | "auto" | undefined
      expiresAt: number
    } | null = null
    let agentCycleInFlight = false

    const setLocalAgent = (sid: string, agent: string) => {
      setLocalAgentMap((prev) => (prev[sid] === agent ? prev : { ...prev, [sid]: agent }))
    }

    const suppressVariantTrack = (ms = 800) => {
      suppressVariantTrackUntil = Math.max(suppressVariantTrackUntil, Date.now() + ms)
    }

    const getCurrentAgent = (sid: string): string =>
      (context.data.session.get(sid)?.agent || localAgentMap()[sid] || "build").toLowerCase()

    const setVariantSafely = (variant: "accept-edits" | "auto" | undefined) => {
      if (context.ui.model.current()?.providerID !== "agy") return
      suppressVariantTrack()
      try {
        context.ui.model.variant.set(variant)
      } catch {
        // non-fatal if current route/model has no variants
      }
    }

    const armExpectedVariant = (
      sid: string | undefined,
      variant: "accept-edits" | "auto" | undefined,
    ) => {
      if (!sid) return
      suppressVariantTrack()
      pendingExpectedVariant = { sessionID: sid, variant, expiresAt: Date.now() + 1000 }
    }

    const syncServerModelVariant = async (
      sid: string | undefined,
      variant: "accept-edits" | "auto" | undefined,
    ) => {
      const cur = context.ui.model.current()
      if (!sid || cur?.providerID !== "agy") return
      armExpectedVariant(sid, variant)
      await context.client.session
        .switchModel({
          sessionID: sid,
          model: {
            providerID: "agy",
            id: cur.modelID || "default",
            ...(variant ? { variant } : {}),
          },
        })
        .catch(() => {})
      setVariantSafely(variant)
    }

    const syncOpenCodeUiForMode = async (sid: string | undefined, modeId: string) => {
      if (context.ui.model.current()?.providerID !== "agy") return
      const curAgent = sid ? getCurrentAgent(sid) : "build"
      suppressVariantTrack()
      if (modeId === "plan") {
        if (sid && curAgent !== "plan") {
          const curVar = context.ui.model.current()?.variant
          savedNonPlanVariantBySession.set(
            sid,
            curVar === "accept-edits" || curVar === "auto" ? curVar : undefined,
          )
        }
        armExpectedVariant(sid, undefined)
        await syncServerModelVariant(sid, undefined)
        if (sid && curAgent !== "plan") {
          armExpectedVariant(sid, undefined)
          await context.client.session.switchAgent({ sessionID: sid, agent: "plan" }).catch(() => {})
          setLocalAgent(sid, "plan")
        }
        setVariantSafely(undefined)
        return
      }
      const nextVariant = modeId === "accept-edits" || modeId === "auto" ? modeId : undefined
      if (sid) savedNonPlanVariantBySession.set(sid, nextVariant)
      armExpectedVariant(sid, nextVariant)
      if (sid && curAgent === "plan") {
        await context.client.session.switchAgent({ sessionID: sid, agent: "build" }).catch(() => {})
        setLocalAgent(sid, "build")
      }
      await syncServerModelVariant(sid, nextVariant)
    }

    const handleModeCommand = async (rawArg?: string) => {
      const arg = (rawArg ?? "").trim().toLowerCase()
      const sid = currentSessionID()

      let modesRes
      try {
        modesRes = await rpc.modesList(sid ? { sessionID: sid } : {})
      } catch (err) {
        context.ui.toast.show({
          title: "Antigravity mode",
          message: formatRpcError(err),
          variant: "error",
        })
        return
      }

      const curModel = context.ui.model.current()
      const curAgent = sid ? getCurrentAgent(sid) : ""
      const currentMode =
        curModel?.providerID === "agy"
          ? curAgent === "plan"
            ? "plan"
            : curModel.variant === "accept-edits" || curModel.variant === "auto"
              ? curModel.variant
              : "default"
          : modesRes.currentModeId || "default"

      let chosenModeId = ""
      if (arg) {
        const match = modesRes.modes.find(
          (m) => m.id.toLowerCase() === arg || m.name.toLowerCase() === arg,
        )
        if (!match) {
          context.ui.toast.show({
            title: "Antigravity mode",
            message: `Unknown mode "${arg}". Expected: ${modesRes.modes.map((m) => m.id).join(", ")}`,
            variant: "warning",
            duration: 3000,
          })
          return
        }
        chosenModeId = match.id
      } else {
        const picked = await context.ui.dialog.select<string>({
          title: "Antigravity CLI Mode (agy acp)",
          placeholder: "Select mode (Shift+Tab: Build/Plan · Ctrl+T: default/accept-edits/auto)…",
          current: currentMode,
          options: modesRes.modes.map((m) => ({
            title: m.id === currentMode ? `${m.name} (${m.id}) · current` : `${m.name} (${m.id})`,
            value: m.id,
            description: m.description,
          })),
        })
        if (!picked) return
        chosenModeId = picked
      }

      try {
        const res = await rpc.modeSet({
          ...(sid ? { sessionID: sid } : {}),
          modeId: chosenModeId,
        })
        await syncOpenCodeUiForMode(sid, res.modeId)
        context.ui.toast.show({
          title: "Antigravity mode",
          message: res.applied
            ? `Mode set to ${res.modeId}`
            : `Mode queued: ${res.modeId} (applies on first turn)`,
          variant: "success",
          duration: 2400,
        })
      } catch (err) {
        context.ui.toast.show({
          title: "Antigravity mode",
          message: formatRpcError(err),
          variant: "error",
        })
      }
    }

    const handleEffortCommand = async (rawArg?: string) => {
      const arg = (rawArg ?? "").trim().toLowerCase()
      const sid = currentSessionID()

      let info
      try {
        info = await rpc.thoughtLevelList(sid ? { sessionID: sid } : {})
      } catch (err) {
        context.ui.toast.show({
          title: "Antigravity thinking level",
          message: formatRpcError(err),
          variant: "error",
        })
        return
      }

      let chosen = ""
      if (arg) {
        const match = info.options.find(
          (o) => o.value.toLowerCase() === arg || o.name.toLowerCase() === arg,
        )
        chosen = match ? match.value : arg
      } else {
        const picked = await context.ui.dialog.select<string>({
          title: "Antigravity Thinking Level (thought_level)",
          placeholder: "Select reasoning effort for this agy session…",
          current: info.currentValue || undefined,
          options: info.options.map((o) => ({
            title: o.value === info.currentValue ? `${o.name} (${o.value}) · current` : `${o.name} (${o.value})`,
            value: o.value,
            ...(o.description ? { description: o.description } : {}),
          })),
        })
        if (!picked) return
        chosen = picked
      }

      try {
        const res = await rpc.thoughtLevelSet({
          ...(sid ? { sessionID: sid } : {}),
          value: chosen,
        })
        context.ui.toast.show({
          title: "Antigravity thinking level",
          message: res.applied
            ? `Thinking level set to ${res.value}`
            : `Thinking level queued: ${res.value} (applies on first turn)`,
          variant: "success",
          duration: 2400,
        })
      } catch (err) {
        context.ui.toast.show({
          title: "Antigravity thinking level",
          message: formatRpcError(err),
          variant: "error",
        })
      }
    }

    const handlePermissionsCommand = async () => {
      let rules
      try {
        rules = await rpc.permissionsList()
      } catch (err) {
        context.ui.toast.show({
          title: "Antigravity permissions",
          message: formatRpcError(err),
          variant: "error",
        })
        return
      }

      const options: Array<{
        title: string
        value: string
        category: string
        description?: string
      }> = []
      for (const r of rules.allow) {
        options.push({ title: r, value: `allow:${r}`, category: "Allow", description: "Select to remove rule" })
      }
      for (const r of rules.deny) {
        options.push({ title: r, value: `deny:${r}`, category: "Deny", description: "Select to remove rule" })
      }
      for (const r of rules.ask) {
        options.push({ title: r, value: `ask:${r}`, category: "Ask", description: "Select to remove rule" })
      }

      if (options.length === 0) {
        context.ui.toast.show({
          title: "Antigravity permissions",
          message: `No saved allow/deny/ask rules in ${rules.path}`,
          variant: "info",
          duration: 3000,
        })
        return
      }

      const picked = await context.ui.dialog.select<string>({
        title: `Antigravity Permissions (${options.length} rules)`,
        placeholder: `Filter rules in ${rules.path} (Enter to remove)…`,
        options,
      })
      if (!picked) return

      const sep = picked.indexOf(":")
      const bucket = picked.slice(0, sep) as "allow" | "deny" | "ask"
      const rule = picked.slice(sep + 1)
      const confirmed = await context.ui.dialog.confirm({
        title: "Remove permission rule?",
        message: `Remove "${rule}" from permissions.${bucket} in ${rules.path}?`,
        label: { confirm: "Remove", cancel: "Cancel" },
      })
      if (!confirmed) {
        await handlePermissionsCommand()
        return
      }

      try {
        const res = await rpc.permissionRemove({ bucket, rule })
        context.ui.toast.show({
          title: "Antigravity permissions",
          message: res.removed
            ? `Removed ${rule} from ${bucket} (agy acp will reload when idle)`
            : `Rule "${rule}" was not found`,
          variant: res.removed ? "success" : "info",
          duration: 2800,
        })
      } catch (err) {
        context.ui.toast.show({
          title: "Antigravity permissions",
          message: formatRpcError(err),
          variant: "error",
        })
      }
      await handlePermissionsCommand()
    }

    const handleLoginCommand = async (rawArg?: string) => {
      const arg = (rawArg ?? "").trim().toLowerCase()
      let st
      try {
        st = await rpc.status()
      } catch (err) {
        context.ui.toast.show({
          title: "Antigravity login",
          message: formatRpcError(err),
          variant: "error",
        })
        return
      }

      const methods =
        st.authMethods && st.authMethods.length > 0
          ? st.authMethods
          : [
              { id: "oauth-personal", name: "Continue with Google", description: "Sign in with Google in your browser" },
              { id: "gemini-api-key", name: "Gemini API key", description: "Authenticate using a Gemini Developer API key" },
              { id: "agent-platform", name: "Gemini Enterprise Agent Platform", description: "Use Application Default Credentials" },
            ]

      let methodId = ""
      if (arg) {
        const match = methods.find(
          (m) => m.id.toLowerCase() === arg || m.name.toLowerCase().includes(arg),
        )
        methodId = match ? match.id : arg
      } else {
        const picked = await context.ui.dialog.select<string>({
          title: "Antigravity Sign In (agy acp)",
          placeholder: "Choose authentication method (SSH? Run `agy acp --login` in a terminal)…",
          options: methods.map((m) => ({
            title: `${m.name} (${m.id})`,
            value: m.id,
            ...(m.description ? { description: m.description } : {}),
          })),
        })
        if (!picked) return
        methodId = picked
      }

      let apiKey: string | undefined
      if (methodId === "gemini-api-key") {
        const typed = await context.ui.dialog.prompt({
          title: "Gemini API Key",
          description: "Leave blank to use GEMINI_API_KEY from the environment",
          placeholder: "Paste Gemini API key (optional)…",
        })
        if (typed === undefined) return
        if (typed.trim()) apiKey = typed.trim()
      }

      context.ui.toast.show({
        title: "Antigravity login",
        message: `Authenticating via ${methodId}…`,
        variant: "info",
        duration: 3000,
      })
      try {
        await rpc.authLogin({ methodId, ...(apiKey ? { apiKey } : {}) })
        context.ui.toast.show({
          title: "Antigravity login",
          message: `Signed in via ${methodId}`,
          variant: "success",
          duration: 2800,
        })
      } catch (err) {
        context.ui.toast.show({
          title: "Antigravity login failed",
          message: `${formatRpcError(err)} (over SSH, run \`agy acp --login\`)`,
          variant: "error",
          duration: 4500,
        })
      }
    }

    const handleLogoutCommand = async () => {
      const confirmed = await context.ui.dialog.confirm({
        title: "Sign out of Antigravity?",
        message: "Clear cached Antigravity CLI credentials via official ACP `logout`?",
        label: { confirm: "Sign out", cancel: "Cancel" },
      })
      if (!confirmed) return
      try {
        await rpc.authLogout()
        context.ui.toast.show({
          title: "Antigravity",
          message: "Signed out of Antigravity CLI (run /agy-login to sign back in)",
          variant: "info",
          duration: 3000,
        })
      } catch (err) {
        context.ui.toast.show({
          title: "Antigravity logout failed",
          message: formatRpcError(err),
          variant: "error",
        })
      }
    }

    const [trafficPreset, setTrafficPreset] = createSignal<TrafficPanePreset>({ version: 0 })
    const [artifactPreset, setArtifactPreset] = createSignal<ArtifactPanePreset>({ version: 0 })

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

    const FILE_VIEWER_COMMAND_ID = "fileviewer.view"
    const FILE_VIEWER_CLOSE_COMMAND_ID = "fileviewer.close"
    const hasFileViewer = () =>
      context.keymap.commands().some((c) => c.id === FILE_VIEWER_COMMAND_ID)

    const handleArtifactCommand = async (rawArg?: string) => {
      const tokens = (rawArg ?? "")
        .trim()
        .split(/\s+/)
        .filter(Boolean)
      const lowerTokens = tokens.map((t) => t.toLowerCase())

      if (lowerTokens.includes("close") || lowerTokens.includes("off")) {
        context.ui.panel.close()
        if (context.keymap.commands().some((c) => c.id === FILE_VIEWER_CLOSE_COMMAND_ID)) {
          context.keymap.dispatch(FILE_VIEWER_CLOSE_COMMAND_ID)
        }
        return
      }

      const sid = currentSessionID()
      if (!sid) {
        context.ui.toast.show({
          title: "Antigravity artifact",
          message: "Open an agy session first (use /agy)",
          variant: "warning",
          duration: 2800,
        })
        return
      }

      let presentation: "panel" | "fullscreen" | undefined
      let forceList = false
      let forceBuiltin = false
      const queryParts: string[] = []
      for (const tok of tokens) {
        const lower = tok.toLowerCase()
        if (lower === "full" || lower === "fullscreen") {
          presentation = "fullscreen"
          forceBuiltin = true
        } else if (lower === "builtin" || lower === "pane" || lower === "panel") {
          presentation = "panel"
          forceBuiltin = true
        } else if (lower === "list" || lower === "pick") {
          forceList = true
        } else {
          queryParts.push(tok)
        }
      }
      const query = queryParts.join(" ").trim()

      let listRes: Awaited<ReturnType<typeof rpc.artifactsList>>
      try {
        listRes = await rpc.artifactsList({ sessionID: sid })
      } catch (err) {
        context.ui.toast.show({
          title: "Antigravity artifact",
          message: formatRpcError(err),
          variant: "error",
        })
        return
      }

      if (!listRes.cascadeId) {
        context.ui.toast.show({
          title: "Antigravity artifact",
          message: "No active agy conversation in this session yet. Send a prompt or attach one via /agy.",
          variant: "info",
          duration: 3000,
        })
        return
      }

      const items = listRes.artifacts
      if (items.length === 0) {
        context.ui.toast.show({
          title: "Antigravity artifact",
          message: "No artifacts created yet in this agy conversation.",
          variant: "info",
          duration: 2600,
        })
        return
      }

      const fileViewerInstalled = hasFileViewer()

      const openArtifact = (
        item: (typeof items)[number],
        opts: { pres?: "panel" | "fullscreen"; builtin?: boolean } = {},
      ) => {
        if (fileViewerInstalled && !opts.builtin) {
          if (context.ui.panel.current()?.name === ARTIFACT_PANEL_NAME) {
            context.ui.panel.close()
          }
          context.keymap.dispatch(FILE_VIEWER_COMMAND_ID, item.path)
          return
        }
        setArtifactPreset((prev) => ({ name: item.name, version: prev.version + 1 }))
        const opened = context.ui.panel.open(
          ARTIFACT_PANEL_NAME,
          opts.pres ? { presentation: opts.pres } : undefined,
        )
        if (!opened) {
          context.ui.toast.show({
            title: "Antigravity artifact",
            message: "Unable to open artifact panel in this view.",
            variant: "warning",
            duration: 2600,
          })
        }
      }

      // Direct match when user passed `/artifact <name-or-prefix>`
      if (query) {
        const qLower = query.toLowerCase()
        const stripMd = (s: string) => s.toLowerCase().replace(/\.md$/i, "")
        const match =
          items.find((a) => a.name.toLowerCase() === qLower) ||
          items.find((a) => stripMd(a.name) === stripMd(qLower)) ||
          items.find((a) => a.name.toLowerCase().startsWith(qLower)) ||
          items.find((a) => a.name.toLowerCase().includes(qLower))
        if (match) {
          openArtifact(match, { pres: presentation, builtin: forceBuiltin })
          return
        }
        context.ui.toast.show({
          title: "Antigravity artifact",
          message: `No artifact matching "${query}". Showing all artifacts…`,
          variant: "warning",
          duration: 2400,
        })
      }

      // Single artifact opens immediately unless `/artifact list` was requested
      if (!forceList && items.length === 1) {
        openArtifact(items[0]!, { pres: presentation, builtin: forceBuiltin })
        return
      }

      const byName = new Map(items.map((a) => [a.name, a]))
      let pendingAction: { kind: "fullscreen" | "builtin"; name: string } | null = null
      const actions = fileViewerInstalled
        ? [
            {
              bind: "ctrl+a",
              title: "Built-in pane",
              side: "left" as const,
              selection: "required" as const,
              onTrigger: (val: string) => {
                if (!val) return
                pendingAction = { kind: "builtin", name: val }
                context.ui.dialog.clear()
              },
            },
            {
              bind: "ctrl+y",
              title: "Copy path",
              side: "left" as const,
              selection: "required" as const,
              onTrigger: (val: string) => {
                const target = val ? byName.get(val) : undefined
                if (!target) return
                const ok = copyToClipboard(target.path)
                context.ui.toast.show({
                  title: "Antigravity artifact",
                  message: ok ? `Copied: ${target.path}` : target.path,
                  variant: ok ? "success" : "info",
                  duration: 2400,
                })
              },
            },
          ]
        : [
            {
              bind: "ctrl+f",
              title: "Fullscreen",
              side: "left" as const,
              selection: "required" as const,
              onTrigger: (val: string) => {
                if (!val) return
                pendingAction = { kind: "fullscreen", name: val }
                context.ui.dialog.clear()
              },
            },
            {
              bind: "ctrl+y",
              title: "Copy path",
              side: "left" as const,
              selection: "required" as const,
              onTrigger: (val: string) => {
                const target = val ? byName.get(val) : undefined
                if (!target) return
                const ok = copyToClipboard(target.path)
                context.ui.toast.show({
                  title: "Antigravity artifact",
                  message: ok ? `Copied: ${target.path}` : target.path,
                  variant: ok ? "success" : "info",
                  duration: 2400,
                })
              },
            },
          ]

      const picked = await context.ui.dialog.select<string>({
        title: `Antigravity Artifacts (${listRes.cascadeId.slice(0, 8)})`,
        placeholder: fileViewerInstalled
          ? "Enter opens in file-viewer · filter by name or summary…"
          : "Filter artifacts by name or summary…",
        options: items.map((a) => ({
          title: a.requestFeedback ? `${a.name} [review]` : a.name,
          value: a.name,
          category: a.requestFeedback ? "Plans & Review" : a.kind === "binary" ? "Media & Files" : "Artifacts",
          description: a.summary
            ? truncate(a.summary, 88)
            : `${a.kind} · ${a.sizeBytes >= 1024 ? `${(a.sizeBytes / 1024).toFixed(1)}KB` : `${a.sizeBytes}B`}`,
          footer: formatShortAge(a.updatedAt),
        })),
        actions,
      })

      if (pendingAction) {
        const act = pendingAction as { kind: "fullscreen" | "builtin"; name: string }
        const target = byName.get(act.name)
        if (target) {
          openArtifact(target, {
            pres: act.kind === "fullscreen" ? "fullscreen" : undefined,
            builtin: true,
          })
        }
        return
      }
      if (!picked) return
      const target = byName.get(picked)
      if (!target) return
      openArtifact(target, { pres: presentation, builtin: forceBuiltin })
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

    const syncFormCleared = (sessionID: string) => {
      if (!sessionID) return
      const runSync = () => {
        context.data.session.form.invalidate(sessionID)
        void context.data.session.form.sync(sessionID).catch(() => {})
      }
      runSync()
      const timer = setTimeout(() => {
        hydrationTimers.delete(timer)
        runSync()
      }, 350)
      timer.unref?.()
      hydrationTimers.add(timer)
    }

    const cancelStaleFormsAndSync = async (sessionID: string) => {
      if (!sessionID) return
      const forms = context.data.session.form.list(sessionID) ?? []
      await Promise.allSettled(
        forms.map((form) =>
          context.data.session.form.cancel({
            sessionID,
            formID: form.id,
            message: "Resolved directly via Antigravity",
          }),
        ),
      )
      syncFormCleared(sessionID)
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
      const title =
        pi.type === "run_command"
          ? "Run this command?"
          : pi.title?.trim() || `${pi.type.replace(/_/g, " ")} approval`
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

      const allowOpts = rawOptions.filter((o) => !o.isDeny)
      const denyOpts = rawOptions.filter((o) => o.isDeny)
      const isStandardTwoChoice =
        rawOptions.length === 2 &&
        allowOpts.length === 1 &&
        denyOpts.length === 1 &&
        rawOptions.every((o) => (o.scope ?? (o.isDeny ? 0 : 1)) <= 1)

      const options: Array<{ title: string; value: string; description?: string; category?: string }> = []
      const category = summaryLine ? truncate(summaryLine, 72) : undefined
      const canOfferSkipPerms = allowOpts.length > 0 && !getSharedGatewayStatus()?.skipPermissions

      if (isStandardTwoChoice) {
        const allowOpt = allowOpts[0]!
        const denyOpt = denyOpts[0]!
        const allowTitle =
          pi.type === "run_command"
            ? "Yes, run command"
            : pi.type === "edit_file"
              ? "Yes, allow edit"
              : pi.type === "read_file"
                ? "Yes, allow reading"
                : pi.type === "fetch_url"
                  ? "Yes, allow URL"
                  : "Yes, allow"
        options.push({
          title: allowTitle,
          value: `opt:${allowOpt.id}`,
          description: "Allow once",
          category,
        })
        if (pi.persistRule) {
          options.push({
            title: pi.persistRule.label,
            value: APPROVAL_PERSIST_VALUE,
            description: pi.persistRule.description,
            category,
          })
        }
        if (canOfferSkipPerms) {
          options.push({
            title: "⚠ Dangerously skip permissions",
            value: APPROVAL_SKIP_PERMS_VALUE,
            description: "Restart agy acp with --dangerously-skip-permissions and continue immediately",
            category,
          })
        }
        options.push({
          title: "No, cancel",
          value: `opt:${denyOpt.id}`,
          description: "Deny",
          category,
        })
      } else {
        let insertedSkipPerms = false
        for (const opt of rawOptions) {
          if (canOfferSkipPerms && !insertedSkipPerms && opt.isDeny) {
            options.push({
              title: "⚠ Dangerously skip permissions",
              value: APPROVAL_SKIP_PERMS_VALUE,
              description: "Restart agy acp with --dangerously-skip-permissions and continue immediately",
              category,
            })
            insertedSkipPerms = true
          }
          const hints: string[] = []
          if (opt.id === pi.defaultOptionId) hints.push("Default")
          if (opt.isDeny) hints.push("Deny")
          options.push({
            title: opt.text || opt.id,
            value: `opt:${opt.id}`,
            ...(hints.length > 0 ? { description: hints.join(" · ") } : {}),
            category,
          })
        }
        if (canOfferSkipPerms && !insertedSkipPerms) {
          options.push({
            title: "⚠ Dangerously skip permissions",
            value: APPROVAL_SKIP_PERMS_VALUE,
            description: "Restart agy acp with --dangerously-skip-permissions and continue immediately",
            category,
          })
        }
      }

      options.push({
        title: pi.writeInLabel || "Type your own answer",
        value: APPROVAL_CUSTOM_VALUE,
        description: "Deny and tell agy what to do instead",
        category: "Other",
      })

      const picked = await context.ui.dialog.select<string>({
        title,
        placeholder: summaryLine ? truncate(summaryLine, 72) : "Choose an option…",
        options,
      })
      if (!picked) return false

      if (picked === APPROVAL_SKIP_PERMS_VALUE) {
        const allowOpt = allowOpts[0] ?? rawOptions[0]!
        await rpc.submitInteraction({
          cascadeId,
          trajectoryId: pi.trajectoryId || undefined,
          stepIndex: pi.stepIndex,
          substepIndex: pi.substepIndex,
          type: pi.type,
          optionId: allowOpt.id,
          allow: true,
          scope: allowOpt.scope ?? 1,
          target: pi.target,
          dangerouslySkipPermissions: true,
        })
        context.ui.toast.show({
          title: "Antigravity (--dangerously-skip-permissions)",
          message: "Restarted agy acp with --dangerously-skip-permissions and continuing",
          variant: "warning",
          duration: 3500,
        })
        return true
      }

      if (picked === APPROVAL_PERSIST_VALUE && pi.persistRule) {
        const allowOpt = allowOpts[0] ?? rawOptions[0]!
        await rpc.submitInteraction({
          cascadeId,
          trajectoryId: pi.trajectoryId || undefined,
          stepIndex: pi.stepIndex,
          substepIndex: pi.substepIndex,
          type: pi.type,
          optionId: allowOpt.id,
          allow: true,
          scope: allowOpt.scope ?? 1,
          target: pi.target,
          persistAllowRule: pi.persistRule.rule,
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
            await cancelStaleFormsAndSync(sid)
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
            await cancelStaleFormsAndSync(sid)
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

    // 1-to-1 mode invariant on `agy/*` sessions:
    // - `Shift+Tab` owns Build <-> Plan (keeps `agy/*` model pinned via `session.switchAgent`;
    //   entering Plan stashes the Build execution variant and clears the composer variant so Plan
    //   renders cleanly as `Plan · Antigravity (default)`; returning to Build restores the variant).
    // - `Ctrl+T` cycles execution permission levels (`default` / `accept-edits` / `auto`) in Build
    //   only, and is disabled while in Plan so contradictory `(Plan, accept-edits)` / `(Plan, auto)`
    //   states cannot occur.
    const cycleAgentKeepingAgyModel = async () => {
      if (agentCycleInFlight) return
      const sid = currentSessionID()
      if (!sid || context.ui.model.current()?.providerID !== "agy") return
      const loc = context.location ?? context.data.location.default()
      const agents = (context.data.location.agent.list(loc) ?? []).filter(
        (a) => (a.mode === "primary" || a.mode === "all") && !a.hidden,
      )
      if (agents.length < 2) return
      const currentAgent = getCurrentAgent(sid)
      const idx = agents.findIndex((a) => a.id.toLowerCase() === currentAgent)
      const next = agents[(idx >= 0 ? idx + 1 : 1) % agents.length]!
      const nextLower = next.id.toLowerCase()
      agentCycleInFlight = true
      suppressVariantTrack()
      try {
        if (nextLower === "plan" || nextLower === "agy-plan") {
          const curVar = context.ui.model.current()?.variant
          if (currentAgent !== "plan" && currentAgent !== "agy-plan") {
            savedNonPlanVariantBySession.set(
              sid,
              curVar === "accept-edits" || curVar === "auto" ? curVar : undefined,
            )
          }
          await syncServerModelVariant(sid, undefined)
          suppressVariantTrack()
          await context.client.session.switchAgent({ sessionID: sid, agent: next.id })
          setLocalAgent(sid, next.id)
          setVariantSafely(undefined)
          void rpc.modeSet({ sessionID: sid, modeId: "plan" }).catch(() => {})
        } else {
          const targetVariant: "accept-edits" | "auto" | undefined =
            nextLower === "accept-edits" || nextLower === "agy-accept-edits"
              ? "accept-edits"
              : nextLower === "auto" || nextLower === "agy-auto"
                ? "auto"
                : nextLower === "default" || nextLower === "agy-default"
                  ? undefined
                  : savedNonPlanVariantBySession.get(sid)
          armExpectedVariant(sid, targetVariant)
          await context.client.session.switchAgent({ sessionID: sid, agent: next.id })
          setLocalAgent(sid, next.id)
          await syncServerModelVariant(sid, targetVariant)
          void rpc.modeSet({ sessionID: sid, modeId: targetVariant ?? "default" }).catch(() => {})
        }
      } catch (err) {
        context.ui.toast.show({
          title: "Antigravity",
          message: formatRpcError(err),
          variant: "error",
        })
      } finally {
        agentCycleInFlight = false
      }
    }

    // Track the user's Build execution variant and keep Plan free of execution variants.
    createEffect(() => {
      const sid = currentSessionID()
      const cur = context.ui.model.current()
      if (!sid || cur?.providerID !== "agy") return
      const variant = cur.variant === "accept-edits" || cur.variant === "auto" ? cur.variant : undefined
      const agent = getCurrentAgent(sid)
      if (agent !== "plan") {
        if (Date.now() > suppressVariantTrackUntil) {
          savedNonPlanVariantBySession.set(sid, variant)
        }
        return
      }
      if (variant && Date.now() > suppressVariantTrackUntil && !agentCycleInFlight) {
        setVariantSafely(undefined)
      }
    })

    // Work around @opencode/client dropping `form.created` when `!event.location` or hitting #59759 sync races,
    // and re-apply our intended `agy/*` variant after OpenCode's TUI processes `session.agent.selected` /
    // `session.model.selected` SSE events (which otherwise clear the local variant draft).
    const unsubFormHydration = context.data.listen(({ details: event }) => {
      if (event.type === "session.agent.selected" || event.type === "session.model.selected") {
        if (
          pendingExpectedVariant &&
          Date.now() <= pendingExpectedVariant.expiresAt &&
          event.data?.sessionID === pendingExpectedVariant.sessionID
        ) {
          const target = pendingExpectedVariant.variant
          suppressVariantTrack(400)
          queueMicrotask(() => setVariantSafely(target))
        }
        return
      }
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

    const unsubApprovalCleared = rpc.on("approval.cleared", (event) => {
      const here = context.location?.directory
      if (here && event.location?.directory && event.location.directory !== here) return
      const sid = event.data.sessionID
      if (!sid) return
      syncFormCleared(sid)
    })

    const unregisterSessionPanel = context.ui.slot({
      append: "session.panel",
      render: (panel) => (
        <Switch>
          <Match when={panel.name === TRAFFIC_PANEL_NAME}>
            <TrafficPane panel={panel} preset={trafficPreset} />
          </Match>
          <Match when={panel.name === ARTIFACT_PANEL_NAME}>
            <ArtifactPane
              panel={panel}
              preset={artifactPreset}
              onPickArtifact={() => void handleArtifactCommand("list")}
            />
          </Match>
        </Switch>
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
      render: (input) => (
        <AgySidebarSlot
          sessionID={input.sessionID}
          onRestorePermissions={() => void setSkipPermissions(false)}
        />
      ),
    })

    const unregisterFooter = context.ui.slot({
      append: "home.footer.status",
      render: () => <AgyHomeFooterSlot />,
    })

    context.keymap.layer(() => {
      const candidate = context.keymap.shortcuts("agent.cycle")[0]
      const bindKey = candidate && /^[a-z0-9+_-]+$/i.test(candidate) ? candidate.toLowerCase() : "shift+tab"
      return {
        mode: "base",
        priority: 50,
        enabled: () => Boolean(currentSessionID() && context.ui.model.current()?.providerID === "agy"),
        commands: [
          {
            id: "agy.agent_cycle",
            title: "Antigravity: cycle primary agent (keep agy model)",
            group: "Antigravity",
            bind: bindKey,
            run: () => void cycleAgentKeepingAgyModel(),
          },
        ],
      }
    })

    // Disable Ctrl+T (`variant.cycle`) while in Plan mode on `agy/*` models so execution modes
    // cannot be toggled while planning. Non-`agy` models and Build mode are unaffected.
    context.keymap.layer(() => {
      const candidate = context.keymap.shortcuts("variant.cycle")[0]
      const bindKey = candidate && /^[a-z0-9+_-]+$/i.test(candidate) ? candidate.toLowerCase() : "ctrl+t"
      return {
        mode: "base",
        priority: 50,
        enabled: () => {
          const sid = currentSessionID()
          return Boolean(
            sid &&
              context.ui.model.current()?.providerID === "agy" &&
              getCurrentAgent(sid) === "plan",
          )
        },
        commands: [
          {
            id: "agy.plan_disable_variant_cycle",
            bind: bindKey,
            run: () => {},
          },
        ],
      }
    })

    context.keymap.layer(() => ({
      mode: "global",
      priority: 10,
      commands: [
        {
          id: "agy.open",
          title: "Antigravity: open agy session (native)",
          group: "Antigravity",
          description:
            "Pick or create a live agy acp session (/agy [new|<id>|dangerously-skip-permissions [off]])",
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
          id: "agy.mode",
          title: "Antigravity: set agy mode (default / accept-edits / auto / plan)",
          group: "Antigravity",
          description: "Switch official agy acp mode for the current session (also via Ctrl+T on agy/* models)",
          palette: true,
          slash: { name: "agy-mode", arguments: true },
          run: (input) => void handleModeCommand(input),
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
          id: "agy.artifact",
          title: "Antigravity: view session artifacts (/artifact)",
          group: "Antigravity",
          description:
            "Browse and read Markdown plans, walkthroughs, and other artifacts for the current agy conversation",
          palette: true,
          suggested: true,
          slash: { name: "artifact", aliases: ["agy-artifact"], arguments: true },
          run: (input) => void handleArtifactCommand(input),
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
          id: "agy.effort",
          title: "Antigravity: set thinking level (thought_level)",
          group: "Antigravity",
          description: "Pick or set official ACP reasoning effort (low / medium / high / xhigh)",
          palette: true,
          slash: { name: "agy-effort", aliases: ["agy-thought"], arguments: true },
          run: (input) => void handleEffortCommand(input),
        },
        {
          id: "agy.permissions",
          title: "Antigravity: manage saved permission rules",
          group: "Antigravity",
          description: "View and remove allow / deny / ask rules from ~/.gemini/antigravity-cli/settings.json",
          palette: true,
          slash: { name: "agy-permissions" },
          run: () => void handlePermissionsCommand(),
        },
        {
          id: "agy.login",
          title: "Antigravity: sign in (ACP authenticate)",
          group: "Antigravity",
          description: "Authenticate Antigravity CLI via official ACP authenticate (Google OAuth / API key / Enterprise)",
          palette: true,
          slash: { name: "agy-login", arguments: true },
          run: (input) => void handleLoginCommand(input),
        },
        {
          id: "agy.logout",
          title: "Antigravity: sign out (ACP logout)",
          group: "Antigravity",
          description: "Sign out and clear cached Antigravity CLI credentials via official ACP logout",
          palette: true,
          slash: { name: "agy-logout" },
          run: () => void handleLogoutCommand(),
        },
      ],
    }))

    return () => {
      for (const timer of hydrationTimers) clearTimeout(timer)
      hydrationTimers.clear()
      unsubFormHydration()
      unsubApprovalPending()
      unsubApprovalCleared()
      unregisterSessionPanel()
      unregisterComposerTop()
      unregisterPromptFooter()
      unregisterSidebar()
      unregisterFooter()
    }
  },
})
