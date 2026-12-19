import { mergeIncrementalMessages, normalizeMessagesPayload } from "./normalize.js";

/**
 * Create a stream-primary + adaptive-polling fallback watcher for a single cascade.
 *
 * - Prefers WebSocket `/gateway/cascade/stream` with reconnect backoff.
 * - Falls back to adaptive polling (750ms active / 3-5s idle) when WS is down or disabled,
 *   plus a lightweight safety poll so cross-client deletes (404) are detected cleanly.
 * - Tracks `historyEpoch`: resets to a full bounded window when epoch changes, otherwise
 *   polls `afterOffset = Math.max(0, totalMessages - 1)` (omitting `limit`) and merges
 *   mutated tail messages in-place.
 * - Stops cleanly on 404 / deleted session.
 */
export function createCascadeWatcher(client, cascadeId, options = {}) {
  const limit = options.limit ?? 50;
  const activePollMs = options.activePollMs ?? 750;
  const idlePollMs = options.idlePollMs ?? 3500;
  const wsSafetyPollMs = options.wsSafetyPollMs ?? 5000;
  const preferWs = options.preferWs !== false;

  let stopped = false;
  let started = false;
  let wsConn = null;
  let wsToken = 0;
  let wsConnected = false;
  let wsReconnectAttempts = 0;
  let wsRetryTimer = null;
  let pollTimer = null;
  let polling = false;

  let historyEpoch = null;
  let totalMessages = 0;
  let hasMore = false;
  let messages = [];
  let trajectoryId = options.fallbackTrajectoryId || "";
  let lastSnapshot = null;

  function clearTimers() {
    if (wsRetryTimer) {
      clearTimeout(wsRetryTimer);
      wsRetryTimer = null;
    }
    if (pollTimer) {
      clearTimeout(pollTimer);
      pollTimer = null;
    }
  }

  function closeWs() {
    wsToken += 1;
    wsConnected = false;
    if (wsRetryTimer) {
      clearTimeout(wsRetryTimer);
      wsRetryTimer = null;
    }
    if (wsConn) {
      try {
        wsConn.close();
      } catch {}
      wsConn = null;
    }
  }

  function applySnapshot(snapshot, { incremental = false } = {}) {
    if (stopped) return null;
    if (snapshot.trajectoryId) trajectoryId = snapshot.trajectoryId;

    const incomingEpoch = snapshot.historyEpoch;
    const sameEpoch =
      historyEpoch !== null &&
      (incomingEpoch === null || incomingEpoch === historyEpoch);

    if (incremental && sameEpoch) {
      messages = mergeIncrementalMessages(messages, snapshot.messages);
    } else if (incomingEpoch !== null && historyEpoch !== null && incomingEpoch !== historyEpoch) {
      messages = snapshot.messages.slice();
      historyEpoch = incomingEpoch;
      hasMore = snapshot.hasMore;
    } else {
      if (incremental && messages.length > 0) {
        messages = mergeIncrementalMessages(messages, snapshot.messages);
      } else {
        messages = snapshot.messages.slice();
        hasMore = snapshot.hasMore;
      }
      if (incomingEpoch !== null) historyEpoch = incomingEpoch;
    }

    totalMessages = Math.max(snapshot.totalMessages || 0, messages.length);
    const merged = {
      ...snapshot,
      cascadeId: snapshot.cascadeId || cascadeId,
      trajectoryId: snapshot.trajectoryId || trajectoryId,
      historyEpoch,
      totalMessages,
      hasMore,
      messages: messages.slice(),
    };
    lastSnapshot = merged;
    options.onUpdate?.(merged);
    return merged;
  }

  function nextPollDelay() {
    if (wsConnected) return wsSafetyPollMs;
    return lastSnapshot?.isBusy ? activePollMs : idlePollMs;
  }

  function schedulePoll(delayOverride) {
    if (stopped) return;
    if (pollTimer) {
      clearTimeout(pollTimer);
      pollTimer = null;
    }
    const delay = delayOverride ?? nextPollDelay();
    pollTimer = setTimeout(() => {
      pollTimer = null;
      void pollOnce();
    }, delay);
    pollTimer.unref?.();
  }

  async function pollOnce({ forceFull = false } = {}) {
    if (stopped || polling) return;
    polling = true;
    try {
      const useIncremental = !forceFull && historyEpoch !== null && totalMessages > 0;
      const snap = useIncremental
        ? await client.getMessages(cascadeId, {
            afterOffset: Math.max(0, totalMessages - 1),
            fallbackTrajectoryId: trajectoryId,
          })
        : await client.getMessages(cascadeId, {
            limit,
            fallbackTrajectoryId: trajectoryId,
          });

      if (stopped) return;

      if (useIncremental && snap.historyEpoch !== null && snap.historyEpoch !== historyEpoch) {
        // History epoch rotated (compaction/rewrite/rewind): reset bounded full window.
        const fullSnap = await client.getMessages(cascadeId, {
          limit,
          fallbackTrajectoryId: trajectoryId,
        });
        if (!stopped) applySnapshot(fullSnap, { incremental: false });
      } else {
        applySnapshot(snap, { incremental: useIncremental });
      }
    } catch (err) {
      if (stopped) return;
      if (err?.code === "not_found" || err?.status === 404) {
        stop();
        options.onDeleted?.({ cascadeId, reason: err.message });
        return;
      }
      options.onError?.(err);
    } finally {
      polling = false;
      if (!stopped) schedulePoll();
    }
  }

  async function connectWs() {
    if (stopped || !preferWs) return;
    closeWs();
    const myToken = wsToken;
    try {
      const conn = await client.openCascadeStream(cascadeId, {
        onOpen: () => {
          if (stopped || myToken !== wsToken) return;
          wsConnected = true;
          wsReconnectAttempts = 0;
          options.onTransport?.({ transport: "ws", connected: true });
          schedulePoll(wsSafetyPollMs);
        },
        onMessage: (raw) => {
          if (stopped || myToken !== wsToken) return;
          let parsed;
          try {
            parsed = JSON.parse(typeof raw === "string" ? raw : raw.toString("utf8"));
          } catch {
            return;
          }
          if (parsed.cascadeId && parsed.cascadeId !== cascadeId) return;
          if (parsed.type === "progress" || parsed.type === "noop" || parsed.type === "retry") return;

          const snap = normalizeMessagesPayload(parsed, {
            fallbackTrajectoryId: trajectoryId,
          });
          if (historyEpoch !== null && snap.historyEpoch !== null && snap.historyEpoch !== historyEpoch) {
            void pollOnce({ forceFull: true });
            return;
          }
          const isPartial = snap.incremental || (messages.length > 0 && snap.messages.length < messages.length);
          applySnapshot(snap, { incremental: isPartial });
        },
        onError: (err) => {
          if (stopped || myToken !== wsToken) return;
          options.onError?.(err);
        },
        onClose: () => {
          if (stopped || myToken !== wsToken) return;
          wsConn = null;
          const wasConnected = wsConnected;
          wsConnected = false;
          if (wasConnected) {
            options.onTransport?.({ transport: "poll", connected: false });
          }
          schedulePoll(lastSnapshot?.isBusy ? activePollMs : idlePollMs);
          wsReconnectAttempts += 1;
          const delay = Math.min(5000, 700 * Math.pow(1.7, Math.min(wsReconnectAttempts, 5)));
          wsRetryTimer = setTimeout(() => {
            wsRetryTimer = null;
            if (!stopped && myToken === wsToken) void connectWs();
          }, delay);
          wsRetryTimer.unref?.();
        },
      });
      if (stopped || myToken !== wsToken) {
        try {
          conn.close();
        } catch {}
        return;
      }
      wsConn = conn;
    } catch (err) {
      if (stopped || myToken !== wsToken) return;
      options.onError?.(err);
      wsRetryTimer = setTimeout(() => {
        wsRetryTimer = null;
        if (!stopped && myToken === wsToken) void connectWs();
      }, 2000);
      wsRetryTimer.unref?.();
    }
  }

  function start() {
    if (started || stopped) return;
    started = true;
    void pollOnce({ forceFull: true }).then(() => {
      if (!stopped && preferWs) {
        void connectWs();
      }
    });
  }

  function stop() {
    if (stopped) return;
    stopped = true;
    closeWs();
    clearTimers();
  }

  return {
    cascadeId,
    start,
    stop,
    refresh: (opts) => pollOnce(opts),
    getSnapshot: () => lastSnapshot,
    isStopped: () => stopped,
    isWsConnected: () => wsConnected,
  };
}
