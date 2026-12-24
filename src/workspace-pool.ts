import fs from "node:fs"
import { fileURLToPath } from "node:url"
import { canonicalizePath, type AcpMcpServer, type GatewayClient } from "./acp/index.js"
import type { SharedModeSyncState } from "./provider.ts"
import type { RpcPendingInteractionState, RpcTrafficEntry } from "./rpc.ts"
import type { TrafficStore } from "./traffic.ts"

const WORKSPACE_POOL_KEY = Symbol.for("opencode-agy-plugin:workspace-runtime-pool:v1")

export const DEFAULT_WORKSPACE_GRACE_CLOSE_MS = 15_000

const ACP_STAMP_FILES = [
  "./acp/client.js",
  "./acp/acp-state.js",
  "./acp/acp-transport.js",
] as const

export function computeAcpCodeStamp(): string {
  try {
    const parts: string[] = []
    for (const rel of ACP_STAMP_FILES) {
      const filePath = fileURLToPath(new URL(rel, import.meta.url))
      const st = fs.statSync(filePath)
      parts.push(`${Math.round(st.mtimeMs)}:${st.size}`)
    }
    return parts.join("|")
  } catch {
    return "static"
  }
}

export interface WorkspaceConfigKeyInput {
  workspaceDir: string
  agyBin?: string
  sandbox?: boolean
  processPerSession?: boolean
  dangerouslySkipPermissions?: boolean
  addDirs?: string[]
  agent?: string
  logFile?: string
  disableTelemetry?: boolean
  acpCodeStamp?: string
}

export function buildWorkspaceConfigKey(input: WorkspaceConfigKeyInput): string {
  return JSON.stringify({
    workspaceDir: canonicalizePath(input.workspaceDir),
    agyBin: input.agyBin ?? "",
    sandbox: Boolean(input.sandbox),
    processPerSession: Boolean(input.processPerSession),
    dangerouslySkipPermissions: input.dangerouslySkipPermissions === true,
    addDirs: Array.isArray(input.addDirs) ? [...input.addDirs].map(canonicalizePath).sort() : [],
    agent: input.agent ?? "",
    logFile: input.logFile ?? "",
    disableTelemetry: Boolean(input.disableTelemetry),
    acpCodeStamp: input.acpCodeStamp ?? computeAcpCodeStamp(),
  })
}

export interface WorkspaceRuntimeEntry<TBridge = unknown> {
  workspaceDir: string
  configKey: string
  client: GatewayClient
  traffic: TrafficStore
  sharedSyncState: SharedModeSyncState
  trajectoryIdByCascade: Map<string, string>
  pendingModeBySession: Map<string, string>
  pendingThoughtLevelBySession: Map<string, string>
  activePendingBySession: Map<string, RpcPendingInteractionState>
  observedContextLimitByModel: Map<string, number>
  bridge: { current: TBridge }
  refCount: number
  activeOwner: symbol | null
  graceTimer: ReturnType<typeof setTimeout> | null
  retired: boolean
  closing: boolean
  idleUnsub: (() => void) | null
}

export interface AcquireWorkspaceRuntimeOptions<TBridge> {
  workspaceDir: string
  configKey: string
  bridge?: TBridge
  mcpServers?: () => AcpMcpServer[]
  resolveSessionId?: (cascadeId: string) => string | undefined
  onTrafficEntry?: (entry: RpcTrafficEntry) => void
  createRuntime: () => { client: GatewayClient; traffic: TrafficStore }
}

export interface AcquiredWorkspaceRuntime<TBridge> {
  entry: WorkspaceRuntimeEntry<TBridge>
  reused: boolean
  release: (opts?: { immediateIfIdle?: boolean }) => void
}

export interface WorkspaceRuntimePool {
  acquire<TBridge>(opts: AcquireWorkspaceRuntimeOptions<TBridge>): AcquiredWorkspaceRuntime<TBridge>
  activeEntryCount(): number
  liveEntryCount(): number
  getEntry(workspaceDir: string): WorkspaceRuntimeEntry<any> | undefined
  closeAllNow(): Promise<void>
}

