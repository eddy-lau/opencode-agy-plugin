import fs from "node:fs"
import os from "node:os"
import path from "node:path"

export interface SessionBinding {
  sessionID: string
  cascadeId: string
  trajectoryId: string
  workspaceDir: string
  title?: string
  lastStepCount?: number
  lastMessageCount?: number
  updatedAt: string
}

export interface SessionMapData {
  version: 1
  globalAutoApprove: boolean
  autoApproveBySession: Record<string, boolean>
  sessions: Record<string, SessionBinding>
}

export interface AutoApproveState {
  sessionEnabled?: boolean
  globalEnabled: boolean
  effective: boolean
  cascadeId?: string
}

export interface SessionMapOptions {
  filePath?: string
  nowFn?: () => number
}

export function defaultSessionMapPath(): string {
  return path.join(os.homedir(), ".config", "mgy-cli", "opencode-sessions.json")
}

function emptyData(): SessionMapData {
  return {
    version: 1,
    globalAutoApprove: false,
    autoApproveBySession: {},
    sessions: {},
  }
}

function normalizeData(raw: unknown): SessionMapData {
  if (!raw || typeof raw !== "object") return emptyData()
  const rec = raw as Record<string, unknown>
  const globalAutoApprove = Boolean(rec.globalAutoApprove)

  const autoApproveBySession: Record<string, boolean> = {}
  if (rec.autoApproveBySession && typeof rec.autoApproveBySession === "object") {
    for (const [k, v] of Object.entries(rec.autoApproveBySession as Record<string, unknown>)) {
      if (typeof v === "boolean" && k.trim()) {
        autoApproveBySession[k] = v
      }
    }
  }

  const sessions: Record<string, SessionBinding> = {}
  if (rec.sessions && typeof rec.sessions === "object") {
    for (const [sid, val] of Object.entries(rec.sessions as Record<string, unknown>)) {
      if (!sid.trim() || !val || typeof val !== "object") continue
      const item = val as Record<string, unknown>
      const cascadeId = typeof item.cascadeId === "string" ? item.cascadeId.trim() : ""
      if (!cascadeId) continue
      const binding: SessionBinding = {
        sessionID: sid,
        cascadeId,
        trajectoryId: typeof item.trajectoryId === "string" ? item.trajectoryId : "",
        workspaceDir: typeof item.workspaceDir === "string" ? item.workspaceDir : "",
        updatedAt: typeof item.updatedAt === "string" ? item.updatedAt : new Date(0).toISOString(),
      }
      if (typeof item.title === "string" && item.title) binding.title = item.title
      if (typeof item.lastStepCount === "number" && Number.isFinite(item.lastStepCount)) {
        binding.lastStepCount = item.lastStepCount
      }
      if (typeof item.lastMessageCount === "number" && Number.isFinite(item.lastMessageCount)) {
        binding.lastMessageCount = item.lastMessageCount
      }
      sessions[sid] = binding
    }
  }

  return {
    version: 1,
    globalAutoApprove,
    autoApproveBySession,
    sessions,
  }
}

/**
 * Durable 1:1 mapping between OpenCode `ses_...` sessions and Multigravity (`mgy`)
 * cascades, plus per-session and global permission auto-approve preferences.
 *
 * Uses atomic temp+rename writes outside the repository (`~/.config/mgy-cli/opencode-sessions.json`)
 * and reloads before mutations so multiple workspace locations inside one shared OpenCode
 * server never clobber each other's bindings.
 */
export class SessionMap {
  readonly filePath: string
  private readonly nowFn: () => number
  private data: SessionMapData

  constructor(options: SessionMapOptions = {}) {
    this.filePath = options.filePath ?? defaultSessionMapPath()
    this.nowFn = options.nowFn ?? Date.now
    this.data = this.readFromDisk()
  }

  private readFromDisk(): SessionMapData {
    try {
      const text = fs.readFileSync(this.filePath, "utf8")
      return normalizeData(JSON.parse(text))
    } catch {
      return emptyData()
    }
  }

  private writeToDisk(next: SessionMapData): void {
    const dir = path.dirname(this.filePath)
    fs.mkdirSync(dir, { recursive: true })
    const tmp = `${this.filePath}.tmp.${process.pid}.${this.nowFn()}.${Math.random().toString(36).slice(2, 8)}`
    const payload = `${JSON.stringify(next, null, 2)}\n`
    try {
      fs.writeFileSync(tmp, payload, { encoding: "utf8", mode: 0o600 })
      fs.renameSync(tmp, this.filePath)
    } catch (err) {
      try {
        fs.unlinkSync(tmp)
      } catch {}
      throw err
    }
  }

  reload(): SessionMapData {
    this.data = this.readFromDisk()
    return this.data
  }

  private mutate<T>(fn: (draft: SessionMapData) => T): T {
    const latest = fs.existsSync(this.filePath) ? this.readFromDisk() : this.data
    const result = fn(latest)
    this.data = latest
    this.writeToDisk(latest)
    return result
  }

  getBySession(sessionID: string): SessionBinding | undefined {
    if (!sessionID) return undefined
    if (fs.existsSync(this.filePath)) this.data = this.readFromDisk()
    const found = this.data.sessions[sessionID]
    return found ? { ...found } : undefined
  }

