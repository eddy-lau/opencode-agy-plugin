import { describe, expect, test } from "bun:test";
import { EventEmitter } from "node:events";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import {
  GatewayError,
  buildAcpSpawnArgs,
  canonicalizePromptSlash,
  classifyAcpError,
  createAcpClient,
  createCascadeWatcher,
  createGatewayClient,
  cwdMatchRank,
  cwdMatches,
  formatUnifiedDiff,
  interactionDedupKey,
  isRecoverableTransportError,
  mergeIncrementalMessages,
  normalizeMessagesPayload,
  normalizeModelsPayload,
  parseAgyModelsOutput,
  redactText,
  resolveAgyBin,
  resolveCanonicalModel,
  sanitizeAcpChildEnv,
  toWorkspaceUri,
} from "../src/acp/index.js";

/**
 * In-memory mock child_process for testing AcpTransport & createAcpClient
 * without spawning any real external process.
 */
function createMockAcpHarness(handlers = {}) {
  const sentToServer = [];
  const wireEvents = [];
  const spawnCalls = [];
  let activeProc = null;

  function makeFakeChild() {
    const proc = new EventEmitter();
    proc.pid = 4242;
    proc.killed = false;
    proc.stdout = new EventEmitter();
    proc.stdout.setEncoding = () => {};
    proc.stderr = new EventEmitter();
    proc.stderr.setEncoding = () => {};
    proc.stdin = new EventEmitter();
    proc.stdin.destroyed = false;
    proc.stdin.writable = true;

    let inBuf = "";
    proc.stdin.write = (chunk) => {
      inBuf += typeof chunk === "string" ? chunk : chunk.toString("utf8");
      let idx;
      while ((idx = inBuf.indexOf("\n")) >= 0) {
        const line = inBuf.slice(0, idx).trim();
        inBuf = inBuf.slice(idx + 1);
        if (!line) continue;
        const msg = JSON.parse(line);
        sentToServer.push(msg);
        queueMicrotask(() => handleClientFrame(proc, msg));
      }
      return true;
    };
    proc.stdin.end = () => {
      proc.stdin.writable = false;
    };
    proc.kill = (sig) => {
      if (proc.killed) return true;
      proc.killed = true;
      queueMicrotask(() => proc.emit("exit", 0, sig || "SIGTERM"));
      return true;
    };
    return proc;
  }

  function pushToClient(proc, obj) {
    proc.stdout.emit("data", `${JSON.stringify(obj)}\n`);
  }

  async function handleClientFrame(proc, msg) {
    if (msg.id !== undefined && msg.method) {
      if (msg.method === "initialize") {
        const res = handlers.initialize
          ? await handlers.initialize(msg.params, { push: (o) => pushToClient(proc, o) })
          : {
              protocolVersion: 1,
              agentInfo: { name: "Antigravity ACP Server", version: "1.6.1" },
              agentCapabilities: { loadSession: true },
              authMethods: [{ id: "oauth-personal", name: "Continue with Google" }],
            };
        pushToClient(proc, { jsonrpc: "2.0", id: msg.id, result: res });
        return;
      }

      const fn = handlers[msg.method];
      if (!fn) {
        pushToClient(proc, {
          jsonrpc: "2.0",
          id: msg.id,
          error: { code: -32601, message: `Unhandled mock method: ${msg.method}` },
        });
        return;
      }

      try {
        const result = await fn(msg.params, { push: (o) => pushToClient(proc, o), proc });
        if (result && result.__rpcError) {
          pushToClient(proc, { jsonrpc: "2.0", id: msg.id, error: result.__rpcError });
        } else {
          pushToClient(proc, { jsonrpc: "2.0", id: msg.id, result: result ?? {} });
        }
      } catch (err) {
        pushToClient(proc, {
          jsonrpc: "2.0",
          id: msg.id,
          error: { code: -32603, message: err?.message || String(err) },
        });
      }
      return;
    }

    // Response from client to server->client request (e.g. session/request_permission)
    if (msg.id !== undefined && !msg.method) {
      handlers.onClientResponse?.(msg, { push: (o) => pushToClient(proc, o) });
      return;
    }

    // Notification from client (e.g. session/cancel)
    if (msg.method) {
      handlers[msg.method]?.(msg.params, { push: (o) => pushToClient(proc, o) });
    }
  }

  const spawnFn = (command, args, opts) => {
    spawnCalls.push({ command, args, opts });
    activeProc = makeFakeChild();
    return activeProc;
  };

  return {
    spawnFn,
    sentToServer,
    wireEvents,
    spawnCalls,
    push: (obj) => activeProc && pushToClient(activeProc, obj),
    crash: (code = 1) => activeProc?.emit("exit", code, null),
  };
}

describe("url, agy binary resolution & workspace helpers", () => {
  test("resolveAgyBin prioritizes explicit > AGY_BIN > PATH > ~/.local/bin/agy", () => {
    expect(resolveAgyBin("/custom/agy", { AGY_BIN: "/env/agy" })).toBe("/custom/agy");
    expect(resolveAgyBin(undefined, { AGY_BIN: "/env/agy" })).toBe("/env/agy");

    const foundOnPath = resolveAgyBin(
      undefined,
      { PATH: "/usr/bin:/opt/bin" },
      {
        existsSync: (p) => p === "/opt/bin/agy",
        homedir: () => "/Users/tester",
      }
    );
    expect(foundOnPath).toBe("/opt/bin/agy");

    const foundInLocal = resolveAgyBin(
      undefined,
      { PATH: "/usr/bin" },
      {
        existsSync: (p) => p === "/Users/tester/.local/bin/agy",
        homedir: () => "/Users/tester",
      }
    );
    expect(foundInLocal).toBe("/Users/tester/.local/bin/agy");
  });

  test("sanitizeAcpChildEnv strips HERDR_* vars (case-insensitive) and preserves all other env vars", () => {
    const original = {
      PATH: "/usr/bin:/bin",
      HOME: "/Users/tester",
      AGY_BIN: "/opt/bin/agy",
      KEEP_ME: "yes",
      HERDR_ENV: "1",
      HERDR_PANE_ID: "pane-1",
      HERDR_SOCKET_PATH: "/tmp/herdr.sock",
      herdr_tab_id: "tab-1",
      Herdr_MixedCase: "drop",
    };
    const sanitized = sanitizeAcpChildEnv(original);
    expect(sanitized).toEqual({
      PATH: "/usr/bin:/bin",
      HOME: "/Users/tester",
      AGY_BIN: "/opt/bin/agy",
      KEEP_ME: "yes",
    });
    expect(sanitized).not.toBe(original);
    expect(original.HERDR_ENV).toBe("1");
    expect(original.herdr_tab_id).toBe("tab-1");
  });

  test("redactText strips tokens, bearer headers, and API keys", () => {
    const out = redactText("Error: Bearer abcdef1234567890 AIzaSyD12345678901234567890 https://x.dev?token=secret99");
    expect(out).not.toContain("abcdef1234567890");
    expect(out).not.toContain("AIzaSyD");
    expect(out).not.toContain("secret99");
    expect(out).toContain("token=REDACTED");
  });

  test("buildAcpSpawnArgs supports official flags and only emits --dangerously-skip-permissions when explicitly opted in", () => {
    const args = buildAcpSpawnArgs({
      processPerSession: true,
      sandbox: true,
      addDirs: ["/tmp/a", "/tmp/b"],
      agent: "coding",
      disableTelemetry: true,
    });
    expect(args).toEqual([
      "acp",
      "--process-per-session",
      "--sandbox",
      "--add-dir",
      "/tmp/a",
      "--add-dir",
      "/tmp/b",
      "--agent",
      "coding",
      "--disable-telemetry",
    ]);
    expect(args).not.toContain("--dangerously-skip-permissions");

    const skipArgs = buildAcpSpawnArgs({ dangerouslySkipPermissions: true });
    expect(skipArgs).toEqual(["acp", "--dangerously-skip-permissions"]);
  });

  test("bidirectional cwdMatches with realpath canonicalization", () => {
    const base = fs.mkdtempSync(path.join(os.tmpdir(), "agy-cwd-test-"));
    const child = path.join(base, "packages", "sub");
    const link = path.join(base, "symlink-sub");
    fs.mkdirSync(child, { recursive: true });
    fs.symlinkSync(child, link);
    try {
      const realBase = fs.realpathSync(base);
      const realChild = fs.realpathSync(child);
      expect(toWorkspaceUri(link)).toBe(`file://${encodeURI(realChild)}`);
      expect(toWorkspaceUri(link).endsWith("/")).toBe(false);

      expect(cwdMatchRank([realChild], link)).toBe(3);
      expect(cwdMatchRank([realChild], realBase)).toBe(2);
      expect(cwdMatchRank([realBase], realChild)).toBe(1);
      expect(cwdMatchRank(["/nonexistent-other-dir"], realChild)).toBe(0);

      expect(cwdMatches({ paths: [realBase] }, realChild)).toBe(true);
      expect(cwdMatches({ paths: [realChild] }, realBase)).toBe(true);
    } finally {
      fs.rmSync(base, { recursive: true, force: true });
    }
  });
});

