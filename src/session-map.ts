import fs from "node:fs"
import os from "node:os"
import path from "node:path"

export interface SessionBinding {
  sessionID: string
  cascadeId: string
  trajectoryId: string
  workspaceDir: string
  title?: string
  /** Last non-placeholder title reported by `agy acp` (tracked independently from user renames). */
  acpTitle?: string
  /** True once the user explicitly renamed the session in OpenCode; prevents ACP title sync from reverting it. */
  titleLocked?: boolean
  mode?: string
  nonPlanMode?: string
  thoughtLevel?: string
  lastStepCount?: number
  lastMessageCount?: number
  updatedAt: string
}

export interface SessionMapData {
  version: 1
  sessions: Record<string, SessionBinding>
}

export interface SessionMapOptions {
  filePath?: string
  nowFn?: () => number
}

export function defaultSessionMapPath(): string {
  return path.join(os.homedir(), ".config", "opencode-agy-plugin", "sessions.json")
}

function emptyData(): SessionMapData {
  return {
    version: 1,
    sessions: {},
  }
}

function normalizeData(raw: unknown): SessionMapData {
  if (!raw || typeof raw !== "object") return emptyData()
  const rec = raw as Record<string, unknown>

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
      if (typeof item.acpTitle === "string" && item.acpTitle) binding.acpTitle = item.acpTitle
      if (item.titleLocked === true) binding.titleLocked = true
      if (typeof item.mode === "string" && item.mode) binding.mode = item.mode
      if (typeof item.nonPlanMode === "string" && item.nonPlanMode) binding.nonPlanMode = item.nonPlanMode
      if (typeof item.thoughtLevel === "string" && item.thoughtLevel) binding.thoughtLevel = item.thoughtLevel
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
    sessions,
  }
}

/**
 * Durable 1:1 mapping between OpenCode `ses_...` sessions and Antigravity CLI (`agy`)
 * conversations.
 *
 * Uses atomic temp+rename writes outside the repository (`~/.config/opencode-agy-plugin/sessions.json`)
 * and reloads before mutations so multiple workspace locations inside one shared OpenCode
 * server never clobber each other's bindings. Any legacy fields on disk are ignored safely.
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
      acpTitle?: string
      titleLocked?: boolean
      mode?: string
      nonPlanMode?: string
      thoughtLevel?: string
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
      const acpTitle = input.acpTitle ?? prev?.acpTitle
      if (acpTitle) next.acpTitle = acpTitle
      const titleLocked = input.titleLocked ?? prev?.titleLocked
      if (titleLocked === true) next.titleLocked = true
      const mode = input.mode ?? prev?.mode
      if (mode) next.mode = mode
      const nonPlanMode = input.nonPlanMode ?? prev?.nonPlanMode
      if (nonPlanMode) next.nonPlanMode = nonPlanMode
      const thoughtLevel = input.thoughtLevel ?? prev?.thoughtLevel
      if (thoughtLevel) next.thoughtLevel = thoughtLevel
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
      return existed
    })
  }

  unbindCascade(cascadeId: string): number {
    return this.mutate((draft) => {
      let removed = 0
      for (const [sid, binding] of Object.entries(draft.sessions)) {
        if (binding.cascadeId === cascadeId) {
          delete draft.sessions[sid]
          removed += 1
        }
      }
      return removed
    })
  }
}