  getByCascade(cascadeId: string): SessionBinding | undefined {
    if (!cascadeId) return undefined
    if (fs.existsSync(this.filePath)) this.data = this.readFromDisk()
    let best: SessionBinding | undefined
    for (const binding of Object.values(this.data.sessions)) {
      if (binding.cascadeId !== cascadeId) continue
      if (!best || String(binding.updatedAt).localeCompare(String(best.updatedAt)) > 0) {
        best = binding
      }
    }
    return best ? { ...best } : undefined
  }

  listBindings(): SessionBinding[] {
    if (fs.existsSync(this.filePath)) this.data = this.readFromDisk()
    return Object.values(this.data.sessions).map((b) => ({ ...b }))
  }

  bind(
    sessionID: string,
    input: {
      cascadeId: string
      trajectoryId?: string
      workspaceDir: string
      title?: string
      lastStepCount?: number
      lastMessageCount?: number
    },
  ): SessionBinding {
    const nowIso = new Date(this.nowFn()).toISOString()
    return this.mutate((draft) => {
      const prev = draft.sessions[sessionID]
      const next: SessionBinding = {
        sessionID,
        cascadeId: input.cascadeId,
        trajectoryId: input.trajectoryId ?? prev?.trajectoryId ?? "",
        workspaceDir: input.workspaceDir || prev?.workspaceDir || "",
        updatedAt: nowIso,
      }
      const title = input.title ?? prev?.title
      if (title) next.title = title
      const lastStepCount = input.lastStepCount ?? prev?.lastStepCount
      if (typeof lastStepCount === "number") next.lastStepCount = lastStepCount
      const lastMessageCount = input.lastMessageCount ?? prev?.lastMessageCount
      if (typeof lastMessageCount === "number") next.lastMessageCount = lastMessageCount

      draft.sessions[sessionID] = next
      return { ...next }
    })
  }

  update(
    sessionID: string,
    patch: Partial<Omit<SessionBinding, "sessionID" | "cascadeId">>,
  ): SessionBinding | undefined {
    const nowIso = new Date(this.nowFn()).toISOString()
    return this.mutate((draft) => {
      const prev = draft.sessions[sessionID]
      if (!prev) return undefined
      const next: SessionBinding = {
        ...prev,
        ...patch,
        sessionID: prev.sessionID,
        cascadeId: prev.cascadeId,
        updatedAt: nowIso,
      }
      draft.sessions[sessionID] = next
      return { ...next }
    })
  }

  unbind(sessionID: string): boolean {
    return this.mutate((draft) => {
      const existed = Boolean(draft.sessions[sessionID])
      delete draft.sessions[sessionID]
      delete draft.autoApproveBySession[sessionID]
      return existed
    })
  }

  unbindCascade(cascadeId: string): number {
    return this.mutate((draft) => {
      let removed = 0
      for (const [sid, binding] of Object.entries(draft.sessions)) {
        if (binding.cascadeId === cascadeId) {
          delete draft.sessions[sid]
          delete draft.autoApproveBySession[sid]
          removed += 1
        }
      }
      return removed
    })
  }

  getAutoApproveState(sessionID?: string): AutoApproveState {
    if (fs.existsSync(this.filePath)) this.data = this.readFromDisk()
    const globalEnabled = Boolean(this.data.globalAutoApprove)
    const hasSessionOverride =
      Boolean(sessionID) && Object.prototype.hasOwnProperty.call(this.data.autoApproveBySession, sessionID!)
    const sessionEnabled = hasSessionOverride ? Boolean(this.data.autoApproveBySession[sessionID!]) : undefined
    const effective = sessionEnabled !== undefined ? sessionEnabled : globalEnabled
    const binding = sessionID ? this.data.sessions[sessionID] : undefined
    const out: AutoApproveState = {
      globalEnabled,
      effective,
    }
    if (sessionEnabled !== undefined) out.sessionEnabled = sessionEnabled
    if (binding?.cascadeId) out.cascadeId = binding.cascadeId
    return out
  }

  getAutoApprove(sessionID?: string): boolean {
    return this.getAutoApproveState(sessionID).effective
  }

  setAutoApprove(opts: {
    sessionID?: string
    enabled: boolean
    scope: "session" | "global"
  }): AutoApproveState {
    return this.mutate((draft) => {
      if (opts.scope === "global") {
        draft.globalAutoApprove = Boolean(opts.enabled)
      } else if (opts.sessionID) {
        draft.autoApproveBySession[opts.sessionID] = Boolean(opts.enabled)
      } else {
        draft.globalAutoApprove = Boolean(opts.enabled)
      }
      const globalEnabled = Boolean(draft.globalAutoApprove)
      const hasSessionOverride =
        Boolean(opts.sessionID) &&
        Object.prototype.hasOwnProperty.call(draft.autoApproveBySession, opts.sessionID!)
      const sessionEnabled = hasSessionOverride ? Boolean(draft.autoApproveBySession[opts.sessionID!]) : undefined
      const effective = sessionEnabled !== undefined ? sessionEnabled : globalEnabled
      const binding = opts.sessionID ? draft.sessions[opts.sessionID] : undefined
      const out: AutoApproveState = {
        globalEnabled,
        effective,
      }
      if (sessionEnabled !== undefined) out.sessionEnabled = sessionEnabled
      if (binding?.cascadeId) out.cascadeId = binding.cascadeId
      return out
    })
  }

  clearSessionAutoApprove(sessionID: string): void {
    if (!sessionID) return
    this.mutate((draft) => {
      delete draft.autoApproveBySession[sessionID]
    })
  }
}
