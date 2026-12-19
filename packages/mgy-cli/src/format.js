import { pathToFileURL } from "node:url";
import { basenameFromUri, formatAge, truncateText } from "@mgy-toolkit/gateway-client";

export function createStyler(enabled) {
  const c = (code, text) => (enabled ? `\x1b[${code}m${text}\x1b[0m` : String(text));
  return {
    color: Boolean(enabled),
    dim: (s) => c("2", s),
    bold: (s) => c("1", s),
    green: (s) => c("32", s),
    yellow: (s) => c("33", s),
    red: (s) => c("31", s),
    cyan: (s) => c("36", s),
    magenta: (s) => c("35", s),
  };
}

/**
 * CLI-only markdown link stripping (raw markdown stays intact in gateway-client).
 */
export function cleanCliText(raw) {
  let s = String(raw || "").replace(/\r\n/g, "\n");
  s = s.replace(/!?\[([^\]]*)\]\((?:file:\/\/|https?:\/\/)[^)]+\)/g, "$1");
  s = s.replace(/\n{3,}/g, "\n\n");
  return s;
}

export function formatStatusBadge(status, styler) {
  const st = String(status || "IDLE").toUpperCase();
  const padWidth = styler.color ? 14 : 7;
  if (st === "RUNNING") return styler.yellow("RUNNING").padEnd(padWidth);
  if (st === "ACTION") return styler.magenta("ACTION").padEnd(padWidth);
  if (st === "ERROR") return styler.red("ERROR").padEnd(padWidth);
  return styler.dim("IDLE").padEnd(padWidth);
}

export function formatSessionRow(s, idx, styler) {
  const badge = formatStatusBadge(s.resolvedStatus || s.status, styler);
  const ws = s.repoName || (s.paths?.length ? basenameFromUri(pathToFileURL(s.paths[0]).href) : s.workspaceName || "Chat");
  const branch = s.currentBranch ? `:${s.currentBranch}` : "";
  const unread = s.isUnread ? styler.cyan("● ") : "";
  const actionNote = s.resolvedStatus === "ACTION" && s.actionKind ? ` (${s.actionKind})` : "";
  const errNote = s.resolvedStatus === "ERROR" && s.errorMessage ? ` — ${truncateText(s.errorMessage, 32)}` : "";
  return (
    `${String(idx + 1).padStart(2)}  ${s.id.slice(0, 8)}  ${badge}  ` +
    `${String(s.stepCount || 0).padStart(4)} steps  ${unread}${truncateText(s.title, 48)}${styler.yellow(actionNote)}${styler.red(errNote)}  ` +
    `${styler.dim(`[${ws}${branch}] ${formatAge(s.lastModifiedTime)}`)}`
  );
}

export function resolveSessionArg(arg, sessions, lastSessionList = []) {
  const a = String(arg || "").trim();
  if (!a) return null;
  const idx = parseInt(a.replace(/^#/, ""), 10);
  const indexed = lastSessionList.length ? lastSessionList : sessions;
  if (/^#?\d+$/.test(a) && idx >= 1 && idx <= indexed.length) {
    return indexed[idx - 1];
  }
  let matches = sessions.filter((s) => s.id === a || s.cascadeId === a);
  if (!matches.length) matches = sessions.filter((s) => s.id.startsWith(a));
  if (!matches.length) {
    const lower = a.toLowerCase();
    matches = sessions.filter((s) => s.title.toLowerCase().includes(lower));
  }
  if (matches.length === 1) return matches[0];
  if (matches.length > 1) {
    throw new Error(`ambiguous session "${a}" (${matches.length} matches; use longer id prefix)`);
  }
  return null;
}

export function messageTextForCli(m) {
  const type = m.type || "agent";
  if (type === "tools") {
    let t = m.text || m.content || "";
    if (!t) {
      const count = m.toolCount || (m.toolNames || []).length;
      t = count ? `ran ${count} tool${count === 1 ? "" : "s"}` : "tools";
    }
    if (m.focusText) t += ` — ${m.focusText}`;
    return truncateText(t, 220);
  }
  let base = cleanCliText(m.text || m.content || "");
  if (type === "user") {
    const extras = [];
    if (Array.isArray(m.slashCommands) && m.slashCommands.length > 0) {
      const cmds = m.slashCommands.map((sc) => `/${sc.name || sc}`).join(" ");
      if (!base.startsWith(cmds)) extras.push(cmds);
    }
    if (Array.isArray(m.imageUrls) && m.imageUrls.length > 0) {
      extras.push(`[${m.imageUrls.length} image${m.imageUrls.length === 1 ? "" : "s"}]`);
    }
    if (extras.length > 0) base = `${extras.join(" ")} ${base}`.trim();
  }
  return base;
}

export function formatMessageBlock(m, styler) {
  const type = m.type || "agent";
  const text = messageTextForCli(m);
  if (type === "user") return `${styler.cyan("[you]")} ${text}`;
  if (type === "agent") return `${styler.bold("[agy]")} ${text}`;
  if (type === "tools") return `  ${styler.dim("·")} ${styler.dim(text)}`;
  if (type === "error") return `${styler.red("[error]")} ${text}`;
  if (type === "step_plan") {
    const plan = m.stepPlan;
    if (!plan || !plan.items) return "";
    const done = plan.items.filter((it) => it.status === "done").length;
    return `  ${styler.dim(`plan ${done}/${plan.items.length}`)}`;
  }
  if (type === "subagent") {
    const sa = m.subagent || {};
    return `  ${styler.dim(`subagent ${sa.role || sa.typeName || ""} ${sa.status || ""}`.trim())}`;
  }
  if (type === "workflow") {
    const wf = m.workflow || {};
    return `  ${styler.dim(`workflow ${wf.description || wf.status || ""}`.trim())}`;
  }
  if (type === "ask_question") {
    return text ? `  ${styler.dim("question answered")}` : "";
  }
  return text ? `  ${styler.dim(text)}` : "";
}
