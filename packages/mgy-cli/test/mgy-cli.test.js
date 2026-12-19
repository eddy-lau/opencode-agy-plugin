import { describe, expect, test } from "bun:test";
import { EventEmitter } from "node:events";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { parseArgs } from "../src/args.js";
import { cleanCliText, createStyler, formatSessionRow } from "../src/format.js";
import { buildResumeArgv, createHerdrReporter } from "../src/herdr.js";

describe("mgy-cli args & formatting", () => {
  test("parseArgs tracks explicit --gateway and --dir", () => {
    const a = parseArgs(["--attach", "abc", "--gateway", "http://10.0.0.2:58900", "--dir", "/tmp/work"], {
      env: {},
      cwd: "/tmp",
    });
    expect(a.attach).toBe("abc");
    expect(a.gatewayExplicit).toBe(true);
    expect(a.dirExplicit).toBe(true);
    expect(a.gateway).toBe("http://10.0.0.2:58900");
    expect(a.dir).toBe("/tmp/work");

    const b = parseArgs(["--list"], { env: {}, cwd: "/tmp" });
    expect(b.list).toBe(true);
    expect(b.gatewayExplicit).toBe(false);
    expect(b.dirExplicit).toBe(false);
  });

  test("cleanCliText strips markdown links (CLI-only) and formatSessionRow displays ACTION/ERROR", () => {
    expect(cleanCliText("Open [file](file:///tmp/a.ts) now")).toBe("Open file now");
    const styler = createStyler(false);
    const actionRow = formatSessionRow(
      {
        id: "12345678-aaaa",
        title: "Plan review",
        resolvedStatus: "ACTION",
        actionKind: "proceed",
        stepCount: 5,
        isUnread: true,
        repoName: "mgy-toolkit",
        currentBranch: "main",
        paths: [],
        lastModifiedTime: new Date().toISOString(),
      },
      0,
      styler
    );
    expect(actionRow).toContain("ACTION");
    expect(actionRow).toContain("(proceed)");
    expect(actionRow).toContain("[mgy-toolkit:main]");

    const errRow = formatSessionRow(
      {
        id: "87654321-bbbb",
        title: "Broken run",
        resolvedStatus: "ERROR",
        errorMessage: "INVALID_ARGUMENT 400",
        stepCount: 2,
        paths: [],
        lastModifiedTime: new Date().toISOString(),
      },
      1,
      styler
    );
    expect(errRow).toContain("ERROR");
    expect(errRow).toContain("INVALID_ARGUMENT 400");
  });
});

describe("mgy-cli Herdr reporter", () => {
  test("buildResumeArgv includes --gateway and --dir when non-default/explicit", () => {
    expect(buildResumeArgv("cid-1", { gatewayUrl: "http://127.0.0.1:58900" })).toEqual([
      "mgy-cli",
      "--attach",
      "cid-1",
    ]);
    expect(
      buildResumeArgv("cid-1", {
        gatewayUrl: "http://10.0.0.9:58900/",
        gatewayExplicit: true,
        workspaceDir: "/tmp/proj",
        dirExplicit: true,
      })
    ).toEqual(["mgy-cli", "--attach", "cid-1", "--gateway", "http://10.0.0.9:58900", "--dir", "/tmp/proj"]);
  });

  test("lazy atomic herdr-seq init, serialized seq writes, mgy-cli request prefix, and awaited release", async () => {
    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "mgy-herdr-test-"));
    const seqFile = path.join(tmpDir, "herdr-seq");
    const sent = [];

    const createConnection = (_endpoint, onConnect) => {
      const sock = new EventEmitter();
      sock.write = (chunk) => {
        sent.push(JSON.parse(chunk.trim()));
        // Simulate async ack with slight delay to verify serialization order
        setTimeout(() => sock.emit("data", Buffer.from('{"ok":true}\n')), 5);
      };
      sock.destroy = () => {};
      setTimeout(() => onConnect(), 2);
      return sock;
    };

    try {
      const reporter = createHerdrReporter({
        env: {
          HERDR_ENV: "1",
          HERDR_SOCKET_PATH: "/tmp/fake.sock",
          HERDR_PANE_ID: "pane-42",
        },
        seqFile,
        createConnection,
        gatewayUrl: "http://127.0.0.1:59001",
        gatewayExplicit: true,
        workspaceDir: "/tmp/repo-a",
        dirExplicit: true,
        nowFn: () => 1_700_000_000_000,
      });

      // Lazy init: seq file must NOT exist before any report is sent
      expect(fs.existsSync(seqFile)).toBe(false);

      // Fire reports concurrently without awaiting between them
      const p1 = reporter.reportState("working", { cascadeId: "cid-123" });
      const p2 = reporter.reportSession("cid-123", "new");
      const p3 = reporter.reportState("blocked", { cascadeId: "cid-123" });
      const p4 = reporter.release();

      await Promise.all([p1, p2, p3, p4]);

      expect(sent.length).toBe(4);
      expect(sent.map((r) => r.method)).toEqual([
        "pane.report_agent",
        "pane.report_agent_session",
        "pane.report_agent",
        "pane.release_agent",
      ]);

      // Request ID prefix aligned to mgy-cli
      for (const req of sent) {
        expect(req.id.startsWith("mgy-cli:")).toBe(true);
        expect(req.params.source).toBe("mgy-cli");
        expect(req.params.agent).toBe("mgy-cli");
        expect(req.params.pane_id).toBe("pane-42");
      }

      // Strictly monotonic seq across serialized writes
      const seqs = sent.map((r) => r.params.seq);
      expect(seqs[1]).toBe(seqs[0] + 1);
      expect(seqs[2]).toBe(seqs[1] + 1);
      expect(seqs[3]).toBe(seqs[2] + 1);

      // Resume argv includes explicit --gateway and --dir
      expect(sent[1].params.resume_argv).toEqual([
        "mgy-cli",
        "--attach",
        "cid-123",
        "--gateway",
        "http://127.0.0.1:59001",
        "--dir",
        "/tmp/repo-a",
      ]);

      // Persisted atomically to seqFile and matches final seq
      expect(fs.existsSync(seqFile)).toBe(true);
      expect(parseInt(fs.readFileSync(seqFile, "utf8").trim(), 10)).toBe(seqs[3]);
      // No leftover .tmp files
      expect(fs.readdirSync(tmpDir)).toEqual(["herdr-seq"]);

      // Further calls after release are no-ops
      const extra = await reporter.reportState("idle", { cascadeId: "cid-123" });
      expect(extra).toBe(false);
      expect(sent.length).toBe(4);
    } finally {
      fs.rmSync(tmpDir, { recursive: true, force: true });
    }
  });
});
