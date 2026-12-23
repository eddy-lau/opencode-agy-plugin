import { usePlugin } from "@opencode/plugin/tui"
import { Show, createEffect, createMemo, createSignal, onCleanup, onMount } from "solid-js"
import type { RpcPendingInteractionState } from "../rpc.ts"
import { createClickHandlers } from "./mouse.ts"
import { createTypedAgyRpc, truncate } from "./rpc-client.ts"

export interface PendingActionSlotProps {
  sessionID: string
  onOpenApproval: (sessionID: string) => void
}

function summarizePending(state: RpcPendingInteractionState | null): {
  headline: string
  detail: string
  risk: string
} | null {
  if (!state) return null
  if (state.interaction) {
    const pi = state.interaction
    const title = pi.title?.trim() || `${pi.type.replace(/_/g, " ")} approval`
    const rawDetail = pi.target?.trim() || pi.description?.trim() || ""
    const detail = rawDetail && rawDetail !== title ? rawDetail : ""
    const risk = [pi.riskLevel?.trim(), pi.riskReason?.trim()].filter(Boolean).join(" · ")
    return { headline: title, detail, risk }
  }
  if (state.proceedArtifactUri) {
    const name = state.proceedArtifactUri.split("/").filter(Boolean).pop() || "plan"
    return { headline: "Plan ready to proceed", detail: name, risk: "" }
  }
  return null
}

/**
 * Resilient approval banner mounted on `session.composer.top`.
 *
 * When OpenCode's native inline question dock replaces the composer, this slot is hidden
 * automatically. If the native dock failed to hydrate (e.g. missing `event.location` on
 * `form.created` or OpenCode #59759 race), this banner remains clearly visible above the
 * composer so the user can approve/deny in one click or via `/agy-approve`.
 */
export function AgyPendingActionSlot(props: PendingActionSlotProps) {
  const context = usePlugin()
  const rpc = createTypedAgyRpc(context.client, () => context.location ?? context.data.location.default())
  const [pending, setPending] = createSignal<RpcPendingInteractionState | null>(null)

  const refresh = async (sid: string) => {
    if (!sid) {
      setPending(null)
      return
    }
    try {
      const state = await rpc.pendingInteractionGet({ sessionID: sid })
      if (props.sessionID !== sid) return
      if (state.interaction || state.proceedArtifactUri) {
        setPending(state)
        // Also encourage OpenCode's native form store to hydrate in case it missed form.created.
        context.data.session.form.invalidate(sid)
        void context.data.session.form.sync(sid).catch(() => {})
      } else {
        setPending(null)
      }
    } catch {
      // Gateway may be offline; leave banner hidden.
    }
  }

  createEffect(() => {
    const sid = props.sessionID
    void refresh(sid)
  })

  onMount(() => {
    const matchesLoc = (loc?: { readonly directory?: string }) => {
      const here = context.location?.directory
      return !here || !loc?.directory || loc.directory === here
    }

    const unsubPending = rpc.on("approval.pending", (event) => {
      if (!matchesLoc(event.location)) return
      const data = event.data
      const curSid = props.sessionID
      const curCid = pending()?.cascadeId
      if (data.sessionID === curSid || (curCid && data.cascadeId === curCid)) {
        setPending({
          sessionID: curSid,
          cascadeId: data.cascadeId,
          ...(data.interaction ? { interaction: data.interaction } : {}),
          ...(data.proceedArtifactUri ? { proceedArtifactUri: data.proceedArtifactUri } : {}),
        })
      }
    })

    const unsubCleared = rpc.on("approval.cleared", (event) => {
      if (!matchesLoc(event.location)) return
      const data = event.data
      const curSid = props.sessionID
      const curCid = pending()?.cascadeId
      if (data.sessionID === curSid || (curCid && data.cascadeId === curCid)) {
        setPending(null)
        if (curSid) {
          context.data.session.form.invalidate(curSid)
          void context.data.session.form.sync(curSid).catch(() => {})
        }
      }
    })

    const unsubForm = context.data.listen(({ details: event }) => {
      const sid = props.sessionID
      if (!sid) return
      if (event.type === "form.created" && event.data?.form?.sessionID === sid) {
        void refresh(sid)
      } else if (
        (event.type === "form.replied" || event.type === "form.cancelled") &&
        event.data?.sessionID === sid
      ) {
        setPending(null)
      }
    })

    onCleanup(() => {
      unsubPending()
      unsubCleared()
      unsubForm()
    })
  })

  const bannerInfo = createMemo(() => {
    const fromAgy = summarizePending(pending())
    if (fromAgy) return fromAgy
    // Fallback: if OpenCode itself has a pending form on a agy/* session that is still showing the composer.
    if (context.ui.model.current()?.providerID === "agy") {
      const forms = context.data.session.form.list(props.sessionID)
      const first = forms?.[0]
      if (first) {
        const firstField = first.fields?.[0]
        return {
          headline: firstField?.title || first.title || "Approval required",
          detail: firstField?.description?.split("\n")[0] || "",
          risk: "",
        }
      }
    }
    return null
  })

  const openApprovalClick = createClickHandlers(() => props.onOpenApproval(props.sessionID))

  return (
    <Show when={bannerInfo()}>
      {(info) => (
        <box
          flexDirection="row"
          justifyContent="space-between"
          gap={1}
          width="100%"
          paddingLeft={1}
          paddingRight={1}
          border
          borderColor={context.theme.text.feedback.warning.base}
          backgroundColor={context.theme.background.feedback.warning.base}
          onMouseDown={openApprovalClick.onMouseDown}
          onMouseUp={openApprovalClick.onMouseUp}
        >
          <text fg={context.theme.text.feedback.warning.base} wrapMode="none" selectable={false}>
            {truncate(
              `⚑ agy waiting: ${info().headline}${info().risk ? ` [${info().risk}]` : ""}${info().detail ? ` — ${info().detail}` : ""}`,
              92,
            )}
          </text>
          <text fg={context.theme.text.action.primary.base} flexShrink={0} wrapMode="none" selectable={false}>
            {"[click or /agy-approve]"}
          </text>
        </box>
      )}
    </Show>
  )
}
