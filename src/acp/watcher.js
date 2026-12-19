/**
 * Event-driven push watcher backed directly by the official `agy acp` client's
 * live `session/update` and `session/request_permission` stream.
 *
 * Zero WebSockets, zero HTTP polling loops.
 *
 * @param {ReturnType<import("./client.js").createAcpClient>} client
 * @param {string} cascadeId
 * @param {{
 *   limit?: number,
 *   cwd?: string,
 *   onUpdate?: (snapshot: any) => void,
 *   onError?: (error: Error) => void,
 *   onDeleted?: (info: { cascadeId: string, reason: string }) => void,
 * }} [options]
 */
export function createCascadeWatcher(client, cascadeId, options = {}) {
  const limit = options.limit ?? 100;
  const cwd = options.cwd;
  const onUpdate = options.onUpdate || (() => {});
  const onError = options.onError || (() => {});
  const onDeleted = options.onDeleted || (() => {});

  let stopped = false;
  let unsubscribe = null;
  let latestSnapshot = null;

  function emitSnapshot(snap) {
    if (stopped || !snap) return;
    const sliced =
      limit > 0 && Array.isArray(snap.messages) && snap.messages.length > limit
        ? {
            ...snap,
            hasMore: true,
            messages: snap.messages.slice(snap.messages.length - limit),
          }
        : snap;
    latestSnapshot = sliced;
    onUpdate(sliced);
  }

  async function refresh(refreshOpts = {}) {
    if (stopped) return;
    try {
      const snap = await client.getMessages(cascadeId, {
        limit,
        cwd,
        forceReload: Boolean(refreshOpts.forceReload),
      });
      if (stopped) return;
      emitSnapshot(snap);
    } catch (err) {
      if (stopped) return;
      if (err?.code === "not_found" || err?.status === 404) {
        stop();
        onDeleted({ cascadeId, reason: err?.message || "Session not found" });
        return;
      }
      onError(err instanceof Error ? err : new Error(String(err)));
    }
  }

  function start() {
    if (stopped) return;
    if (!unsubscribe && typeof client.subscribeSession === "function") {
      unsubscribe = client.subscribeSession(cascadeId, (event) => {
        if (stopped || !event) return;
        if (event.type === "update" && event.snapshot) {
          emitSnapshot(event.snapshot);
        } else if (event.type === "deleted") {
          stop();
          onDeleted({ cascadeId, reason: event.reason || "Session deleted" });
        } else if (event.type === "error" && event.error) {
          onError(event.error instanceof Error ? event.error : new Error(String(event.error)));
        }
      });
    }
    void refresh();
  }

  function stop() {
    if (stopped) return;
    stopped = true;
    if (unsubscribe) {
      try {
        unsubscribe();
      } catch {
        // ignore
      }
      unsubscribe = null;
    }
  }

  return {
    cascadeId,
    start,
    stop,
    refresh,
    getSnapshot: () => latestSnapshot,
    isStopped: () => stopped,
    isWsConnected: () => (typeof client.isConnected === "function" ? client.isConnected() : true),
  };
}
