import type { ResolvedTheme } from "@opencode/theme/tui"
import { SyntaxStyle, type RGBA } from "@opentui/core"
import type { ResolvedCascadeStatus } from "../rpc.ts"

/**
 * Derive an OpenTUI SyntaxStyle purely from OpenCode's resolved theme tokens
 * (zero hardcoded light/dark hex palettes).
 */
export function buildSyntaxStyle(theme: ResolvedTheme, nativeScene: any): SyntaxStyle {
  const syn = theme.syntax
  const md = theme.markdown
  const textBase = theme.text.base
  const textMuted = theme.text.muted

  return SyntaxStyle.fromStyles(
    {
      default: { fg: md.text ?? textBase },
      // Code syntax tokens
      keyword: { fg: syn.keyword ?? textBase, bold: true },
      string: { fg: syn.string ?? textBase },
      comment: { fg: syn.comment ?? textMuted, italic: true },
      number: { fg: syn.number ?? textBase },
      boolean: { fg: syn.number ?? textBase },
      constant: { fg: syn.number ?? textBase },
      function: { fg: syn.function ?? textBase },
      "function.call": { fg: syn.function ?? textBase },
      type: { fg: syn.type ?? textBase },
      constructor: { fg: syn.type ?? textBase },
      variable: { fg: syn.variable ?? textBase },
      "variable.member": { fg: syn.variable ?? textBase },
      property: { fg: syn.variable ?? textBase },
      operator: { fg: syn.operator ?? textBase },
      punctuation: { fg: syn.punctuation ?? textMuted },
      "punctuation.bracket": { fg: syn.punctuation ?? textMuted },
      "punctuation.delimiter": { fg: syn.punctuation ?? textMuted },
      // Markdown tokens
      "markup.heading": { fg: md.heading ?? textBase, bold: true },
      "markup.heading.1": { fg: md.heading ?? textBase, bold: true, underline: true },
      "markup.heading.2": { fg: md.heading ?? textBase, bold: true },
      "markup.heading.3": { fg: md.heading ?? textBase, bold: true },
      bold: { fg: md.strong ?? textBase, bold: true },
      "markup.bold": { fg: md.strong ?? textBase, bold: true },
      "markup.strong": { fg: md.strong ?? textBase, bold: true },
      "markup.italic": { fg: md.emphasis ?? textBase, italic: true },
      "markup.list": { fg: md.listItem ?? textMuted },
      "markup.quote": { fg: md.blockQuote ?? textMuted, italic: true },
      "markup.raw": { fg: md.code ?? textBase },
      "markup.raw.block": { fg: md.codeBlock ?? md.code ?? textBase },
      "markup.link": { fg: md.link ?? textBase, underline: true },
      "markup.link.url": { fg: md.link ?? textMuted, underline: true },
      "markup.link.label": { fg: md.linkText ?? md.link ?? textBase },
    },
    nativeScene
  )
}

export function statusColor(status: ResolvedCascadeStatus | string, theme: ResolvedTheme): RGBA {
  switch (String(status).toUpperCase()) {
    case "RUNNING":
      return theme.text.feedback.warning.base
    case "ACTION":
      return theme.text.feedback.info.base
    case "ERROR":
      return theme.text.feedback.error.base
    default:
      return theme.text.muted
  }
}

export function statusShortLabel(status: ResolvedCascadeStatus | string): string {
  switch (String(status).toUpperCase()) {
    case "RUNNING":
      return "RUN"
    case "ACTION":
      return "ACT"
    case "ERROR":
      return "ERR"
    default:
      return "IDL"
  }
}
