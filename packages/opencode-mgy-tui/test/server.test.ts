import { describe, expect, test } from "bun:test"
import {
  createGatewayClient,
  normalizeMessagesPayload,
  type CascadeWatcher,
  type CascadeWatcherOptions,
  type GatewayClient,
  type MessagesPayload,
} from "@mgy-toolkit/gateway-client"
import {
  WATCH_LEASE_TTL_MS,
  WatcherManager,
  filterAndSortSessions,
  sanitizeSnapshotForRpc,
  type WatcherEventsSink,
} from "../src/gateway.ts"

describe("opencode-mgy-tui server DTO sanitization", () => {
  test("strips cascadeConfig, cascadeConfigRaw, toolDetails, and thinkingBlocks while preserving raw markdown and concise summaries", () => {
    const payload = normalizeMessagesPayload({
      cascadeId: "cid-1",
      trajectoryId: "tid-1",
      title: "Test Session",
      status: "CASCADE_RUN_STATUS_IDLE",
      historyEpoch: "e0-xyz",
      totalSteps: 12,
      totalMessages: 3,
      canProceed: true,
      proceedArtifactUri: "file:///tmp/plan.md",
      cascadeConfig: { secretOrGiant: true },
      cascadeConfigRaw: "HUGE_BLOB_DATA",
      messages: [
        {
          id: "u1",
          type: "user",
          text: "Run /plan on [readme](file:///tmp/README.md)",
          imageUrls: ["file:///tmp/shot.png"],
          slashCommands: [{ name: "plan" }],
        },
        {
          id: "t1",
          type: "tools",
          text: "Ran 3 tools",
          toolCount: 3,
          toolNames: ["read_file", "edit_file", "run_command"],
          toolDetails: [{ hugeStdout: "x".repeat(50_000) }],
          thinking: "Considering architecture options in detail...",
          thinkingDuration: 3.4,
          thinkingBlocks: [{ raw: "y".repeat(20_000) }],
        },
        {
          id: "a1",
          type: "agent",
          text: "Here is **markdown** with [link](https://example.com).",
        },
      ],
    })

    const rpcSnap = sanitizeSnapshotForRpc(payload)
    const serialized = JSON.stringify(rpcSnap)

    expect(serialized).not.toContain("cascadeConfig")
    expect(serialized).not.toContain("HUGE_BLOB_DATA")
    expect(serialized).not.toContain("toolDetails")
    expect(serialized).not.toContain("hugeStdout")
    expect(serialized).not.toContain("thinkingBlocks")

    expect(rpcSnap.historyEpoch).toBe("e0-xyz")
    expect(rpcSnap.canProceed).toBe(true)
    expect(rpcSnap.proceedArtifactUri).toBe("file:///tmp/plan.md")
    expect(rpcSnap.messages[0].text).toBe("Run /plan on [readme](file:///tmp/README.md)")
    expect(rpcSnap.messages[0].imageUrls).toEqual(["file:///tmp/shot.png"])
    expect(rpcSnap.messages[0].slashCommands).toEqual(["plan"])
    expect(rpcSnap.messages[1].thinkingSummary).toContain("Considering architecture")
    expect(rpcSnap.messages[1].thinkingDuration).toBe(3.4)
    expect(rpcSnap.messages[2].text).toBe("Here is **markdown** with [link](https://example.com).")
  })
})