describe("models, slash commands & normalization", () => {
  test("parseAgyModelsOutput parses piped tab output and TTY spinner output cleanly", () => {
    const piped = [
      "Fetching available models...",
      "gemini-4-neon-high\tGemini Neon (High)",
      "claude-opus-5-5-high\tClaude Opus 5.5 (High)",
      "MODEL_PLACEHOLDER_M99\tShould Be Ignored",
    ].join("\n");
    const parsed = parseAgyModelsOutput(piped);
    expect(parsed.map((m) => m.id)).toEqual(["gemini-4-neon-high", "claude-opus-5-5-high"]);
    expect(parsed[0].provider).toBe("google");
    expect(parsed[1].provider).toBe("anthropic");
    expect(parsed[0].thinking).toBe(true);

    const tty = "\r⠋ Fetching available models...\rgemini-4-hydrogen-low         Gemini Hydrogen (Low)\n";
    expect(parseAgyModelsOutput(tty).map((m) => [m.id, m.name])).toEqual([
      ["gemini-4-hydrogen-low", "Gemini Hydrogen (Low)"],
    ]);
  });

  test("normalizeModelsPayload strips accountEmail and resolveCanonicalModel rejects placeholders", () => {
    const payload = normalizeModelsPayload({
      accountEmail: "secret@example.com",
      desktopActiveModel: "gemini-4-neon-high",
      models: [
        { id: "gemini-4-neon-high", name: "Gemini Neon (High)" },
        { id: "claude-opus-5-5-high", name: "Claude Opus 5.5 (High)" },
      ],
    });
    expect("accountEmail" in payload).toBe(false);
    expect(resolveCanonicalModel("opus", payload.models).id).toBe("claude-opus-5-5-high");
    expect(() => resolveCanonicalModel("MODEL_PLACEHOLDER_M532", payload.models)).toThrow(/canonical model slug/i);
  });

  test("canonicalizePromptSlash preserves canonical mixed-case slash command name", () => {
    const map = new Map([["mycustomcmd", { name: "MyCustomCmd", title: "/MyCustomCmd", description: "", kind: "skill" }]]);
    const built = canonicalizePromptSlash("/mycustomcmd build thing", map);
    expect(built.isSlash).toBe(true);
    expect(built.text).toBe("/MyCustomCmd build thing");
  });

  test("normalizeMessagesPayload & mergeIncrementalMessages preserve markdown and dedup keys", () => {
    const norm = normalizeMessagesPayload({
      cascadeId: "cid-1",
      status: "IDLE",
      messages: [
        { id: "m1", type: "user", text: "Check [foo](file:///tmp/foo.ts)" },
        { id: "m2", type: "agent", text: "See `code`" },
      ],
      pendingInteraction: {
        type: "run_command",
        stepIndex: 9,
        substepIndex: 2,
        title: "Run tests",
        options: [],
      },
    });
    expect(norm.resolvedStatus).toBe("ACTION");
    expect(norm.messages[0].text).toBe("Check [foo](file:///tmp/foo.ts)");
    expect(norm.pendingInteraction.key).toBe("run_command:9:2:cid-1");
    expect(interactionDedupKey({ type: "run_command", stepIndex: 9, substepIndex: 3, trajectoryId: "cid-1" })).not.toBe(
      norm.pendingInteraction.key
    );

    const merged = mergeIncrementalMessages(norm.messages, [
      { id: "m2", type: "agent", text: "See `code` updated" },
      { id: "m3", type: "tools", text: "ran 1 tool" },
    ]);
    expect(merged.map((m) => m.id)).toEqual(["m1", "m2", "m3"]);
    expect(merged[1].text).toBe("See `code` updated");
  });

  test("classifyAcpError maps -32000 auth_required and -32002 not_found", () => {
    expect(classifyAcpError({ code: -32000, message: "Authentication required" })).toMatchObject({
      code: "auth_required",
      status: 401,
    });
    expect(classifyAcpError({ code: -32002, message: "Session not found: abc" })).toMatchObject({
      code: "not_found",
      status: 404,
    });
  });
});