export interface WorkspaceRuntimePoolOptions {
  graceCloseMs?: number
  installExitHook?: boolean
}

/**
 * Process-wide workspace runtime pool keeping each workspace's live `agy acp`
 * subprocess, `TrafficStore`, turn tracking, and pending approval state alive
 * across OpenCode server plugin reloads (e.g. skill/config changes, `/reload`,
 * or plugin reconciliation).
 *
 * - Normal hot reloads reclaim the existing warm entry within the grace window
 *   so active turns never fail with `"ACP transport closed"`, runtime
 *   `--dangerously-skip-permissions` persists, and idle workspaces avoid
 *   unnecessary subprocess respawn storms.
 * - Config or `src/acp/` code changes retire the old entry cleanly: idle entries
 *   close immediately, while entries with in-flight turns drain to idle before
 *   closing so running tasks are never killed mid-turn.
 * - Truly evicted workspaces close automatically after `graceCloseMs` (once idle),
 *   and a one-time `process.on("exit")` hook synchronously terminates any remaining
 *   child subprocesses on host exit.
 */
export function createWorkspaceRuntimePool(options: WorkspaceRuntimePoolOptions = {}): WorkspaceRuntimePool {
  const graceCloseMs =
    typeof options.graceCloseMs === "number" && Number.isFinite(options.graceCloseMs) && options.graceCloseMs >= 0
      ? options.graceCloseMs
      : DEFAULT_WORKSPACE_GRACE_CLOSE_MS

  const entries = new Map<string, WorkspaceRuntimeEntry<any>>()
  const allLiveEntries = new Set<WorkspaceRuntimeEntry<any>>()

  const clearEntryTimers = (entry: WorkspaceRuntimeEntry<any>) => {
    if (entry.graceTimer) {
      clearTimeout(entry.graceTimer)
      entry.graceTimer = null
    }
    if (entry.idleUnsub) {
      try {
        entry.idleUnsub()
      } catch {}
      entry.idleUnsub = null
    }
  }

  const finalizeClose = (entry: WorkspaceRuntimeEntry<any>) => {
    if (entry.closing) return
    entry.closing = true
    clearEntryTimers(entry)
    if (entries.get(entry.workspaceDir) === entry) {
      entries.delete(entry.workspaceDir)
    }
    allLiveEntries.delete(entry)
    try {
      entry.traffic.dispose()
    } catch {}
    void entry.client.close().catch(() => {})
  }

  const closeOrDrain = (entry: WorkspaceRuntimeEntry<any>) => {
    if (entry.closing || entry.refCount > 0) return
    const busy = Boolean(entry.client.hasActiveTurns?.())
    if (busy) {
      if (!entry.idleUnsub && typeof entry.client.onIdle === "function") {
        entry.idleUnsub = entry.client.onIdle(() => {
          if (entry.closing || entry.refCount > 0) return
          if (!entry.client.hasActiveTurns?.()) {
            finalizeClose(entry)
          }
        })
      }
      return
    }
    finalizeClose(entry)
  }

  const retireEntry = (entry: WorkspaceRuntimeEntry<any>) => {
    entry.retired = true
    if (entry.graceTimer) {
      clearTimeout(entry.graceTimer)
      entry.graceTimer = null
    }
    if (entries.get(entry.workspaceDir) === entry) {
      entries.delete(entry.workspaceDir)
    }
    if (entry.refCount === 0) {
      closeOrDrain(entry)
    }
  }

  if (options.installExitHook) {
    process.once("exit", () => {
      for (const entry of [...allLiveEntries]) {
        try {
          entry.client.terminateSync?.()
        } catch {}
      }
      allLiveEntries.clear()
      entries.clear()
    })
  }

  return {
    acquire<TBridge>(opts: AcquireWorkspaceRuntimeOptions<TBridge>): AcquiredWorkspaceRuntime<TBridge> {
      const canonicalDir = canonicalizePath(opts.workspaceDir)
      const owner = Symbol("workspace-runtime-owner")
      const existing = entries.get(canonicalDir) as WorkspaceRuntimeEntry<TBridge> | undefined

      let entry: WorkspaceRuntimeEntry<TBridge>
      let reused = false

      if (
        existing &&
        !existing.retired &&
        !existing.closing &&
        !existing.client.isClosed?.() &&
        existing.configKey === opts.configKey
      ) {
        clearEntryTimers(existing)
        existing.refCount += 1
        existing.activeOwner = owner
        if (opts.bridge !== undefined) {
          existing.bridge.current = opts.bridge
        }
        existing.traffic.setHandlers({
          resolveSessionId: opts.resolveSessionId,
          onEntry: opts.onTrafficEntry,
        })
        existing.client.setMcpServersSource?.(opts.mcpServers)
        entry = existing
        reused = true
      } else {
        if (existing) {
          retireEntry(existing)
        }
        const created = opts.createRuntime()
        created.traffic.setHandlers({
          resolveSessionId: opts.resolveSessionId,
          onEntry: opts.onTrafficEntry,
        })
        created.client.setMcpServersSource?.(opts.mcpServers)
        entry = {
          workspaceDir: canonicalDir,
          configKey: opts.configKey,
          client: created.client,
          traffic: created.traffic,
          sharedSyncState: {
            lastAgentBySession: new Map(),
            lastVariantBySession: new Map(),
            activeAbortBySession: new Map(),
          },
          trajectoryIdByCascade: new Map(),
          pendingModeBySession: new Map(),
          pendingThoughtLevelBySession: new Map(),
          activePendingBySession: new Map(),
          observedContextLimitByModel: new Map(),
          bridge: { current: opts.bridge as TBridge },
          refCount: 1,
          activeOwner: owner,
          graceTimer: null,
          retired: false,
          closing: false,
          idleUnsub: null,
        }
        entries.set(canonicalDir, entry)
        allLiveEntries.add(entry)
      }

      let released = false
      const release = (releaseOpts?: { immediateIfIdle?: boolean }) => {
        if (released) return
        released = true

        if (entry.activeOwner === owner) {
          entry.activeOwner = null
          // Detach disposed RPC emitter while preserving `resolveSessionId` for in-flight traffic entries.
          entry.traffic.setHandlers({ onEntry: undefined })
        }

        entry.refCount = Math.max(0, entry.refCount - 1)
        if (entry.refCount > 0) return

        if (entry.retired || releaseOpts?.immediateIfIdle) {
          if (entry.graceTimer) {
            clearTimeout(entry.graceTimer)
            entry.graceTimer = null
          }
          closeOrDrain(entry)
          return
        }

        if (entry.graceTimer) {
          clearTimeout(entry.graceTimer)
          entry.graceTimer = null
        }

        if (graceCloseMs === 0) {
          closeOrDrain(entry)
          return
        }

        entry.graceTimer = setTimeout(() => {
          entry.graceTimer = null
          if (entry.refCount === 0) {
            closeOrDrain(entry)
          }
        }, graceCloseMs)
        entry.graceTimer.unref?.()
      }

      return { entry, reused, release }
    },

    activeEntryCount() {
      return entries.size
    },

    liveEntryCount() {
      return allLiveEntries.size
    },

    getEntry(workspaceDir: string) {
      return entries.get(canonicalizePath(workspaceDir))
    },

    async closeAllNow() {
      const list = [...allLiveEntries]
      entries.clear()
      allLiveEntries.clear()
      await Promise.all(
        list.map(async (entry) => {
          entry.closing = true
          clearEntryTimers(entry)
          try {
            entry.traffic.dispose()
          } catch {}
          await entry.client.close().catch(() => {})
        }),
      )
    },
  }
}

export function getGlobalWorkspaceRuntimePool(): WorkspaceRuntimePool {
  const g = globalThis as Record<PropertyKey, unknown>
  const existing = g[WORKSPACE_POOL_KEY] as WorkspaceRuntimePool | undefined
  if (existing && typeof existing.acquire === "function") {
    return existing
  }
  const created = createWorkspaceRuntimePool({
    graceCloseMs: DEFAULT_WORKSPACE_GRACE_CLOSE_MS,
    installExitHook: true,
  })
  g[WORKSPACE_POOL_KEY] = created
  return created
}
