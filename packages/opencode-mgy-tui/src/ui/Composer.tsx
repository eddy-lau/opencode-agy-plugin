import { usePlugin } from "@opencode/plugin/tui"
import { defaultTextareaKeyBindings, type KeyBinding, type TextareaRenderable } from "@opentui/core"
import { For, Show, createEffect, createMemo, createSignal } from "solid-js"
import type { RpcSlashCommand } from "../rpc.ts"
import { truncate } from "./rpc-client.ts"

export interface ComposerProps {
  draft: () => string
  focused: () => boolean
  busy: () => boolean
  sending: () => boolean
  hasActiveSession: () => boolean
  slashCommands: () => RpcSlashCommand[]
  width: () => number
  onDraftChange: (text: string) => void
  onSubmit: (text: string) => Promise<boolean>
  onFocus: () => void
  onBlur: () => void
}

const COMPOSER_KEYBINDINGS: KeyBinding[] = [
  ...defaultTextareaKeyBindings.filter(
    (b) => !(b.name === "return" && !b.shift && !b.meta && !b.ctrl)
  ),
  { name: "return", action: "submit" },
  { name: "return", shift: true, action: "newline" },
  { name: "return", meta: true, action: "newline" },
  { name: "j", ctrl: true, action: "newline" },
]

export function Composer(props: ComposerProps) {
  const context = usePlugin()
  const [slashIndex, setSlashIndex] = createSignal(0)
  let textareaRef: TextareaRenderable | undefined

  createEffect(() => {
    if (props.focused()) {
      textareaRef?.focus()
    } else {
      textareaRef?.blur()
    }
  })

  // Sync external draft updates (e.g. switching sessions or clearing after send)
  createEffect(() => {
    const desired = props.draft()
    if (textareaRef && textareaRef.plainText !== desired) {
      textareaRef.setText(desired)
    }
  })

  // Slash completion: only active for single-slash `/cmd` (NOT `//local` escape) without spaces yet
  const slashMatches = createMemo(() => {
    const val = props.draft()
    if (!props.focused() || !val.startsWith("/") || val.startsWith("//") || /\s/.test(val)) {
      return [] as RpcSlashCommand[]
    }
    const query = val.slice(1).toLowerCase()
    const all = props.slashCommands()
    const filtered = query
      ? all.filter(
          (c) =>
            c.name.toLowerCase().includes(query) ||
            c.title.toLowerCase().includes(query) ||
            c.description.toLowerCase().includes(query)
        )
      : all
    return filtered.slice(0, 6)
  })

  createEffect(() => {
    if (slashIndex() >= slashMatches().length) {
      setSlashIndex(0)
    }
  })

  const applySlashCompletion = (cmd: RpcSlashCommand) => {
    const next = `/${cmd.name} `
    props.onDraftChange(next)
    if (textareaRef) {
      textareaRef.setText(next)
      textareaRef.gotoBufferEnd()
    }
  }

  // Tab completion while slash popup is visible
  context.keymap.layer(() => ({
    mode: "mgy",
    priority: 110,
    enabled: () => props.focused() && slashMatches().length > 0,
    commands: [
      {
        id: "mgy.composer.slash.tab",
        bind: "tab",
        run: () => {
          const match = slashMatches()[slashIndex()]
          if (match) applySlashCompletion(match)
        },
      },
      {
        id: "mgy.composer.slash.down",
        bind: "down",
        run: () => setSlashIndex((i) => (i + 1) % Math.max(1, slashMatches().length)),
      },
      {
        id: "mgy.composer.slash.up",
        bind: "up",
        run: () =>
          setSlashIndex((i) => (i - 1 + Math.max(1, slashMatches().length)) % Math.max(1, slashMatches().length)),
      },
    ],
  }))

  const handleSubmit = () => {
    if (props.sending()) return
    const text = (textareaRef ? textareaRef.plainText : props.draft()).trim()
    if (!text) return
    if (textareaRef) textareaRef.setText("")
    props.onDraftChange("")
    void props.onSubmit(text).then((ok) => {
      if (!ok) {
        props.onDraftChange(text)
        if (textareaRef && textareaRef.plainText === "") {
          textareaRef.setText(text)
          textareaRef.gotoBufferEnd()
        }
      }
    })
  }

  const innerW = () => Math.max(24, props.width() - 4)
  const textareaHeight = () => {
    const lines = Math.max(1, props.draft().split("\n").length)
    return Math.min(6, Math.max(2, lines))
  }

  return (
    <box flexDirection="column" flexShrink={0} width="100%">
      {/* Slash command completion popup */}
      <Show when={slashMatches().length > 0}>
        <box
          flexDirection="column"
          width="100%"
          border
          borderColor={context.theme.border.base}
          backgroundColor={context.theme.background.raised.high}
          paddingLeft={1}
          paddingRight={1}
        >
          <text fg={context.theme.text.faint}>{"agy slash commands (Tab to complete · //help for local commands)"}</text>
          <For each={slashMatches()}>
            {(cmd, idx) => (
              <box
                flexDirection="row"
                justifyContent="space-between"
                width="100%"
                backgroundColor={idx() === slashIndex() ? context.theme.background.raised.max : undefined}
                onMouseDown={() => applySlashCompletion(cmd)}
              >
                <text
                  fg={
                    idx() === slashIndex()
                      ? context.theme.text.action.primary.base
                      : context.theme.text.base
                  }
                >
                  {`/${cmd.name} [${cmd.kind}]`}
                </text>
                <text fg={context.theme.text.faint}>
                  {truncate(cmd.description, Math.max(10, innerW() - cmd.name.length - 14))}
                </text>
              </box>
            )}
          </For>
        </box>
      </Show>

      {/* Multiline textarea */}
      <box
        flexDirection="column"
        width="100%"
        border
        borderColor={
          props.focused() ? context.theme.text.action.primary.base : context.theme.border.base
        }
        backgroundColor={context.theme.background.formfield.base}
        paddingLeft={1}
        paddingRight={1}
        onMouseDown={() => props.onFocus()}
      >
        <textarea
          ref={(el) => {
            textareaRef = el
          }}
          initialValue={props.draft()}
          focused={props.focused()}
          height={textareaHeight()}
          width="100%"
          wrapMode="word"
          keyBindings={COMPOSER_KEYBINDINGS}
          placeholder={
            props.busy()
              ? "Queue message (WHEN_IDLE)… Enter queue · Shift+Enter newline · //help"
              : props.hasActiveSession()
                ? "Message agy (or /plan, //help)… Enter send · Shift+Enter newline"
                : "New session prompt (or /plan)… Enter create & send"
          }
          backgroundColor={context.theme.background.formfield.base}
          focusedBackgroundColor={context.theme.background.formfield.focused}
          textColor={context.theme.text.formfield.base}
          focusedTextColor={context.theme.text.formfield.focused}
          placeholderColor={context.theme.text.faint}
          onContentChange={() => {
            if (textareaRef) props.onDraftChange(textareaRef.plainText)
          }}
          onSubmit={handleSubmit}
        />

        <box flexDirection="row" justifyContent="space-between" width="100%">
          <text fg={props.busy() ? context.theme.text.feedback.warning.base : context.theme.text.faint}>
            {props.sending()
              ? "Sending…"
              : props.busy()
                ? "Enter queue (WHEN_IDLE) · Shift+Enter/Ctrl+J newline · Ctrl+X stop"
                : "Enter send · Shift+Enter/Ctrl+J newline · Esc nav"}
          </text>
          <text fg={context.theme.text.faint}>{"Ctrl+M model · Ctrl+N new · //help"}</text>
        </box>
      </box>
    </box>
  )
}
