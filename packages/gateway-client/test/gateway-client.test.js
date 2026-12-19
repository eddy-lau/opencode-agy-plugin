import { describe, expect, test } from "bun:test";
import { EventEmitter } from "node:events";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import {
  INTERACTION_TYPES,
  buildSendItems,
  createCascadeWatcher,
  createGatewayClient,
  cwdMatchRank,
  cwdMatches,
  encodeWsFrame,
  interactionDedupKey,
  mergeIncrementalMessages,
  normalizeMessagesPayload,
  normalizeModelsPayload,
  openGatewayWebSocket,
  parseWsFrames,
  redactText,
  redactUrl,
  resolveCanonicalModel,
  resolveGatewayUrl,
  resolveWsConnectOptions,
  summariesToSessions,
  toWorkspaceUri,
} from "../src/index.js";

describe("url & workspace helpers", () => {
  test("resolveGatewayUrl priority and trailing slash trimming", () => {
    expect(resolveGatewayUrl("http://10.0.0.5:58900///", { MGY_URL: "http://ignored" })).toBe(
      "http://10.0.0.5:58900"
    );
    expect(resolveGatewayUrl(undefined, { MGY_URL: "http://127.0.0.1:59999/", MULTIGRAVITY_URL: "http://other" })).toBe(
      "http://127.0.0.1:59999"
    );
    expect(resolveGatewayUrl(undefined, { MULTIGRAVITY_URL: "https://gw.example.com/" })).toBe(
      "https://gw.example.com"
    );
    expect(resolveGatewayUrl(undefined, {})).toBe("http://127.0.0.1:58900");
  });

  test("redactUrl and redactText strip ws tickets and tokens", () => {
    const raw = "wss://gw.example.com/gateway/cascade/stream?cascadeId=abc&ticket=secret-123&progress=1";
    expect(redactUrl(raw)).toContain("ticket=REDACTED");
    expect(redactUrl(raw)).not.toContain("secret-123");
    expect(redactText("WS failed: ws://127.0.0.1:58900/stream?ticket=topsecret&retry=1")).not.toContain("topsecret");
  });

  test("bidirectional cwdMatches with realpath canonicalization", () => {
    const base = fs.mkdtempSync(path.join(os.tmpdir(), "mgy-cwd-test-"));
    const child = path.join(base, "packages", "sub");
    const link = path.join(base, "symlink-sub");
    fs.mkdirSync(child, { recursive: true });
    fs.symlinkSync(child, link);
    try {
      const realBase = fs.realpathSync(base);
      const realChild = fs.realpathSync(child);
      expect(toWorkspaceUri(link)).toBe(`file://${encodeURI(realChild)}`);
      expect(toWorkspaceUri(link).endsWith("/")).toBe(false);

      // exact > child > ancestor > none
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

describe("session & message normalization", () => {
  test("filters subagents (parentConversationId, nestingDepth, rootConversationId) and preserves ACTION/ERROR/cascadeId!=trajectoryId", () => {
    const data = {
      trajectorySummaries: {
        "cid-action": {
          trajectoryId: "tid-action",
          summary: "Plan ready",
          status: "CASCADE_RUN_STATUS_IDLE",
          resolvedStatus: "ACTION",
          needsInput: true,
          actionKind: "proceed",
          isUnread: true,
          triageBucket: "pending",
          workspaceName: "Proj",
          repoName: "cdb",
          currentBranch: "main",
          environmentKind: "local",
          stepCount: 12,
          lastModifiedTime: "2026-12-19T09:00:00Z",
          workspaces: [
            {
              workspaceFolderAbsoluteUri: "file:///tmp/repo-a",
              gitRootAbsoluteUri: "file:///tmp/repo-a",
              branchName: "main",
            },
            {
              workspaceFolderAbsoluteUri: "file:///tmp/repo-b",
              gitRootAbsoluteUri: "file:///tmp/repo-b",
              branchName: "dev",
            },
          ],
          trajectoryMetadata: {
            rootConversationId: "cid-action",
          },
        },
        "cid-error": {
          trajectoryId: "tid-error",
          summary: "Failed turn",
          status: "CASCADE_RUN_STATUS_ERROR",
          resolvedStatus: "ERROR",
          hasError: true,
          errorMessage: "HTTP 400",
          lastModifiedTime: "2026-12-19T10:00:00Z",
          trajectoryMetadata: {
            workspaceUris: ["file:///tmp/repo-c"],
          },
        },
        "cid-sub-root": {
          trajectoryId: "tid-sub-root",
          summary: "Subagent via rootConversationId",
          lastModifiedTime: "2026-12-19T11:00:00Z",
          trajectoryMetadata: {
            rootConversationId: "cid-action",
          },
        },
        "cid-sub-parent": {
          trajectoryId: "tid-sub-parent",
          parentConversationId: "cid-action",
          lastModifiedTime: "2026-12-19T11:00:00Z",
        },
        "cid-sub-depth": {
          trajectoryId: "tid-sub-depth",
          lastModifiedTime: "2026-12-19T11:00:00Z",
          trajectoryMetadata: { nestingDepth: 1 },
        },
      },
    };

    const sessions = summariesToSessions(data);
    expect(sessions.map((s) => s.cascadeId)).toEqual(["cid-error", "cid-action"]);
    const errSession = sessions[0];
    expect(errSession.resolvedStatus).toBe("ERROR");
    expect(errSession.hasError).toBe(true);
    expect(errSession.errorMessage).toBe("HTTP 400");
    expect(errSession.cascadeId).not.toBe(errSession.trajectoryId);

    const actionSession = sessions[1];
    expect(actionSession.resolvedStatus).toBe("ACTION");
    expect(actionSession.needsInput).toBe(true);
    expect(actionSession.actionKind).toBe("proceed");
    expect(actionSession.isUnread).toBe(true);
    expect(actionSession.repoName).toBe("cdb");
    expect(actionSession.currentBranch).toBe("main");
    expect(actionSession.paths).toEqual(["/tmp/repo-a", "/tmp/repo-b"]);
  });

  test("normalizeMessagesPayload strips cascadeConfig/cascadeConfigRaw, preserves raw markdown, handles optionless interactions & canProceed", () => {
    const raw = {
      cascadeId: "cid-1",
      title: "Demo",
      status: "CASCADE_RUN_STATUS_IDLE",
      historyEpoch: "e0-abc",
      totalMessages: 2,
      totalSteps: 10,
      canProceed: true,
      proceedArtifactUri: "file:///tmp/plan.md",
      cascadeConfig: { giant: true },
      cascadeConfigRaw: "very large base64",
      messages: [
        {
          id: "m1",
          type: "user",
          text: "Check [foo](file:///tmp/foo.ts)",
          imageUrls: ["file:///tmp/img.png"],
          slashCommands: [{ name: "plan" }],
        },
        {
          id: "m2",
          type: "agent",
          text: "See [bar](https://example.com/bar) and `code`",
        },
      ],
      pendingInteraction: {
        type: "run_command",
        stepIndex: 9,
        substepIndex: 2,
        title: "Run tests",
        options: [],
      },
    };

    const norm = normalizeMessagesPayload(raw, { fallbackTrajectoryId: "tid-fallback" });
    expect("cascadeConfig" in norm).toBe(false);
    expect("cascadeConfigRaw" in norm).toBe(false);
    expect(norm.resolvedStatus).toBe("ACTION");
    expect(norm.canProceed).toBe(true);
    expect(norm.proceedArtifactUri).toBe("file:///tmp/plan.md");
    // Raw markdown preserved in gateway-client
    expect(norm.messages[0].text).toBe("Check [foo](file:///tmp/foo.ts)");
    expect(norm.messages[0].imageUrls).toEqual(["file:///tmp/img.png"]);
    expect(norm.messages[1].text).toBe("See [bar](https://example.com/bar) and `code`");
    // Optionless card preserved + trajectoryId fallback + substepIndex in dedup key
    expect(norm.pendingInteraction).not.toBeNull();
    expect(norm.pendingInteraction.trajectoryId).toBe("tid-fallback");
    expect(norm.pendingInteraction.substepIndex).toBe(2);
    expect(norm.pendingInteraction.key).toBe("run_command:9:2:tid-fallback");
    expect(
      interactionDedupKey({ type: "run_command", stepIndex: 9, substepIndex: 3, trajectoryId: "tid-fallback" })
    ).not.toBe(norm.pendingInteraction.key);
  });

  test("mergeIncrementalMessages updates streaming tail in-place and appends new messages", () => {
    const existing = [
      { id: "m1", type: "user", role: "user", text: "Hi", content: "Hi" },
      { id: "m2", type: "agent", role: "assistant", text: "Hel", content: "Hel" },
    ];
    const merged = mergeIncrementalMessages(existing, [
      { id: "m2", type: "agent", text: "Hello world" },
      { id: "m3", type: "tools", text: "ran 1 tool" },
    ]);
    expect(merged.map((m) => m.id)).toEqual(["m1", "m2", "m3"]);
    expect(merged[1].text).toBe("Hello world");
  });
});

describe("models & slash commands", () => {
  test("strips accountEmail and resolves canonical id while rejecting placeholders", () => {
    const payload = normalizeModelsPayload({
      accountEmail: "secret@example.com",
      desktopActiveModel: "gemini-4-neon-high",
      models: [
        { id: "gemini-4-neon-high", name: "Gemini Neon (High)", enum: "MODEL_PLACEHOLDER_M532" },
        { id: "claude-opus-5-5-high", name: "Claude Opus (High)", enum: "MODEL_PLACEHOLDER_M600" },
      ],
    });
    expect("accountEmail" in payload).toBe(false);
    expect(resolveCanonicalModel("Gemini Neon (High)", payload.models).id).toBe("gemini-4-neon-high");
    expect(resolveCanonicalModel("opus", payload.models).id).toBe("claude-opus-5-5-high");
    expect(() => resolveCanonicalModel("MODEL_PLACEHOLDER_M532", payload.models)).toThrow(/canonical model slug/i);
  });

  test("buildSendItems preserves canonical mixed-case slash command name", () => {
    const map = new Map([
      ["mycustomcmd", { name: "MyCustomCmd", kind: "skill" }],
      ["plan", { name: "plan", kind: "system" }],
    ]);
    const built = buildSendItems("/mycustomcmd build thing", map);
    expect(built.isSlash).toBe(true);
    expect(built.items).toEqual([
      { item: { slashCommand: { info: { name: "MyCustomCmd" } } } },
      { text: " build thing" },
    ]);
    expect(built.display).toBe("/MyCustomCmd build thing");
  });
});

describe("client operations, slash /new distinct IDs, interactions, model non-leak, errors", () => {
  function mockFetch(routes) {
    const calls = [];
    const fetchImpl = async (url, init = {}) => {
      const u = new URL(url);
      const body = init.body ? JSON.parse(init.body) : undefined;
      calls.push({ url, pathname: u.pathname, search: u.search, method: init.method || "GET", headers: init.headers || {}, body });
      const handler = routes(u, init, body, calls);
      const status = handler.status ?? 200;
      const json = handler.json ?? {};
      return new Response(JSON.stringify(json), { status, headers: { "Content-Type": "application/json" } });
    };
    return { fetchImpl, calls };
  }

  test("slash /new uses distinct X-Client-Message-Id and retains cascadeId on follow-up failure", async () => {
    let failFollowUp = false;
    const { fetchImpl, calls } = mockFetch((u) => {
      if (u.pathname === "/gateway/slash-commands") {
        return { json: { commands: [{ name: "PlanMode", kind: "system" }] } };
      }
      if (u.pathname === "/gateway/cascade/new") {
        return { json: { cascadeId: "cid-new-1" } };
      }
      if (u.pathname.endsWith("/SendUserCascadeMessage")) {
        if (failFollowUp) return { status: 500, json: { error: "upstream hiccup" } };
        return { json: { ok: true } };
      }
      return { status: 404, json: { error: "not found" } };
    });

    const client = createGatewayClient({ gatewayUrl: "http://127.0.0.1:58900", fetchImpl });
    const created = await client.createSession({ workspaceDir: os.tmpdir(), prompt: "/planmode make a plan" });
    expect(created.cascadeId).toBe("cid-new-1");

    const newCall = calls.find((c) => c.pathname === "/gateway/cascade/new");
    const sendCall = calls.find((c) => c.pathname.endsWith("/SendUserCascadeMessage"));
    expect(newCall.body.prompt).toBe("");
    expect(newCall.headers["X-Client-Message-Id"]).toBeTruthy();
    expect(sendCall.headers["X-Client-Message-Id"]).toBeTruthy();
    expect(sendCall.headers["X-Client-Message-Id"]).not.toBe(newCall.headers["X-Client-Message-Id"]);
    expect(sendCall.body.items[0].item.slashCommand.info.name).toBe("PlanMode");

    failFollowUp = true;
    let caught = null;
    try {
      await client.createSession({ workspaceDir: os.tmpdir(), prompt: "/planmode retry" });
    } catch (e) {
      caught = e;
    }
    expect(caught).not.toBeNull();
    expect(caught.cascadeId).toBe("cid-new-1");
  });

  test("sendMessage omits model when not explicitly passed and sets deliveryStrategy=2 when busy", async () => {
    const { fetchImpl, calls } = mockFetch((u) => {
      if (u.pathname === "/gateway/slash-commands") return { json: { commands: [] } };
      if (u.pathname === "/gateway/cascade/messages") {
        return { json: { cascadeId: "cid-1", status: "CASCADE_RUN_STATUS_RUNNING", messages: [] } };
      }
      if (u.pathname.endsWith("/SendUserCascadeMessage")) return { json: { ok: true } };
      return { json: {} };
    });

    const client = createGatewayClient({ gatewayUrl: "http://127.0.0.1:58900", fetchImpl });
    const res = await client.sendMessage({ cascadeId: "cid-1", text: "follow up" });
    expect(res.queued).toBe(true);
    const sendCall = calls.find((c) => c.pathname.endsWith("/SendUserCascadeMessage"));
    expect("model" in sendCall.body).toBe(false);
    expect(sendCall.body.deliveryStrategy).toBe(2);
  });

  test("submitInteraction supports all 8 interaction types + source header + trajectoryId fallback", async () => {
    const { fetchImpl, calls } = mockFetch((u) => {
      if (u.pathname === "/gateway/cascade/interaction") return { json: { status: "ok" } };
      return { json: {} };
    });
    const client = createGatewayClient({
      gatewayUrl: "http://127.0.0.1:58900",
      interactionSource: "opencode-mgy-tui",
      fetchImpl,
    });

    for (const type of INTERACTION_TYPES) {
      await client.submitInteraction({
        cascadeId: "cid-1",
        trajectoryId: "tid-1",
        stepIndex: 5,
        substepIndex: 1,
        type,
        optionId: "1",
        allow: true,
        scope: 1,
      });
    }
    expect(calls.length).toBe(8);
    expect(calls[0].headers["X-Mgy-Interaction-Source"]).toBe("opencode-mgy-tui");
    expect(calls[0].body.trajectoryId).toBe("tid-1");
    expect(calls[0].body.substepIndex).toBe(1);
  });

  test("proceedPlan sends SendUserCascadeMessage artifactComments without hijacking model", async () => {
    const { fetchImpl, calls } = mockFetch((u) => {
      if (u.pathname.endsWith("/SendUserCascadeMessage")) return { json: { ok: true } };
      return { json: {} };
    });
    const client = createGatewayClient({ gatewayUrl: "http://127.0.0.1:58900", fetchImpl });
    await client.proceedPlan({ cascadeId: "cid-plan", proceedArtifactUri: "file:///tmp/plan.md" });
    const sendCall = calls[0];
    expect("model" in sendCall.body).toBe(false);
    expect(sendCall.body.items).toEqual([]);
    expect(sendCall.body.artifactComments).toEqual([
      {
        artifactUri: "file:///tmp/plan.md",
        scope: { case: "fullFile", value: {} },
        approvalStatus: 1,
        comment: "",
      },
    ]);
  });

  test("surfaces typed auth_required for non-loopback 401 and workspace_not_allowed for root errors", async () => {
    const { fetchImpl } = mockFetch((u) => {
      if (u.pathname === "/gateway/status") return { status: 401, json: { error: "unauthorized" } };
      if (u.pathname === "/gateway/cascade/new") {
        return { status: 403, json: { error: "workspace outside MULTIGRAVITY_ALLOWED_WORKSPACE_ROOTS" } };
      }
      return { status: 404, json: { error: "not found" } };
    });
    const client = createGatewayClient({ gatewayUrl: "https://remote.example.com", fetchImpl });

    await expect(client.getStatus()).rejects.toMatchObject({ code: "auth_required", status: 401 });
    await expect(client.createSession({ workspaceDir: os.tmpdir(), prompt: "" })).rejects.toMatchObject({
      code: "workspace_not_allowed",
    });
  });
});

describe("RFC 6455 WebSocket unmasking, wss://, redaction", () => {
  test("parseWsFrames unmasks small and >125-byte masked frames accurately", () => {
    const msg1 = "hello world";
    const msg2 = "x".repeat(300);
    const frame1 = encodeWsFrame(0x1, Buffer.from(msg1));
    const frame2 = encodeWsFrame(0x1, Buffer.from(msg2));
    const combined = Buffer.concat([frame1, frame2]);

    const { frames, rest } = parseWsFrames(combined);
    expect(rest.length).toBe(0);
    expect(frames.length).toBe(2);
    expect(frames[0].payload.toString("utf8")).toBe(msg1);
    expect(frames[1].payload.toString("utf8")).toBe(msg2);
  });

  test("resolveWsConnectOptions handles wss:// default port 443 and redacts ticket", () => {
    const opts = resolveWsConnectOptions("wss://gw.example.com/gateway/cascade/stream?cascadeId=1&ticket=secret999");
    expect(opts.isSecure).toBe(true);
    expect(opts.port).toBe(443);
    expect(opts.servername).toBe("gw.example.com");
    expect(opts.defaultOrigin).toBe("https://gw.example.com");
    expect(opts.redactedUrl).toContain("ticket=REDACTED");
    expect(opts.redactedUrl).not.toContain("secret999");
  });

  test("openGatewayWebSocket redacts ticket in handshake error and delivers masked server frames", () => {
    const fakeSock = new EventEmitter();
    fakeSock.written = [];
    fakeSock.write = (d) => fakeSock.written.push(d);
    fakeSock.destroy = () => {};

    const received = [];
    const errors = [];
    openGatewayWebSocket("wss://gw.example.com/gateway/cascade/stream?ticket=verysecret", {
      connectFn: () => fakeSock,
      onMessage: (m) => received.push(m),
      onError: (e) => errors.push(e),
    });

    fakeSock.emit("connect");
    expect(fakeSock.written[0]).toContain("Origin: https://gw.example.com");
    const maskedPayload = encodeWsFrame(0x1, Buffer.from('{"ok":true}'));
    fakeSock.emit("data", Buffer.concat([Buffer.from("HTTP/1.1 101 Switching Protocols\r\n\r\n"), maskedPayload]));
    expect(received).toEqual(['{"ok":true}']);

    fakeSock.emit("error", new Error("failed on wss://gw.example.com?ticket=verysecret"));
    expect(errors[0].message).not.toContain("verysecret");
    expect(errors[0].message).toContain("ticket=REDACTED");
  });
});

describe("watcher historyEpoch reset and 404 stop-on-delete", () => {
  test("uses afterOffset (without limit), resets full window on historyEpoch change, and stops cleanly on 404", async () => {
    let step = 0;
    const queries = [];
    const fetchImpl = async (url) => {
      const u = new URL(url);
      queries.push(Object.fromEntries(u.searchParams.entries()));
      step += 1;
      if (step === 1) {
        return new Response(
          JSON.stringify({
            cascadeId: "cid-w",
            status: "CASCADE_RUN_STATUS_RUNNING",
            historyEpoch: "e1",
            totalMessages: 2,
            messages: [
              { id: "m1", type: "user", text: "hi" },
              { id: "m2", type: "agent", text: "part1" },
            ],
          }),
          { status: 200 }
        );
      }
      if (step === 2) {
        return new Response(
          JSON.stringify({
            cascadeId: "cid-w",
            status: "CASCADE_RUN_STATUS_RUNNING",
            historyEpoch: "e1",
            incremental: true,
            totalMessages: 2,
            messages: [{ id: "m2", type: "agent", text: "part1+part2" }],
          }),
          { status: 200 }
        );
      }
      if (step === 3) {
        // Epoch rotated!
        return new Response(
          JSON.stringify({
            cascadeId: "cid-w",
            status: "CASCADE_RUN_STATUS_IDLE",
            historyEpoch: "e2",
            totalMessages: 1,
            messages: [{ id: "m-new", type: "agent", text: "compacted" }],
          }),
          { status: 200 }
        );
      }
      if (step === 4) {
        // Full reset fetch for e2
        return new Response(
          JSON.stringify({
            cascadeId: "cid-w",
            status: "CASCADE_RUN_STATUS_IDLE",
            historyEpoch: "e2",
            totalMessages: 1,
            messages: [{ id: "m-new", type: "agent", text: "compacted full" }],
          }),
          { status: 200 }
        );
      }
      return new Response(JSON.stringify({ error: "cascade not found" }), { status: 404 });
    };

    const client = createGatewayClient({ gatewayUrl: "http://127.0.0.1:58900", fetchImpl });
    const updates = [];
    const deleted = [];
    const watcher = createCascadeWatcher(client, "cid-w", {
      limit: 20,
      preferWs: false,
      activePollMs: 60_000,
      idlePollMs: 60_000,
      onUpdate: (snap) => updates.push(snap),
      onDeleted: (info) => deleted.push(info),
    });

    await watcher.refresh({ forceFull: true });
    expect(queries[0]).toEqual({ cascadeId: "cid-w", limit: "20" });
    expect(updates[0].messages.map((m) => m.text)).toEqual(["hi", "part1"]);

    await watcher.refresh();
    expect(queries[1]).toEqual({ cascadeId: "cid-w", afterOffset: "1" });
    expect("limit" in queries[1]).toBe(false);
    expect(updates[1].messages.map((m) => m.text)).toEqual(["hi", "part1+part2"]);

    await watcher.refresh();
    // Step 3 detected epoch change e1 -> e2 and immediately fetched full window (step 4)
    expect(queries[2]).toEqual({ cascadeId: "cid-w", afterOffset: "1" });
    expect(queries[3]).toEqual({ cascadeId: "cid-w", limit: "20" });
    expect(updates[2].historyEpoch).toBe("e2");
    expect(updates[2].messages.map((m) => m.text)).toEqual(["compacted full"]);

    await watcher.refresh();
    expect(deleted.length).toBe(1);
    expect(deleted[0].cascadeId).toBe("cid-w");
    expect(watcher.isStopped()).toBe(true);
  });
});