describe("opencode-mgy-tui WatcherManager", () => {
  function setupHarness() {
    let now = 1_000_000
    const emitted: Array<{ name: string; data: any }> = []
    const events: WatcherEventsSink = {
      emit(name: string, data: any) {
        emitted.push({ name, data })
      },
    }

    const watcherHandles = new Map<
      string,
      {
        opts: CascadeWatcherOptions
        stopped: boolean
        started: boolean
      }
    >()

    const createWatcherFn = (_client: GatewayClient, cascadeId: string, opts: CascadeWatcherOptions = {}): CascadeWatcher => {
      const state = { opts, stopped: false, started: false }
      watcherHandles.set(cascadeId, state)
      return {
        cascadeId,
        start() {
          state.started = true
        },
        stop() {
          state.stopped = true
        },
        async refresh() {},
        getSnapshot() {
          return null
        },
        isStopped() {
          return state.stopped
        },
        isWsConnected() {
          return false
        },
      }
    }

    const fetchImpl = async () =>
      new Response(
        JSON.stringify({
          cascadeId: "cid-1",
          trajectoryId: "tid-1",
          title: "Live",
          status: "CASCADE_RUN_STATUS_IDLE",
          historyEpoch: "e1",
          totalMessages: 0,
          messages: [],
        }),
        { status: 200 }
      )

    const client = createGatewayClient({ gatewayUrl: "http://127.0.0.1:58900", fetchImpl })
    const manager = new WatcherManager(client, events, {
      leaseTtlMs: WATCH_LEASE_TTL_MS,
      reaperIntervalMs: 60_000,
      nowFn: () => now,
      createWatcherFn,
    })

    return {
      manager,
      emitted,
      watcherHandles,
      advanceMs: (ms: number) => {
        now += ms
      },
    }
  }

  test("ref-counts multiple clients, renews leases on heartbeat, and reaps expired leases after 30s", async () => {
    const { manager, watcherHandles, advanceMs } = setupHarness()

    await manager.watch("client-a", "cid-1")
    await manager.watch("client-b", "cid-1")
    expect(manager.activeWatcherCount()).toBe(1)
    expect(manager.leaseCount("cid-1")).toBe(2)

    // Unwatching client-a keeps watcher alive for client-b
    manager.unwatch("client-a", "cid-1")
    expect(manager.activeWatcherCount()).toBe(1)
    expect(manager.leaseCount("cid-1")).toBe(1)
    expect(watcherHandles.get("cid-1")?.stopped).toBe(false)

    // Advance 20s and renew client-b heartbeat -> stays alive
    advanceMs(20_000)
    expect(manager.heartbeat("client-b", "cid-1").ok).toBe(true)
    expect(manager.reapExpired()).toBe(0)
    expect(manager.activeWatcherCount()).toBe(1)

    // Simulate abrupt kill of client-b (no unwatch, no heartbeat for 31s)
    advanceMs(31_000)
    expect(manager.reapExpired()).toBe(1)
    expect(manager.activeWatcherCount()).toBe(0)
    expect(watcherHandles.get("cid-1")?.stopped).toBe(true)

    manager.dispose()
  })

  test("emits session.updated, approval.pending, approval.cleared, and session.deleted with cascadeId & historyEpoch", async () => {
    const { manager, emitted, watcherHandles } = setupHarness()
    await manager.watch("client-a", "cid-1")
    const handle = watcherHandles.get("cid-1")!

    const pendingSnap: MessagesPayload = normalizeMessagesPayload({
      cascadeId: "cid-1",
      trajectoryId: "tid-1",
      title: "Live",
      status: "CASCADE_RUN_STATUS_IDLE",
      historyEpoch: "e1",
      messages: [],
      pendingInteraction: {
        type: "run_command",
        stepIndex: 4,
        substepIndex: 1,
        title: "Run bun test",
        options: [],
      },
    })
    handle.opts.onUpdate?.(pendingSnap)

    expect(emitted.some((e) => e.name === "session.updated" && e.data.cascadeId === "cid-1" && e.data.historyEpoch === "e1")).toBe(
      true
    )
    expect(
      emitted.some(
        (e) =>
          e.name === "approval.pending" &&
          e.data.cascadeId === "cid-1" &&
          e.data.interaction.key === "run_command:4:1:tid-1"
      )
    ).toBe(true)

    // Clear approval (e.g. answered on iOS)
    const clearedSnap: MessagesPayload = normalizeMessagesPayload({
      cascadeId: "cid-1",
      trajectoryId: "tid-1",
      title: "Live",
      status: "CASCADE_RUN_STATUS_RUNNING",
      historyEpoch: "e1",
      messages: [],
      pendingInteraction: null,
    })
    handle.opts.onUpdate?.(clearedSnap)
    expect(
      emitted.some(
        (e) =>
          e.name === "approval.cleared" &&
          e.data.cascadeId === "cid-1" &&
          e.data.previousKey === "run_command:4:1:tid-1"
      )
    ).toBe(true)

    // Cross-client delete -> stops watcher and emits session.deleted
    handle.opts.onDeleted?.({ cascadeId: "cid-1", reason: "deleted on iOS" })
    expect(manager.activeWatcherCount()).toBe(0)
    expect(handle.stopped).toBe(true)
    expect(emitted.some((e) => e.name === "session.deleted" && e.data.cascadeId === "cid-1")).toBe(true)

    manager.dispose()
  })

  test("dispose stops all active watchers cleanly", async () => {
    const { manager, watcherHandles } = setupHarness()
    await manager.watch("c1", "cid-1")
    await manager.watch("c2", "cid-2")
    expect(manager.activeWatcherCount()).toBe(2)

    manager.dispose()
    expect(manager.activeWatcherCount()).toBe(0)
    expect(watcherHandles.get("cid-1")?.stopped).toBe(true)
    expect(watcherHandles.get("cid-2")?.stopped).toBe(true)
  })
})

describe("filterAndSortSessions", () => {
  test("filters by cwd scope and search query", () => {
    const sessions = [
      {
        id: "s1",
        cascadeId: "s1",
        trajectoryId: "t1",
        title: "Toolkit work",
        status: "IDLE" as const,
        resolvedStatus: "IDLE" as const,
        rawStatus: "",
        needsInput: false,
        actionKind: null,
        isWorking: false,
        hasRunningTasks: false,
        hasError: false,
        errorMessage: null,
        isUnread: false,
        triageBucket: null,
        workspaceName: null,
        repoName: "mgy-toolkit",
        currentBranch: "main",
        environmentKind: "local",
        stepCount: 3,
        lastModifiedTime: "2026-12-19T10:00:00Z",
        createdTime: "",
        workspaces: [],
        workspaceUris: [],
        paths: ["/tmp/repo-a"],
      },
      {
        id: "s2",
        cascadeId: "s2",
        trajectoryId: "t2",
        title: "Other repo",
        status: "ACTION" as const,
        resolvedStatus: "ACTION" as const,
        rawStatus: "",
        needsInput: true,
        actionKind: "proceed",
        isWorking: false,
        hasRunningTasks: false,
        hasError: false,
        errorMessage: null,
        isUnread: true,
        triageBucket: "pending",
        workspaceName: null,
        repoName: "other",
        currentBranch: "dev",
        environmentKind: "local",
        stepCount: 8,
        lastModifiedTime: "2026-12-19T11:00:00Z",
        createdTime: "",
        workspaces: [],
        workspaceUris: [],
        paths: ["/tmp/repo-b"],
      },
    ]

    expect(filterAndSortSessions(sessions, "/tmp/repo-a", { scope: "cwd" }).map((s) => s.id)).toEqual(["s1"])
    expect(filterAndSortSessions(sessions, "/tmp/repo-a", { scope: "all", query: "other" }).map((s) => s.id)).toEqual([
      "s2",
    ])
  })
})
