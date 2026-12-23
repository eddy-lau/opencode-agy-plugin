import type { RpcUsageBucket } from "../rpc.ts"

export type UsageHealthLevel = "ok" | "warn" | "error"

export interface FormattedUsageBucketRow {
  windowLabel: string
  bar: string
  pctText: string
  resetText: string
  health: UsageHealthLevel
}

/**
 * Shortens official `agy usage` model group names to fit comfortably in OpenCode's narrow sidebar.
 */
export function shortenUsageGroupName(name: string): string {
  const clean = String(name || "").replace(/\s+/g, " ").trim()
  if (!clean) return "Quota"
  const lower = clean.toLowerCase()
  if (lower === "gemini models") return "Gemini"
  if (lower === "claude and gpt models" || lower === "claude & gpt models") return "Claude/GPT"
  const stripped = clean.replace(/\s+models?$/i, "").trim() || clean
  return stripped.length > 20 ? `${stripped.slice(0, 19)}…` : stripped
}

/**
 * Maps an `agy usage` bucket window/id/name to a compact 2-char label (`5h`, `7d`, `1d`, ...).
 */
export function formatUsageWindow(bucket: Pick<RpcUsageBucket, "window" | "id" | "name">): string {
  const raw = `${bucket.window || ""} ${bucket.id || ""} ${bucket.name || ""}`.toLowerCase()
  if (/\b(5h|5-?hour|five\s+hour)\b/.test(raw) || raw.includes("-5h")) return "5h"
  if (/\b(weekly|7d|week)\b/.test(raw) || raw.includes("-weekly")) return "7d"
  if (/\b(daily|24h|1d|day)\b/.test(raw) || raw.includes("-daily")) return "1d"
  const w = String(bucket.window || "").trim()
  if (w) return w.length > 4 ? w.slice(0, 4) : w
  return "--"
}

/**
 * Formats an ISO reset timestamp as a compact relative countdown (`4h41m`, `1d5h`, `25m`, `now`).
 */
export function formatUsageResetCountdown(resetTime: string | undefined, nowMs = Date.now()): string {
  if (!resetTime) return ""
  const targetMs = Date.parse(resetTime)
  if (!Number.isFinite(targetMs)) return ""
  const diffMs = targetMs - nowMs
  if (diffMs <= 0) return "now"

  const totalMinutes = Math.max(1, Math.round(diffMs / 60_000))
  const days = Math.floor(totalMinutes / (60 * 24))
  const hours = Math.floor((totalMinutes % (60 * 24)) / 60)
  const minutes = totalMinutes % 60

  if (days > 0) {
    return hours > 0 ? `${days}d${hours}h` : `${days}d`
  }
  if (hours > 0) {
    return minutes > 0 ? `${hours}h${minutes}m` : `${hours}h`
  }
  return `${minutes}m`
}

/**
 * Renders a fixed-width Unicode block progress bar representing remaining quota.
 */
export function renderQuotaBar(remainingFraction: number, width = 10): string {
  const safeWidth = Math.max(1, Math.floor(width))
  const clamped = Number.isFinite(remainingFraction) ? Math.max(0, Math.min(1, remainingFraction)) : 0
  let filled = Math.round(clamped * safeWidth)
  if (clamped > 0 && filled === 0) filled = 1
  if (clamped < 1 && filled === safeWidth && Math.round(clamped * 100) < 100) {
    filled = Math.max(0, safeWidth - 1)
  }
  return `${"█".repeat(filled)}${"░".repeat(safeWidth - filled)}`
}

export function usageHealthLevel(remainingPercent: number): UsageHealthLevel {
  if (!Number.isFinite(remainingPercent) || remainingPercent <= 15) return "error"
  if (remainingPercent <= 40) return "warn"
  return "ok"
}

function windowSortRank(bucket: RpcUsageBucket): number {
  const label = formatUsageWindow(bucket)
  if (label === "5h") return 0
  if (label === "1d") return 1
  if (label === "7d") return 2
  return 3
}

/**
 * Orders buckets with shorter-term limits first (`5h` before `7d`) while keeping relative order for ties.
 */
export function orderUsageBuckets(buckets: readonly RpcUsageBucket[]): RpcUsageBucket[] {
  return [...buckets].sort((a, b) => windowSortRank(a) - windowSortRank(b))
}

export function formatUsageBucketRow(
  bucket: RpcUsageBucket,
  nowMs = Date.now(),
  barWidth = 10,
): FormattedUsageBucketRow {
  const pct = Math.max(0, Math.min(100, Math.round(bucket.remainingPercent)))
  const windowLabel = formatUsageWindow(bucket).padEnd(2, " ")
  const bar = renderQuotaBar(bucket.remainingFraction, barWidth)
  const pctText = `${pct}%`.padStart(4, " ")
  const resetText = formatUsageResetCountdown(bucket.resetTime, nowMs)
  const health = usageHealthLevel(pct)
  return {
    windowLabel,
    bar,
    pctText,
    resetText,
    health,
  }
}