describe("official agy acp client & push watcher", () => {
  test("getStatus, listSessions, session/load replay, and models", async () => {
    const harness = createMockAcpHarness({
      "session/list": async () => ({
        sessions: [
          {
            sessionId: "sess-1111-aaaa",
            cwd: "/tmp/repo-a",
            title: "Existing CLI session",
            updatedAt: "2026-12-19T10:00:00Z",
          },
        ],
      }),
      "session/load": async (params, { push }) => {
        push({
          jsonrpc: "2.0",
          method: "session/update",
          params: {
            sessionId: params.sessionId,
            update: {
              sessionUpdate: "available_commands_update",
              availableCommands: [
                { name: "plan", description: "Enter plan mode" },
                { name: "compact", description: "Compact context" },
              ],
            },
          },
        });
        push({
          jsonrpc: "2.0",
          method: "session/update",
          params: {
            sessionId: params.sessionId,
            update: {
              sessionUpdate: "user_message_chunk",
              content: { type: "text", text: "Inspect package.json" },
            },
          },
        });
        push({
          jsonrpc: "2.0",
          method: "session/update",
          params: {
            sessionId: params.sessionId,
            update: {
              sessionUpdate: "agent_thought_chunk",
              content: { type: "text", text: "Reading the file first." },
              messageId: "th-1",
            },
          },
        });
        push({
          jsonrpc: "2.0",
          method: "session/update",
          params: {
            sessionId: params.sessionId,
            update: {
              sessionUpdate: "tool_call",
              toolCallId: "tc-1",
              name: "read_file",
              kind: "read",
              status: "completed",
              title: "Read package.json",
              locations: [{ path: "/tmp/repo-a/package.json", line: 1 }],
            },
          },
        });
        push({
          jsonrpc: "2.0",
          method: "session/update",
          params: {
            sessionId: params.sessionId,
            update: {
              sessionUpdate: "plan",
              entries: [
                { content: "Read manifest", status: "completed" },
                { content: "Summarize", status: "in_progress" },
              ],
            },
          },
        });
        push({
          jsonrpc: "2.0",
          method: "session/update",
          params: {
            sessionId: params.sessionId,
            update: {
              sessionUpdate: "agent_message_chunk",
              content: { type: "text", text: "Package name is `opencode-agy-plugin`." },
              messageId: "ag-1",
            },
          },
        });
        push({
          jsonrpc: "2.0",
          method: "session/update",
          params: {
            sessionId: params.sessionId,
            update: {
              sessionUpdate: "usage_update",
              used: 18000,
              size: 1048576,
              _meta: {
                antigravity: {
                  turnUsage: {
                    inputTokens: 17500,
                    outputTokens: 500,
                    cachedReadTokens: 12000,
                    thoughtTokens: 80,
                  },
                },
              },
            },
          },
        });
        return {
          sessionId: params.sessionId,
          models: {
            currentModelId: "gemini-4-neon-high",
            availableModels: [
              { modelId: "gemini-4-neon-high", name: "Gemini Neon (High)" },
              { modelId: "claude-opus-5-5-high", name: "Claude Opus 5.5 (High)" },
            ],
          },
          modes: {
            currentModeId: "default",
            availableModes: [{ id: "default", name: "Default", description: "Ask before edits" }],
          },
          _meta: { antigravity: { tier: { name: "Google AI Ultra" } } },
        };
      },
    });

    const client = createAcpClient({
      agyBin: "/usr/local/bin/agy",
      spawnFn: harness.spawnFn,
      onWireEvent: (e) => harness.wireEvents.push(e),
    });

    const status = await client.getStatus();
    expect(status.transport).toBe("acp");
    expect(status.upstream.isHealthy).toBe(true);
    expect(status.gateway.name).toBe("Antigravity ACP Server");
    expect(harness.spawnCalls[0].args).toEqual(["acp"]);

    const sessions = await client.listSessions();
    expect(sessions).toHaveLength(1);
    expect(sessions[0].cascadeId).toBe("sess-1111-aaaa");
    expect(sessions[0].paths).toEqual(["/tmp/repo-a"]);

    const snap = await client.getMessages("sess-1111-aaaa");
    expect(snap.messages.map((m) => m.type)).toEqual(["user", "thinking", "tools", "step_plan", "agent"]);
    expect(snap.messages[2].toolDetails[0]).toMatchObject({
      name: "read_file",
      kind: "read",
      status: "completed",
      fileName: "package.json",
    });
    expect(snap.activePlan).toEqual({
      items: [
        { text: "Read manifest", status: "done" },
        { text: "Summarize", status: "in_progress" },
      ],
      doneCount: 1,
      totalCount: 2,
    });
    expect(snap.contextMeter).toMatchObject({
      usedTokens: 18000,
      maxTokens: 1048576,
      inputTokens: 17500,
      outputTokens: 500,
      cacheReadTokens: 12000,
      thinkingTokens: 80,
    });

    const models = await client.getModels();
    expect(models.desktopActiveModel).toBe("gemini-4-neon-high");
    expect(models.models.map((m) => m.id)).toEqual(["gemini-4-neon-high", "claude-opus-5-5-high"]);

    const cmds = await client.getSlashCommands();
    expect(cmds.map((c) => c.name)).toEqual(["plan", "compact"]);
    expect(harness.wireEvents.some((e) => e.kind === "acp.request" && e.method === "session/load")).toBe(true);

    await client.close();
  });

  test("createSession, interactive session/request_permission allow/cancel, stopCascade, and watcher push", async () => {
    const clientReplies = [];
    let cancelReceived = 0;
    let resolveTurn = null;
    let setModelCalls = 0;

    const harness = createMockAcpHarness({
      "session/new": async () => ({
        sessionId: "sess-live-2222",
        models: {
          currentModelId: "gemini-4-neon-high",
          availableModels: [{ modelId: "gemini-4-neon-high", name: "Gemini Neon (High)" }],
        },
        modes: { currentModeId: "default", availableModes: [] },
      }),
      "session/set_model": async () => {
        setModelCalls += 1;
        return {};
      },
      "session/prompt": async (params, { push }) => {
        push({
          jsonrpc: "2.0",
          method: "session/update",
          params: {
            sessionId: params.sessionId,
            update: {
              sessionUpdate: "tool_call",
              toolCallId: "tc-run-1",
              name: "run_command",
              kind: "execute",
              status: "pending",
              title: "echo hi",
              rawInput: { CommandLine: "echo hi" },
            },
          },
        });
        // Server sends permission request with string JSON-RPC id
        push({
          jsonrpc: "2.0",
          id: "perm-1",
          method: "session/request_permission",
          params: {
            sessionId: params.sessionId,
            toolCall: {
              toolCallId: "tc-run-1",
              name: "run_command",
              kind: "execute",
              title: "echo hi",
              rawInput: { CommandLine: "echo hi" },
            },
            options: [
              { optionId: "allow", name: "Allow", kind: "allow_once" },
              { optionId: "deny", name: "Deny", kind: "reject_once" },
            ],
          },
        });

        return new Promise((resolve) => {
          resolveTurn = (outcome) => {
            push({
              jsonrpc: "2.0",
              method: "session/update",
              params: {
                sessionId: params.sessionId,
                update: {
                  sessionUpdate: "tool_call_update",
                  toolCallId: "tc-run-1",
                  status: outcome === "allow" ? "completed" : "failed",
                },
              },
            });
            push({
              jsonrpc: "2.0",
              method: "session/update",
              params: {
                sessionId: params.sessionId,
                update: {
                  sessionUpdate: "agent_message_chunk",
                  content: { type: "text", text: "Done!" },
                  messageId: "m-final",
                },
              },
            });
            resolve({ stopReason: "end_turn", usage: { inputTokens: 100, outputTokens: 10 } });
          };
        });
      },
      "session/cancel": () => {
        cancelReceived += 1;
        resolveTurn?.("cancelled");
      },
      onClientResponse(msg) {
        clientReplies.push(msg);
        if (msg.id === "perm-1") {
          const opt = msg.result?.outcome?.optionId || "cancelled";
          resolveTurn?.(opt);
        }
      },
    });

    const client = createGatewayClient({ agyBin: "/usr/local/bin/agy", spawnFn: harness.spawnFn });

    // Creating without explicit model must NOT call session/set_model
    const created = await client.createSession({ workspaceDir: "/tmp", prompt: "Run echo hi" });
    expect(created.cascadeId).toBe("sess-live-2222");
    expect(setModelCalls).toBe(0);

    const updates = [];
    const watcher = createCascadeWatcher(client, created.cascadeId, {
      onUpdate: (snap) => updates.push(snap),
    });
    watcher.start();

    // Wait briefly for mock session/request_permission to arrive
    await new Promise((r) => setTimeout(r, 25));

    const actionSnap = updates.find((s) => s.pendingInteraction);
    expect(actionSnap).toBeDefined();
    expect(actionSnap.resolvedStatus).toBe("ACTION");
    expect(actionSnap.pendingInteraction.type).toBe("run_command");
    expect(actionSnap.pendingInteraction.target).toBe("echo hi");
    expect(actionSnap.pendingInteraction.options.map((o) => o.id)).toEqual(["allow", "deny"]);

    // Submit interactive approval -> replies with exact string JSON-RPC id
    await client.submitInteraction({
      cascadeId: created.cascadeId,
      interaction: actionSnap.pendingInteraction,
      optionId: "allow",
      allow: true,
    });

    await created.turnPromise;
    expect(clientReplies).toEqual([
      {
        jsonrpc: "2.0",
        id: "perm-1",
        result: { outcome: { outcome: "selected", optionId: "allow" } },
      },
    ]);

    const finalSnap = watcher.getSnapshot();
    expect(finalSnap.isBusy).toBe(false);
    expect(finalSnap.resolvedStatus).toBe("IDLE");
    expect(finalSnap.messages.some((m) => m.type === "agent" && m.text === "Done!")).toBe(true);

    // Stop sends session/cancel cleanly
    await client.stopCascade(created.cascadeId);
    expect(cancelReceived).toBe(1);

    watcher.stop();
    await client.close();
  });

  test("deleteSession validates IDs, calls agy conversations clean --yes, and notifies watchers", async () => {
    const execCalls = [];
    const harness = createMockAcpHarness({
      "session/close": async () => ({}),
    });

    const client = createAcpClient({
      agyBin: "/opt/bin/agy",
      spawnFn: harness.spawnFn,
      execFileFn: async (file, args) => {
        execCalls.push({ file, args });
        return { stdout: "Deleted 1 conversation(s)", stderr: "" };
      },
    });

    // Rejects unsafe/flag-like IDs
    await expect(client.deleteSession("--older-than=1d")).rejects.toMatchObject({ code: "invalid_params" });
    await expect(client.deleteSession("../evil")).rejects.toMatchObject({ code: "invalid_params" });

    const deleted = [];
    const watcher = createCascadeWatcher(client, "sess-delete-3333", {
      onDeleted: (info) => deleted.push(info),
    });
    watcher.start();

    const res = await client.deleteSession("sess-delete-3333");
    expect(res).toEqual({ cascadeId: "sess-delete-3333", deleted: true });
    expect(execCalls).toEqual([
      { file: "/opt/bin/agy", args: ["conversations", "clean", "--yes", "sess-delete-3333"] },
    ]);
    expect(deleted).toHaveLength(1);
    expect(watcher.isStopped()).toBe(true);

    await client.close();
  });

  test("surfaces typed auth_required (-32000) and not_found (-32002) errors", async () => {
    const harness = createMockAcpHarness({
      "session/list": async () => ({ __rpcError: { code: -32000, message: "Authentication required" } }),
      "session/load": async () => ({ __rpcError: { code: -32002, message: "Session not found: missing-id" } }),
    });

    const client = createAcpClient({ agyBin: "/usr/local/bin/agy", spawnFn: harness.spawnFn });
    await expect(client.listSessions()).rejects.toMatchObject({ code: "auth_required", status: 401 });
    await expect(client.getMessages("missing-id")).rejects.toMatchObject({ code: "not_found", status: 404 });

    await client.close();
  });

  test("sendMessage({ mode }) and proceedPlan({ restoreMode }) call session/set_mode only when needed", async () => {
    const setModes = [];
    const harness = createMockAcpHarness({
      "session/new": async () => ({
        sessionId: "sess-mode-4444",
        models: { currentModelId: "gemini-4-neon-high", availableModels: [] },
        modes: { currentModeId: "default", availableModes: [] },
      }),
      "session/set_mode": async (params) => {
        setModes.push(params.modeId);
        return {};
      },
      "session/prompt": async () => ({ stopReason: "end_turn" }),
    });

    const client = createAcpClient({ agyBin: "/usr/local/bin/agy", spawnFn: harness.spawnFn });
    const created = await client.createSession({ workspaceDir: "/tmp", mode: "plan" });
    expect(created.mode).toBe("plan");
    expect(setModes).toEqual(["plan"]);

    // Sending with same mode ("plan") does not issue a redundant session/set_mode
    await client.sendMessage({ cascadeId: created.cascadeId, text: "Refine plan", mode: "plan", waitForCompletion: true });
    expect(setModes).toEqual(["plan"]);

    // proceedPlan restores requested non-plan mode ("accept-edits")
    await client.proceedPlan({ cascadeId: created.cascadeId, restoreMode: "accept-edits" });
    expect(setModes).toEqual(["plan", "accept-edits"]);

    // Explicit mode change on follow-up message issues session/set_mode
    await client.sendMessage({ cascadeId: created.cascadeId, text: "Auto now", mode: "auto", waitForCompletion: true });
    expect(setModes).toEqual(["plan", "accept-edits", "auto"]);

    await client.close();
  });

  test("setDangerouslySkipPermissions restarts single subprocess, reloads sessions, and guards busy turns", async () => {
    let loadCalls = 0;
    let releasePrompt = null;
    const harness = createMockAcpHarness({
      "session/new": async () => ({
        sessionId: "sess-skip-5555",
        models: { currentModelId: "gemini-4-neon-high", availableModels: [] },
        modes: { currentModeId: "default", availableModes: [] },
      }),
      "session/load": async (params) => {
        loadCalls += 1;
        return {
          sessionId: params.sessionId,
          models: { currentModelId: "gemini-4-neon-high", availableModels: [] },
          modes: { currentModeId: "default", availableModes: [] },
        };
      },
      "session/prompt": async () =>
        new Promise((resolve) => {
          if (releasePrompt === "immediate") {
            resolve({ stopReason: "end_turn" });
            return;
          }
          releasePrompt = () => resolve({ stopReason: "end_turn" });
        }),
    });

    const client = createAcpClient({ agyBin: "/usr/local/bin/agy", spawnFn: harness.spawnFn });

    // Default starts strictly interactive without --dangerously-skip-permissions
    const created = await client.createSession({ workspaceDir: "/tmp" });
    expect(harness.spawnCalls.map((c) => c.args)).toEqual([["acp"]]);
    expect(client.getDangerouslySkipPermissions()).toBe(false);
    expect((await client.getStatus()).skipPermissions).toBe(false);

    // Enable -> restarts single subprocess with --dangerously-skip-permissions
    const onRes = await client.setDangerouslySkipPermissions(true);
    expect(onRes).toEqual({ skipPermissions: true, restarted: true });
    expect(harness.spawnCalls.map((c) => c.args)).toEqual([["acp"], ["acp", "--dangerously-skip-permissions"]]);
    expect(client.getDangerouslySkipPermissions()).toBe(true);
    expect((await client.getStatus()).skipPermissions).toBe(true);

    // Re-enabling while already enabled is a no-op (no extra spawn)
    const noopRes = await client.setDangerouslySkipPermissions(true);
    expect(noopRes).toEqual({ skipPermissions: true, restarted: false });
    expect(harness.spawnCalls).toHaveLength(2);

    // Next turn transparently calls session/load on the restarted subprocess
    const turn = await client.sendMessage({ cascadeId: created.cascadeId, text: "Run command" });
    expect(loadCalls).toBe(1);

    // Busy-turn guard refuses to restart while prompt is active
    await expect(client.setDangerouslySkipPermissions(false)).rejects.toMatchObject({
      code: "busy",
      status: 409,
    });
    expect(harness.spawnCalls).toHaveLength(2);

    // Finish turn, then restore normal permissions cleanly
    releasePrompt();
    await turn.turnPromise;

    const offRes = await client.setDangerouslySkipPermissions(false);
    expect(offRes).toEqual({ skipPermissions: false, restarted: true });
    expect(harness.spawnCalls.map((c) => c.args)).toEqual([
      ["acp"],
      ["acp", "--dangerously-skip-permissions"],
      ["acp"],
    ]);
    expect(client.getDangerouslySkipPermissions()).toBe(false);
    expect((await client.getStatus()).skipPermissions).toBe(false);

    // Next message reloads again onto the restored normal subprocess
    releasePrompt = "immediate";
    await client.sendMessage({ cascadeId: created.cascadeId, text: "After restore", waitForCompletion: true });
    expect(loadCalls).toBe(2);

    await client.close();

    // Constructor option dangerouslySkipPermissions: true starts with flag directly
    const optHarness = createMockAcpHarness({});
    const optClient = createAcpClient({
      agyBin: "/usr/local/bin/agy",
      spawnFn: optHarness.spawnFn,
      dangerouslySkipPermissions: true,
    });
    expect((await optClient.getStatus()).skipPermissions).toBe(true);
    expect(optHarness.spawnCalls.map((c) => c.args)).toEqual([["acp", "--dangerously-skip-permissions"]]);
    await optClient.close();
  });

  test("scheduleSettingsReload waits for active turn to finish and restarts cleanly, and write-in steers via session/prompt", async () => {
    const promptTexts = [];
    const clientReplies = [];
    let resolveTurn1 = null;
    let loadCalls = 0;

    const harness = createMockAcpHarness({
      "session/new": async () => ({
        sessionId: "sess-steer-6666",
        models: { currentModelId: "gemini-4-neon-high", availableModels: [] },
        modes: { currentModeId: "default", availableModes: [] },
      }),
      "session/load": async (params) => {
        loadCalls += 1;
        return {
          sessionId: params.sessionId,
          models: { currentModelId: "gemini-4-neon-high", availableModels: [] },
          modes: { currentModeId: "default", availableModes: [] },
        };
      },
      "session/prompt": async (params, { push }) => {
        const text = params?.prompt?.[0]?.text || "";
        promptTexts.push(text);
        if (text === "Run echo") {
          push({
            jsonrpc: "2.0",
            id: "perm-steer-1",
            method: "session/request_permission",
            params: {
              sessionId: params.sessionId,
              toolCall: {
                toolCallId: "tc-steer-1",
                name: "run_command",
                kind: "execute",
                title: "echo test",
                rawInput: { CommandLine: "echo test" },
              },
              options: [
                { optionId: "allow", name: "Allow", kind: "allow_once" },
                { optionId: "deny", name: "Deny", kind: "reject_once" },
              ],
            },
          });
          return new Promise((resolve) => {
            resolveTurn1 = () => resolve({ stopReason: "end_turn" });
          });
        }
        return { stopReason: "end_turn" };
      },
      onClientResponse(msg, { push }) {
        clientReplies.push(msg);
        if (msg.id === "perm-steer-1") {
          push({
            jsonrpc: "2.0",
            method: "session/update",
            params: {
              sessionId: "sess-steer-6666",
              update: {
                sessionUpdate: "tool_call_update",
                toolCallId: "tc-steer-1",
                status: "failed",
              },
            },
          });
        }
      },
    });

    const client = createAcpClient({ agyBin: "/usr/local/bin/agy", spawnFn: harness.spawnFn });
    const created = await client.createSession({ workspaceDir: "/tmp", prompt: "Run echo" });
    await new Promise((r) => setTimeout(r, 25));

    // Schedule settings reload while turn 1 is still active -> must NOT restart yet
    client.scheduleSettingsReload();
    expect(harness.spawnCalls).toHaveLength(1);

    // Submit a custom write-in answer -> denies permission, waits for tool_call_update unlock, then steers
    const snap = client.getCachedSnapshot(created.cascadeId);
    await client.submitInteraction({
      cascadeId: created.cascadeId,
      interaction: snap.pendingInteraction,
      allow: false,
      writeInResponse: "Use printf instead",
    });

    expect(clientReplies).toEqual([
      {
        jsonrpc: "2.0",
        id: "perm-steer-1",
        result: { outcome: { outcome: "selected", optionId: "deny" } },
      },
    ]);
    await new Promise((r) => setTimeout(r, 25));
    expect(promptTexts).toEqual(["Run echo", "Use printf instead"]);
    // Still mid-turn until Turn 1 resolves -> still 1 spawn
    expect(harness.spawnCalls).toHaveLength(1);

    // Resolve Turn 1 -> idle reload restarts agy acp cleanly
    resolveTurn1();
    await created.turnPromise;
    await new Promise((r) => setTimeout(r, 30));
    expect(harness.spawnCalls).toHaveLength(2);
    expect(harness.spawnCalls[1].args).toEqual(["acp"]);

    // Follow-up turn transparently calls session/load on the refreshed process
    await client.sendMessage({ cascadeId: created.cascadeId, text: "Next turn", waitForCompletion: true });
    expect(loadCalls).toBe(1);

    await client.close();
  });

  test("stopCascade awaits active turn settlement and sendMessage recovers once from stale waiting-for-permission error", async () => {
    let cancelCount = 0;
    let promptAttempts = 0;
    let resolveBlockedTurn = null;
    let blockedTurnSettled = false;

    const harness = createMockAcpHarness({
      "session/new": async () => ({
        sessionId: "sess-cancel-7777",
        models: { currentModelId: "gemini-4-neon-high", availableModels: [] },
        modes: { currentModeId: "default", availableModes: [] },
      }),
      "session/prompt": async (params) => {
        const text = params?.prompt?.[0]?.text || "";
        if (text === "Blocked turn") {
          return new Promise((resolve) => {
            resolveBlockedTurn = () => {
              blockedTurnSettled = true;
              resolve({ stopReason: "cancelled" });
            };
          });
        }
        promptAttempts += 1;
        // Simulate stale server-side permission wait on first attempt -> recovers via session/cancel + retry
        if (text === "Fresh prompt after reload" && promptAttempts === 1) {
          return {
            __rpcError: {
              code: -32603,
              message:
                "Can't add this prompt to session sess-cancel-7777: the running prompt is waiting for a permission or question answer; answer it or send session/cancel, then send this prompt again",
            },
          };
        }
        return { stopReason: "end_turn" };
      },
      "session/cancel": () => {
        cancelCount += 1;
        if (resolveBlockedTurn) {
          const fn = resolveBlockedTurn;
          resolveBlockedTurn = null;
          setTimeout(fn, 25);
        }
      },
    });

    const client = createAcpClient({ agyBin: "/usr/local/bin/agy", spawnFn: harness.spawnFn });
    const created = await client.createSession({ workspaceDir: "/tmp", prompt: "Blocked turn" });
    await new Promise((r) => setTimeout(r, 15));

    // stopCascade must wait until the cancelled active turn settles before resolving
    await client.stopCascade(created.cascadeId);
    expect(cancelCount).toBe(1);
    expect(blockedTurnSettled).toBe(true);

    // sendMessage recovers once from stale -32603 waiting-for-permission error via stopCascade + retry
    const res = await client.sendMessage({
      cascadeId: created.cascadeId,
      text: "Fresh prompt after reload",
      waitForCompletion: true,
    });
    expect(res.cascadeId).toBe(created.cascadeId);
    expect(promptAttempts).toBe(2);
    expect(cancelCount).toBe(2);

    await client.close();
  });

  test("spawnFn receives sanitized env without HERDR_* vars while preserving PATH, HOME, and AGY_BIN", async () => {
    const env = {
      PATH: "/usr/bin:/bin",
      HOME: "/Users/tester",
      AGY_BIN: "/opt/bin/agy",
      CUSTOM_ENV: "keep",
      HERDR_ENV: "1",
      HERDR_PANE_ID: "pane-1",
      HERDR_SOCKET_PATH: "/tmp/herdr.sock",
      herdr_tab_id: "tab-1",
    };
    const harness = createMockAcpHarness({});
    const client = createAcpClient({ env, spawnFn: harness.spawnFn });
    await client.getStatus();
    expect(harness.spawnCalls).toHaveLength(1);
    expect(harness.spawnCalls[0].command).toBe("/opt/bin/agy");
    const childEnv = harness.spawnCalls[0].opts.env;
    expect(childEnv).not.toBe(env);
    expect(childEnv.PATH).toBe("/usr/bin:/bin");
    expect(childEnv.HOME).toBe("/Users/tester");
    expect(childEnv.AGY_BIN).toBe("/opt/bin/agy");
    expect(childEnv.CUSTOM_ENV).toBe("keep");
    for (const key of ["HERDR_ENV", "HERDR_PANE_ID", "HERDR_SOCKET_PATH", "herdr_tab_id"]) {
      expect(childEnv).not.toHaveProperty(key);
    }
    await client.close();
  });

  test("default execFileFn passes sanitized env to agy models and agy conversations clean", async () => {
    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "agy-exec-env-test-"));
    const dumpFile = path.join(tmpDir, "env.ndjson");
    const fakeAgy = path.join(tmpDir, "agy");
    fs.writeFileSync(
      fakeAgy,
      [
        "#!/bin/sh",
        `exec "${process.execPath}" -e 'require("node:fs").appendFileSync(process.env.AGY_ENV_DUMP_FILE, JSON.stringify(process.env) + "\\n")'`,
        "",
      ].join("\n")
    );
    fs.chmodSync(fakeAgy, 0o755);
    const env = {
      PATH: process.env.PATH || "/usr/bin:/bin",
      HOME: process.env.HOME || "/tmp",
      AGY_ENV_DUMP_FILE: dumpFile,
      KEEP_ME: "keep",
      HERDR_ENV: "1",
      HERDR_PANE_ID: "pane-1",
      HERDR_SOCKET_PATH: "/tmp/herdr.sock",
      herdr_tab_id: "tab-1",
    };
    try {
      const client = createAcpClient({
        agyBin: fakeAgy,
        env,
        spawnFn: createMockAcpHarness({}).spawnFn,
      });
      await client.getModels();
      await client.deleteSession("sess-env-0001");
      await client.close();

      const entries = fs
        .readFileSync(dumpFile, "utf8")
        .trim()
        .split("\n")
        .filter(Boolean)
        .map((line) => JSON.parse(line));
      expect(entries.length).toBe(2);
      for (const childEnv of entries) {
        expect(childEnv.PATH).toBe(env.PATH);
        expect(childEnv.HOME).toBe(env.HOME);
        expect(childEnv.KEEP_ME).toBe("keep");
        expect(childEnv).not.toHaveProperty("HERDR_ENV");
        expect(childEnv).not.toHaveProperty("HERDR_PANE_ID");
        expect(childEnv).not.toHaveProperty("HERDR_SOCKET_PATH");
        expect(childEnv).not.toHaveProperty("herdr_tab_id");
      }
    } finally {
      fs.rmSync(tmpDir, { recursive: true, force: true });
    }
  });

  test("initialize advertises clientCapabilities.elicitation.form only (omitting fs/terminal)", async () => {
    let initParams = null;
    const harness = createMockAcpHarness({
      initialize: (params) => {
        initParams = params;
        return {
          protocolVersion: 1,
          agentInfo: { name: "Antigravity ACP Server", version: "1.6.2" },
          agentCapabilities: { loadSession: true },
        };
      },
    });
    const client = createAcpClient({ agyBin: "/usr/local/bin/agy", spawnFn: harness.spawnFn });
    await client.getStatus();
    expect(initParams?.clientCapabilities).toEqual({ elicitation: { form: {} } });
    expect(initParams?.clientCapabilities).not.toHaveProperty("fs");
    expect(initParams?.clientCapabilities).not.toHaveProperty("terminal");
    await client.close();
  });

  test("sends multimodal promptBlocks (image, audio, embedded resources, resource_link) verbatim on session/prompt", async () => {
    const receivedPrompts = [];
    const harness = createMockAcpHarness({
      "session/new": () => ({
        sessionId: "sess-media-1",
        models: { currentModelId: "gemini-4-neon-high", availableModels: [] },
        modes: { currentModeId: "default", availableModes: [] },
      }),
      "session/prompt": (params) => {
        receivedPrompts.push(params.prompt);
        return { stopReason: "end_turn" };
      },
    });

    const client = createAcpClient({ agyBin: "/usr/local/bin/agy", spawnFn: harness.spawnFn });
    const blocks = [
      { type: "text", text: "/PLAN inspect this" },
      { type: "image", mimeType: "image/png", data: "iVBORw0KGgo=" },
      { type: "audio", mimeType: "audio/wav", data: "UklGRg==" },
      { type: "resource", resource: { uri: "file:///tmp/a.txt", mimeType: "text/plain", text: "hello" } },
      { type: "resource_link", uri: "https://example.com/spec.pdf", name: "spec.pdf", mimeType: "application/pdf" },
    ];
    const created = await client.createSession({
      workspaceDir: "/tmp",
      prompt: "/PLAN inspect this",
      promptBlocks: blocks,
      waitForCompletion: true,
    });
    expect(created.isSlash).toBe(true);
    expect(receivedPrompts).toHaveLength(1);
    expect(receivedPrompts[0][0]).toEqual({ type: "text", text: "/plan inspect this" });
    expect(receivedPrompts[0][1]).toEqual(blocks[1]);
    expect(receivedPrompts[0][2]).toEqual(blocks[2]);
    expect(receivedPrompts[0][3]).toEqual(blocks[3]);
    expect(receivedPrompts[0][4]).toEqual(blocks[4]);

    // Image-only turn (no text block)
    await client.sendMessage({
      cascadeId: created.cascadeId,
      text: "",
      promptBlocks: [{ type: "image", mimeType: "image/png", data: "AAAA" }],
      waitForCompletion: true,
    });
    expect(receivedPrompts[1]).toEqual([{ type: "image", mimeType: "image/png", data: "AAAA" }]);
    await client.close();
  });

  test("tool_call_update captures inline diffs, content text, and rawOutput fallback, and formatUnifiedDiff renders hunks", async () => {
    const harness = createMockAcpHarness({
      "session/new": () => ({
        sessionId: "sess-diff-1",
        models: { currentModelId: "gemini-4-neon-high", availableModels: [] },
        modes: { currentModeId: "default", availableModes: [] },
      }),
      "session/prompt": (params, { push }) => {
        push({
          jsonrpc: "2.0",
          method: "session/update",
          params: {
            sessionId: params.sessionId,
            update: {
              sessionUpdate: "tool_call",
              toolCallId: "tc-edit-1",
              name: "edit_file",
              kind: "edit",
              status: "in_progress",
              title: "Edit config.json",
            },
          },
        });
        push({
          jsonrpc: "2.0",
          method: "session/update",
          params: {
            sessionId: params.sessionId,
            update: {
              sessionUpdate: "tool_call_update",
              toolCallId: "tc-edit-1",
              status: "completed",
              content: [
                {
                  type: "diff",
                  path: "/tmp/repo/config.json",
                  oldText: '{\n  "debug": false\n}\n',
                  newText: '{\n  "debug": true\n}\n',
                },
              ],
            },
          },
        });
        push({
          jsonrpc: "2.0",
          method: "session/update",
          params: {
            sessionId: params.sessionId,
            update: {
              sessionUpdate: "tool_call",
              toolCallId: "tc-sh-1",
              name: "run_command",
              kind: "execute",
              status: "completed",
              title: "echo hello",
              rawOutput: { stdout: "hello world\n", stderr: "" },
            },
          },
        });
        return { stopReason: "end_turn" };
      },
    });

    const client = createAcpClient({ agyBin: "/usr/local/bin/agy", spawnFn: harness.spawnFn });
    const created = await client.createSession({ workspaceDir: "/tmp", prompt: "edit and run", waitForCompletion: true });
    const snap = client.getCachedSnapshot(created.cascadeId);
    const toolsMsg = snap.messages.find((m) => m.type === "tools");
    expect(toolsMsg.toolDetails).toHaveLength(2);
    expect(toolsMsg.toolDetails[0].diffs).toEqual([
      {
        path: "/tmp/repo/config.json",
        oldText: '{\n  "debug": false\n}\n',
        newText: '{\n  "debug": true\n}\n',
      },
    ]);
    expect(toolsMsg.toolDetails[1].output).toBe("hello world");

    const unified = formatUnifiedDiff("config.json", '{\n  "debug": false\n}\n', '{\n  "debug": true\n}\n');
    expect(unified).toContain("--- a/config.json");
    expect(unified).toContain("+++ b/config.json");
    expect(unified).toContain('-  "debug": false');
    expect(unified).toContain('+  "debug": true');

    const createdFileDiff = formatUnifiedDiff("new.txt", null, "line 1\nline 2\n");
    expect(createdFileDiff).toContain("--- /dev/null");
    expect(createdFileDiff).toContain("+line 1");

    await client.close();
  });

  test("elicitation/create handles typed JSON Schema fields (boolean, integer, oneOf) and coerces responses", async () => {
    const clientReplies = [];
    let resolveTurn = null;
    const harness = createMockAcpHarness({
      "session/new": () => ({
        sessionId: "sess-elicit-1",
        models: { currentModelId: "gemini-4-neon-high", availableModels: [] },
        modes: { currentModeId: "default", availableModes: [] },
      }),
      "session/prompt": (_params, { push }) =>
        new Promise((resolve) => {
          resolveTurn = () => resolve({ stopReason: "end_turn" });
          push({
            jsonrpc: "2.0",
            id: "elicit-1",
            method: "elicitation/create",
            params: {
              sessionId: "sess-elicit-1",
              message: "Configure deploy",
              requestedSchema: {
                type: "object",
                properties: {
                  confirm: { type: "boolean", description: "Proceed with deploy?" },
                  replicas: { type: "integer", description: "Replica count" },
                  region: {
                    type: "string",
                    oneOf: [
                      { const: "us-east", title: "US East" },
                      { const: "eu-west", title: "EU West" },
                    ],
                  },
                },
              },
            },
          });
        }),
      onClientResponse(msg) {
        clientReplies.push(msg);
        if (msg.id === "elicit-1" && resolveTurn) resolveTurn();
      },
    });

    const client = createAcpClient({ agyBin: "/usr/local/bin/agy", spawnFn: harness.spawnFn });
    const created = await client.createSession({ workspaceDir: "/tmp", prompt: "deploy" });
    await new Promise((r) => setTimeout(r, 25));

    const snap = client.getCachedSnapshot(created.cascadeId);
    expect(snap.pendingInteraction?.questions).toHaveLength(3);
    expect(snap.pendingInteraction?.questions[0]?.options.map((o) => o.text)).toEqual(["Yes", "No"]);
    expect(snap.pendingInteraction?.questions[2]?.options.map((o) => o.text)).toEqual(["US East", "EU West"]);

    await client.submitInteraction({
      cascadeId: created.cascadeId,
      interaction: snap.pendingInteraction,
      questionResponses: [
        { selectedOptionIds: ["true"], writeInResponse: "", skipped: false },
        { selectedOptionIds: [], writeInResponse: "3", skipped: false },
        { selectedOptionIds: ["eu-west"], writeInResponse: "", skipped: false },
      ],
    });
    await created.turnPromise;

    expect(clientReplies).toEqual([
      {
        jsonrpc: "2.0",
        id: "elicit-1",
        result: {
          action: "accept",
          content: {
            confirm: true,
            replicas: 3,
            region: "eu-west",
          },
        },
      },
    ]);
    await client.close();
  });

  test("elicitation/create collapses paired _other write-in fields and supports multi-select items.anyOf arrays", async () => {
    const clientReplies = [];
    let resolveTurn = null;
    const harness = createMockAcpHarness({
      "session/new": () => ({
        sessionId: "sess-elicit-askq",
        models: { currentModelId: "gemini-4-neon-high", availableModels: [] },
        modes: { currentModeId: "default", availableModes: [] },
      }),
      "session/prompt": (_params, { push }) =>
        new Promise((resolve) => {
          resolveTurn = () => resolve({ stopReason: "end_turn" });
          push({
            jsonrpc: "2.0",
            id: "elicit-askq-1",
            method: "elicitation/create",
            params: {
              sessionId: "sess-elicit-askq",
              mode: "form",
              message: "The agent has 2 questions.",
              requestedSchema: {
                type: "object",
                properties: {
                  q1: {
                    type: "string",
                    title: "Pick one letter?",
                    oneOf: [
                      { const: "1", title: "Alpha" },
                      { const: "2", title: "Beta" },
                    ],
                  },
                  q1_other: {
                    type: "string",
                    title: "Other",
                    description: "Optional free-form answer to: Pick one letter?",
                  },
                  q2: {
                    type: "array",
                    title: "Pick colors?",
                    items: {
                      anyOf: [
                        { const: "1", title: "Red" },
                        { const: "2", title: "Blue" },
                      ],
                    },
                  },
                  q2_other: {
                    type: "string",
                    title: "Other",
                    description: "Optional free-form answer to: Pick colors?",
                  },
                },
              },
            },
          });
        }),
      onClientResponse(msg) {
        clientReplies.push(msg);
        if (msg.id === "elicit-askq-1" && resolveTurn) resolveTurn();
      },
    });

    const client = createAcpClient({ agyBin: "/usr/local/bin/agy", spawnFn: harness.spawnFn });
    const created = await client.createSession({ workspaceDir: "/tmp", prompt: "ask me" });
    await new Promise((r) => setTimeout(r, 25));

    const snap = client.getCachedSnapshot(created.cascadeId);
    const pi = snap.pendingInteraction;
    // Redundant q1_other & q2_other tabs must be collapsed into q1 and q2 (2 questions, not 4)
    expect(pi?.questions).toHaveLength(2);
    expect(pi?.questions[0]).toMatchObject({
      question: "Pick one letter?",
      isMultiSelect: false,
      hasWriteIn: true,
    });
    expect(pi?.questions[0]?.options.map((o) => o.text)).toEqual(["Alpha", "Beta"]);
    expect(pi?.questions[1]).toMatchObject({
      question: "Pick colors?",
      isMultiSelect: true,
      hasWriteIn: true,
    });
    expect(pi?.questions[1]?.options.map((o) => o.text)).toEqual(["Red", "Blue"]);
    expect(pi?.elicitationFieldSpecs?.map((s) => s.writeInFieldName)).toEqual(["q1_other", "q2_other"]);

    // Submit custom write-in on Q1 (routes to q1_other, NOT q1) + multi-select & write-in on Q2
    await client.submitInteraction({
      cascadeId: created.cascadeId,
      interaction: pi,
      questionResponses: [
        { selectedOptionIds: [], writeInResponse: "Gamma", skipped: false },
        { selectedOptionIds: ["1", "2"], writeInResponse: "Green", skipped: false },
      ],
    });
    await created.turnPromise;

    expect(clientReplies).toEqual([
      {
        jsonrpc: "2.0",
        id: "elicit-askq-1",
        result: {
          action: "accept",
          content: {
            q1_other: "Gamma",
            q2: ["1", "2"],
            q2_other: "Green",
          },
        },
      },
    ]);
    await client.close();
  });

  test("available_commands_update fires onCommandsChanged only when catalog changes", async () => {
    const received = [];
    const harness = createMockAcpHarness({
      "session/new": (_params, { push }) => {
        const cmds = [
          { name: "goal", description: "Goal mode" },
          { name: "browser", description: "Browser agent" },
          { name: "frontend-design", description: "Skill: frontend design" },
        ];
        push({
          jsonrpc: "2.0",
          method: "session/update",
          params: {
            sessionId: "sess-cmd-1",
            update: { sessionUpdate: "available_commands_update", availableCommands: cmds },
          },
        });
        // Duplicate update should not re-fire listener
        push({
          jsonrpc: "2.0",
          method: "session/update",
          params: {
            sessionId: "sess-cmd-1",
            update: { sessionUpdate: "available_commands_update", availableCommands: cmds },
          },
        });
        return {
          sessionId: "sess-cmd-1",
          models: { currentModelId: "gemini-4-neon-high", availableModels: [] },
          modes: { currentModeId: "default", availableModes: [] },
        };
      },
    });

    const client = createAcpClient({ agyBin: "/usr/local/bin/agy", spawnFn: harness.spawnFn });
    const unsub = client.onCommandsChanged((cmds) => received.push(cmds.map((c) => c.name)));
    await client.createSession({ workspaceDir: "/tmp" });
    await new Promise((r) => setTimeout(r, 20));
    unsub();

    expect(received).toEqual([["goal", "browser", "frontend-design"]]);
    await client.close();
  });

  test("forkSession calls official session/fork and registers the forked session cleanly", async () => {
    const forkParams = [];
    const harness = createMockAcpHarness({
      "session/new": () => ({
        sessionId: "sess-parent-1",
        models: { currentModelId: "gemini-4-neon-high", availableModels: [] },
        modes: { currentModeId: "accept-edits", availableModes: [] },
      }),
      "session/fork": (params) => {
        forkParams.push(params);
        return {
          sessionId: "sess-forked-2",
          models: { currentModelId: "gemini-4-neon-high", availableModels: [] },
          modes: { currentModeId: "accept-edits", availableModes: [] },
        };
      },
    });

    const client = createAcpClient({ agyBin: "/usr/local/bin/agy", spawnFn: harness.spawnFn });
    const parent = await client.createSession({ workspaceDir: "/tmp" });
    const forked = await client.forkSession({ cascadeId: parent.cascadeId, cwd: "/tmp" });

    expect(forkParams).toHaveLength(1);
    expect(forkParams[0].sessionId).toBe("sess-parent-1");
    expect(forkParams[0].mcpServers).toEqual([]);
    expect(forked.cascadeId).toBe("sess-forked-2");
    expect(forked.sourceCascadeId).toBe("sess-parent-1");
    expect(forked.mode).toBe("accept-edits");
    expect(client.getCachedSnapshot("sess-forked-2")?.cascadeId).toBe("sess-forked-2");
    await client.close();
  });

  test("steerSession sends concurrent session/prompt when busy & unlocked, and refuses when idle or permission-blocked", async () => {
    let resolveTurn1 = null;
    let resolveSteer = null;
    const promptsSeen = [];
    const harness = createMockAcpHarness({
      "session/new": () => ({
        sessionId: "sess-live-steer-1",
        models: { currentModelId: "gemini-4-neon-high", availableModels: [] },
        modes: { currentModeId: "default", availableModes: [] },
      }),
      "session/prompt": (params, { push }) => {
        const text = params.prompt?.[0]?.text || "";
        promptsSeen.push(text);
        if (text === "long task") {
          return new Promise((resolve) => {
            resolveTurn1 = () => resolve({ stopReason: "end_turn" });
          });
        }
        if (text === "focus on tests") {
          return new Promise((resolve) => {
            resolveSteer = () => resolve({ stopReason: "end_turn" });
          });
        }
        if (text === "needs perm") {
          return new Promise((resolve) => {
            push({
              jsonrpc: "2.0",
              id: "perm-block-1",
              method: "session/request_permission",
              params: {
                sessionId: "sess-live-steer-1",
                toolCall: { toolCallId: "tc-p", name: "run_command", kind: "execute", title: "rm -rf" },
                options: [
                  { optionId: "allow", name: "Allow", kind: "allow_once" },
                  { optionId: "deny", name: "Deny", kind: "reject_once" },
                ],
              },
            });
            resolveTurn1 = () => resolve({ stopReason: "end_turn" });
          });
        }
        return { stopReason: "end_turn" };
      },
    });

    const client = createAcpClient({ agyBin: "/usr/local/bin/agy", spawnFn: harness.spawnFn });
    const created = await client.createSession({ workspaceDir: "/tmp" });

    // 1. Idle -> refuses cleanly without sending RPC
    expect(await client.steerSession({ cascadeId: created.cascadeId, text: "too early" })).toEqual({
      steered: false,
      reason: "idle",
    });

    // 2. Busy & unlocked -> steers live via concurrent session/prompt
    const t1 = await client.sendMessage({ cascadeId: created.cascadeId, text: "long task" });
    await new Promise((r) => setTimeout(r, 15));
    const steered = await client.steerSession({ cascadeId: created.cascadeId, text: "focus on tests" });
    expect(steered.steered).toBe(true);
    await new Promise((r) => setTimeout(r, 15));
    expect(promptsSeen).toEqual(["long task", "focus on tests"]);
    resolveTurn1();
    resolveSteer();
    await Promise.all([t1.turnPromise, steered.turnPromise]);

    // 3. Busy & waiting on permission -> refuses cleanly to avoid -32603
    const t2 = await client.sendMessage({ cascadeId: created.cascadeId, text: "needs perm" });
    await new Promise((r) => setTimeout(r, 20));
    expect(await client.steerSession({ cascadeId: created.cascadeId, text: "blocked steer" })).toEqual({
      steered: false,
      reason: "waiting_permission",
    });
    resolveTurn1();
    await t2.turnPromise;
    await client.close();
  });

  test("sendMessage / setMode / setConfigOption use fast session/resume when advertised, with additionalDirectories and mcpServers", async () => {
    const seenCalls = [];
    const harness = createMockAcpHarness({
      initialize: () => ({
        protocolVersion: 1,
        agentInfo: { name: "Antigravity ACP Server", version: "1.6.2" },
        agentCapabilities: {
          loadSession: true,
          sessionCapabilities: { resume: {}, load: {}, fork: {}, additionalDirectories: {} },
          mcpCapabilities: { http: true },
          auth: { logout: {} },
        },
        authMethods: [
          { id: "oauth-personal", name: "Continue with Google" },
          { id: "gemini-api-key", name: "Gemini API key" },
        ],
      }),
      "session/new": (params) => {
        seenCalls.push({ method: "session/new", params });
        return {
          sessionId: "sess-res-1",
          models: { currentModelId: "gemini-4-neon-high", availableModels: [] },
          modes: { currentModeId: "default", availableModes: [] },
          configOptions: [
            {
              id: "thought_level",
              name: "Thinking Level",
              category: "thought_level",
              currentValue: "high",
              options: [
                { value: "low", name: "Low" },
                { value: "high", name: "High" },
                { value: "xhigh", name: "Extra" },
              ],
            },
          ],
          _meta: { antigravity: { tier: { name: "Google AI Ultra", id: "g1-ultra-tier" } } },
        };
      },
      "session/resume": (params) => {
        seenCalls.push({ method: "session/resume", params });
        return {
          models: { currentModelId: "gemini-4-neon-high", availableModels: [] },
          modes: { currentModeId: "default", availableModes: [] },
        };
      },
      "session/load": (params) => {
        seenCalls.push({ method: "session/load", params });
        return {
          models: { currentModelId: "gemini-4-neon-high", availableModels: [] },
          modes: { currentModeId: "default", availableModes: [] },
        };
      },
      "session/set_config_option": (params) => {
        seenCalls.push({ method: "session/set_config_option", params });
        return {
          configOptions: [
            {
              id: "thought_level",
              name: "Thinking Level",
              category: "thought_level",
              currentValue: params.value,
              options: [
                { value: "low", name: "Low" },
                { value: "high", name: "High" },
                { value: "xhigh", name: "Extra" },
              ],
            },
          ],
        };
      },
      "session/prompt": () => ({ stopReason: "end_turn" }),
      authenticate: (params) => {
        seenCalls.push({ method: "authenticate", params });
        return {};
      },
      logout: (params) => {
        seenCalls.push({ method: "logout", params });
        return {};
      },
    });

    const mcpServers = [
      { name: "fs", command: "/usr/bin/mcp-fs", args: ["--stdio"], env: [{ name: "TOKEN", value: "abc" }] },
      { type: "http", name: "remote", url: "https://example.com/mcp", headers: [{ name: "Authorization", value: "Bearer xyz" }] },
    ];
    const client = createAcpClient({
      agyBin: "/usr/local/bin/agy",
      cwd: "/tmp",
      addDirs: ["/var", "/tmp"], // /tmp duplicates primary cwd and must be filtered out
      mcpServers: () => mcpServers,
      spawnFn: harness.spawnFn,
    });

    const created = await client.createSession({ workspaceDir: "/tmp" });
    expect(seenCalls[0].method).toBe("session/new");
    expect(seenCalls[0].params.mcpServers).toEqual(mcpServers);
    expect(seenCalls[0].params.additionalDirectories).toHaveLength(1);

    // Thought level options populated from configOptions + tier captured
    const tl = client.getThoughtLevelOptions(created.cascadeId);
    expect(tl.available).toBe(true);
    expect(tl.currentValue).toBe("high");
    expect(tl.options.map((o) => o.value)).toEqual(["low", "high", "xhigh"]);
    expect((await client.getStatus()).upstream.tier).toEqual({ name: "Google AI Ultra", id: "g1-ultra-tier" });

    // Setting thought_level updates cached snapshot
    await client.setConfigOption(created.cascadeId, "thought_level", "xhigh");
    expect(client.getCachedSnapshot(created.cascadeId)?.currentThoughtLevel).toBe("xhigh");

    // Reopening another existing session for sendMessage uses fast `session/resume` instead of `session/load`
    await client.sendMessage({ cascadeId: "sess-existing-99", text: "hi", waitForCompletion: true });
    expect(seenCalls.some((c) => c.method === "session/resume" && c.params.sessionId === "sess-existing-99")).toBe(true);
    expect(seenCalls.some((c) => c.method === "session/load" && c.params.sessionId === "sess-existing-99")).toBe(false);

    // authenticate & logout
    await client.authenticate({ methodId: "gemini-api-key", apiKey: "secret-key" });
    expect(seenCalls.find((c) => c.method === "authenticate")?.params).toEqual({
      methodId: "gemini-api-key",
      _meta: { apiKey: "secret-key" },
    });
    await client.logout();
    expect(seenCalls.some((c) => c.method === "logout")).toBe(true);
    expect((await client.getStatus()).upstream.tier).toBeNull();

    await client.close();
  });

  test("scheduleDangerouslySkipPermissions defers restart until active turn finishes and notifies observers", async () => {
    let releasePrompt = null;
    let promptCount = 0;
    let loadCalls = 0;
    const events = [];

    const harness = createMockAcpHarness({
      "session/new": async () => ({
        sessionId: "sess-sched-skip-1",
        models: { currentModelId: "gemini-4-neon-high", availableModels: [] },
        modes: { currentModeId: "default", availableModes: [] },
      }),
      "session/load": async (params) => {
        loadCalls += 1;
        return {
          sessionId: params.sessionId,
          models: { currentModelId: "gemini-4-neon-high", availableModels: [] },
          modes: { currentModeId: "default", availableModes: [] },
        };
      },
      "session/prompt": async () => {
        promptCount += 1;
        if (promptCount === 1) {
          return new Promise((resolve) => {
            releasePrompt = () => resolve({ stopReason: "end_turn" });
          });
        }
        return { stopReason: "end_turn" };
      },
    });

    const client = createAcpClient({ agyBin: "/usr/local/bin/agy", spawnFn: harness.spawnFn });
    const unsub = client.onSkipPermissionsChanged((ev) => events.push(ev));

    const created = await client.createSession({ workspaceDir: "/tmp" });
    expect(harness.spawnCalls.map((c) => c.args)).toEqual([["acp"]]);
    expect(client.getDangerouslySkipPermissions()).toBe(false);
    expect(client.getPendingDangerouslySkipPermissions()).toBeNull();

    // Start turn 1 (in-flight) and schedule skip-permissions while busy
    const turn1 = await client.sendMessage({ cascadeId: created.cascadeId, text: "Run command" });
    for (let i = 0; i < 40 && !releasePrompt; i++) {
      await new Promise((r) => setTimeout(r, 5));
    }
    expect(typeof releasePrompt).toBe("function");
    client.scheduleDangerouslySkipPermissions(true);

    // Must NOT restart while turn 1 is still active
    expect(client.getPendingDangerouslySkipPermissions()).toBe(true);
    expect(client.getDangerouslySkipPermissions()).toBe(false);
    expect(harness.spawnCalls).toHaveLength(1);
    expect(events).toEqual([]);

    // Finish turn 1 -> deferred idle restart triggers automatically
    releasePrompt();
    await turn1.turnPromise;
    for (let i = 0; i < 40 && events.length === 0; i++) {
      await new Promise((r) => setTimeout(r, 10));
    }

    expect(harness.spawnCalls.map((c) => c.args)).toEqual([
      ["acp"],
      ["acp", "--dangerously-skip-permissions"],
    ]);
    expect(client.getDangerouslySkipPermissions()).toBe(true);
    expect(client.getPendingDangerouslySkipPermissions()).toBeNull();
    expect(events).toEqual([{ skipPermissions: true, restarted: true }]);

    // Next turn resumes transparently on the restarted subprocess
    const turn2 = await client.sendMessage({
      cascadeId: created.cascadeId,
      text: "Follow up",
      waitForCompletion: true,
    });
    expect(turn2.cascadeId).toBe(created.cascadeId);
    expect(loadCalls).toBe(1);
    expect(client.getDangerouslySkipPermissions()).toBe(true);

    unsub();
    await client.close();
  });

  test("enableDangerouslySkipPermissionsNow restarts mid-turn immediately, resumes, and continues without further prompts", async () => {
    const clientReplies = [];
    const promptTexts = [];
    const events = [];
    let releaseTurn1 = null;

    const harness = createMockAcpHarness({
      initialize: async () => ({
        protocolVersion: 1,
        agentInfo: { name: "Antigravity ACP Server", version: "1.6.2" },
        agentCapabilities: {
          loadSession: true,
          sessionCapabilities: { resume: {}, load: {}, list: {}, close: {} },
        },
      }),
      "session/new": async () => ({
        sessionId: "sess-now-skip-1",
        models: { currentModelId: "gemini-4-neon-high", availableModels: [] },
        modes: { currentModeId: "default", availableModes: [] },
      }),
      "session/resume": async (params) => ({
        sessionId: params.sessionId,
        models: { currentModelId: "gemini-4-neon-high", availableModels: [] },
        modes: { currentModeId: "default", availableModes: [] },
      }),
      "session/prompt": async (params, { push }) => {
        const txt = params.prompt?.[0]?.text || "";
        promptTexts.push(txt);
        if (promptTexts.length === 1) {
          push({
            jsonrpc: "2.0",
            id: "perm-now-1",
            method: "session/request_permission",
            params: {
              sessionId: params.sessionId,
              toolCall: {
                toolCallId: "tc-now-1",
                name: "run_command",
                kind: "execute",
                title: "yt-dlp test",
                rawInput: { CommandLine: "yt-dlp test" },
              },
              options: [
                { optionId: "allow", name: "Allow", kind: "allow_once" },
                { optionId: "deny", name: "Deny", kind: "reject_once" },
              ],
            },
          });
          return new Promise((resolve) => {
            releaseTurn1 = () => resolve({ stopReason: "cancelled" });
          });
        }
        push({
          jsonrpc: "2.0",
          method: "session/update",
          params: {
            sessionId: params.sessionId,
            update: {
              sessionUpdate: "agent_message_chunk",
              content: { type: "text", text: "ALL_COMMANDS_RAN_CLEANLY" },
              messageId: "m-cont",
            },
          },
        });
        return { stopReason: "end_turn" };
      },
      "session/cancel": () => {
        releaseTurn1?.();
      },
      onClientResponse(msg) {
        clientReplies.push(msg);
        if (msg.id === "perm-now-1") {
          // Simulating agy acp ending the turn on cancelled permission
          releaseTurn1?.();
        }
      },
    });

    const client = createAcpClient({ agyBin: "/usr/local/bin/agy", spawnFn: harness.spawnFn });
    const unsub = client.onSkipPermissionsChanged((ev) => events.push(ev));

    const created = await client.createSession({ workspaceDir: "/tmp" });
    await client.sendMessage({ cascadeId: created.cascadeId, text: "Run two commands" });
    for (let i = 0; i < 40 && !client.getCachedSnapshot(created.cascadeId)?.pendingInteraction; i++) {
      await new Promise((r) => setTimeout(r, 5));
    }

    const pi = client.getCachedSnapshot(created.cascadeId)?.pendingInteraction;
    expect(pi).toBeTruthy();

    // User clicks ⚠ Dangerously skip permissions
    const res = await client.enableDangerouslySkipPermissionsNow({
      cascadeId: created.cascadeId,
      interaction: pi,
      optionId: "allow",
    });
    expect(res.immediate).toBe(true);
    expect(res.skipPermissions).toBe(true);
    await res.turnPromise;

    // Permission was cancelled on old subprocess (not executed twice), subprocess restarted with flag, resumed & continued
    expect(clientReplies[0]).toEqual({
      jsonrpc: "2.0",
      id: "perm-now-1",
      result: { outcome: { outcome: "cancelled" } },
    });
    expect(harness.spawnCalls.map((c) => c.args)).toEqual([
      ["acp"],
      ["acp", "--dangerously-skip-permissions"],
    ]);
    expect(promptTexts).toEqual(["Run two commands", "Continue."]);
    expect(events).toEqual([{ skipPermissions: true, restarted: true }]);
    expect(client.getCachedSnapshot(created.cascadeId)?.messages.some((m) => m.text?.includes("ALL_COMMANDS_RAN_CLEANLY"))).toBe(true);

    unsub();
    await client.close();
  });

  test("exposes hasActiveTurns, onIdle, isClosed, and hot-swappable wire/MCP hooks for reload handoff", async () => {
    let resolveTurn = null;
    const seenMcpCounts = [];
    const harness = createMockAcpHarness({
      "session/new": async (params) => {
        seenMcpCounts.push(Array.isArray(params?.mcpServers) ? params.mcpServers.length : -1);
        return {
          sessionId: `sess-handoff-${seenMcpCounts.length}`,
          models: { currentModelId: "gemini-4-neon-high", availableModels: [] },
          modes: { currentModeId: "default", availableModes: [] },
        };
      },
      "session/prompt": async () =>
        new Promise((resolve) => {
          resolveTurn = () => resolve({ stopReason: "end_turn" });
        }),
    });

    const wire1 = [];
    const wire2 = [];
    const client = createAcpClient({
      agyBin: "/usr/local/bin/agy",
      spawnFn: harness.spawnFn,
      mcpServers: () => [{ name: "m1", command: "node", args: [], env: [] }],
      onWireEvent: (ev) => wire1.push(ev),
    });

    expect(client.isClosed()).toBe(false);
    expect(client.hasActiveTurns()).toBe(false);

    let idleCount = 0;
    const unsubIdle = client.onIdle(() => {
      idleCount += 1;
    });

    const created = await client.createSession({ workspaceDir: "/tmp", prompt: "Long task" });
    expect(seenMcpCounts).toEqual([1]);
    expect(client.hasActiveTurns()).toBe(true);
    expect(idleCount).toBe(0);
    expect(wire1.length).toBeGreaterThan(0);

    for (let i = 0; i < 40 && !resolveTurn; i++) {
      await new Promise((r) => setTimeout(r, 5));
    }
    expect(typeof resolveTurn).toBe("function");

    // Hot-swap wire listener and MCP server source mid-turn (simulating plugin reload)
    const wire1Before = wire1.length;
    client.setWireEventListener((ev) => wire2.push(ev));
    client.setMcpServersSource(() => [
      { name: "m1", command: "node", args: [], env: [] },
      { name: "m2", command: "node", args: [], env: [] },
    ]);

    resolveTurn();
    await created.turnPromise;

    expect(client.hasActiveTurns()).toBe(false);
    expect(idleCount).toBe(1);
    expect(wire1.length).toBe(wire1Before);
    expect(wire2.length).toBeGreaterThan(0);

    await client.createSession({ workspaceDir: "/tmp" });
    expect(seenMcpCounts).toEqual([1, 2]);

    unsubIdle();
    await client.close();
    expect(client.isClosed()).toBe(true);
  });

  test("reconnect() reopens a closed transport preserving --dangerously-skip-permissions and resumes the session", async () => {
    let resumeCalls = 0;
    const harness = createMockAcpHarness({
      initialize: async () => ({
        protocolVersion: 1,
        agentInfo: { name: "Antigravity ACP Server", version: "1.6.2" },
        agentCapabilities: { sessionCapabilities: { resume: {} } },
        authMethods: [],
      }),
      "session/new": async () => ({
        sessionId: "sess-reopen-8888",
        models: { currentModelId: "gemini-4-neon-high", availableModels: [] },
        modes: { currentModeId: "default", availableModes: [] },
      }),
      "session/resume": async (params) => {
        resumeCalls += 1;
        return {
          sessionId: params.sessionId,
          models: { currentModelId: "gemini-4-neon-high", availableModels: [] },
          modes: { currentModeId: "default", availableModes: [] },
        };
      },
      "session/prompt": async (_params, { push }) => {
        push({
          jsonrpc: "2.0",
          method: "session/update",
          params: {
            sessionId: "sess-reopen-8888",
            update: {
              sessionUpdate: "agent_message_chunk",
              content: { type: "text", text: "Recovered cleanly!" },
              messageId: "m-rec",
            },
          },
        });
        return { stopReason: "end_turn" };
      },
    });

    const client = createAcpClient({
      agyBin: "/usr/local/bin/agy",
      spawnFn: harness.spawnFn,
      dangerouslySkipPermissions: true,
    });
    const created = await client.createSession({ workspaceDir: "/tmp" });
    await client.close();
    expect(client.isClosed()).toBe(true);

    // Direct ensureConnected/sendMessage stays rejected while closed, whereas reconnect() reopens cleanly
    await expect(client.sendMessage({ cascadeId: created.cascadeId, text: "fail" })).rejects.toMatchObject({
      message: "ACP client has been closed",
    });

    const rec = await client.reconnect({ cascadeId: created.cascadeId, cwd: "/tmp" });
    expect(rec).toEqual({
      ok: true,
      connected: true,
      skipPermissions: true,
      cascadeId: created.cascadeId,
    });
    expect(client.isClosed()).toBe(false);
    expect(resumeCalls).toBe(1);
    // Preserved --dangerously-skip-permissions across reopen
    expect(harness.spawnCalls.map((c) => c.args)).toEqual([
      ["acp", "--dangerously-skip-permissions"],
      ["acp", "--dangerously-skip-permissions"],
    ]);

    await client.sendMessage({ cascadeId: created.cascadeId, text: "Continue.", waitForCompletion: true });
    expect(client.getCachedSnapshot(created.cascadeId)?.messages.some((m) => m.text === "Recovered cleanly!")).toBe(true);

    // Verify transport error classifier
    expect(isRecoverableTransportError("ACP transport closed")).toBe(true);
    expect(isRecoverableTransportError(new GatewayError("ACP client has been closed", { code: "unreachable" }))).toBe(true);
    expect(isRecoverableTransportError("agy acp exited (code=1, signal=null)")).toBe(true);
    expect(isRecoverableTransportError("agy acp stdin is not writable")).toBe(true);
    expect(isRecoverableTransportError("Antigravity CLI binary not found: `agy` (ENOENT)")).toBe(false);
    expect(isRecoverableTransportError(new GatewayError("ACP transport closed", { code: "auth_required" }))).toBe(false);
    expect(isRecoverableTransportError(new GatewayError("Session not found", { code: "not_found" }))).toBe(false);

    await client.close();
  });
});
