import { describe, expect, test } from "bun:test"
import fs from "node:fs"
import os from "node:os"
import path from "node:path"
import {
  classifyArtifactKind,
  isValidCascadeId,
  listSessionArtifacts,
  readSessionArtifact,
} from "../src/artifacts.ts"
import { parseArtifactLines } from "../src/ui/ArtifactPane.tsx"

function makeBrainFixture() {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "agy-artifacts-test-"))
  const cascadeId = "11111111-2222-3333-4444-555555555555"
  const brainDir = path.join(root, cascadeId)
  fs.mkdirSync(brainDir, { recursive: true })
  return { root, cascadeId, brainDir }
}

describe("artifacts scanner and reader", () => {
  test("validates cascadeId and classifies file kinds", () => {
    expect(isValidCascadeId("5a2c8e2d-8209-4c5e-911b-a1b46272552b")).toBe(true)
    expect(isValidCascadeId("../escape")).toBe(false)
    expect(isValidCascadeId("a/b")).toBe(false)
    expect(isValidCascadeId("")).toBe(false)

    expect(classifyArtifactKind("implementation_plan.md")).toBe("markdown")
    expect(classifyArtifactKind("notes.txt")).toBe("text")
    expect(classifyArtifactKind("diagram.png")).toBe("binary")
    expect(classifyArtifactKind("report.pdf")).toBe("binary")
  })

  test("listSessionArtifacts reads sidecar metadata, excludes internal entries, and sorts newest-first", () => {
    const { root, cascadeId, brainDir } = makeBrainFixture()
    try {
      fs.writeFileSync(path.join(brainDir, "implementation_plan.md"), "# Plan\nDetails\n")
      fs.writeFileSync(
        path.join(brainDir, "implementation_plan.md.metadata.json"),
        JSON.stringify({
          summary: "Detailed execution plan",
          updatedAt: "2026-12-23T01:00:00.000Z",
          requestFeedback: true,
          userFacing: true,
        }),
      )
      fs.writeFileSync(path.join(brainDir, "walkthrough.md"), "# Walkthrough\nDone\n")
      fs.writeFileSync(
        path.join(brainDir, "walkthrough.md.metadata.json"),
        JSON.stringify({
          summary: "Final walkthrough",
          updatedAt: "2026-12-23T03:00:00.000Z",
          userFacing: true,
        }),
      )
      fs.writeFileSync(path.join(brainDir, "screenshot.png"), Buffer.from([0x89, 0x50, 0x4e, 0x47]))
      // Ignored entries
      fs.writeFileSync(path.join(brainDir, "walkthrough.md.resolved"), "old")
      fs.writeFileSync(path.join(brainDir, "walkthrough.md.resolved.0"), "old0")
      fs.writeFileSync(path.join(brainDir, ".hidden"), "secret")
      fs.mkdirSync(path.join(brainDir, ".system_generated"), { recursive: true })
      fs.mkdirSync(path.join(brainDir, ".user_uploaded"), { recursive: true })
      fs.mkdirSync(path.join(brainDir, "scratch"), { recursive: true })

      const res = listSessionArtifacts(cascadeId, { brainRoot: root })
      expect(res.cascadeId).toBe(cascadeId)
      expect(res.artifacts.map((a) => a.name)).toContain("walkthrough.md")
      expect(res.artifacts.map((a) => a.name)).toContain("implementation_plan.md")
      expect(res.artifacts.map((a) => a.name)).toContain("screenshot.png")
      expect(res.artifacts).toHaveLength(3)

      const walkthrough = res.artifacts.find((a) => a.name === "walkthrough.md")!
      const plan = res.artifacts.find((a) => a.name === "implementation_plan.md")!
      const shot = res.artifacts.find((a) => a.name === "screenshot.png")!
      expect(walkthrough.summary).toBe("Final walkthrough")
      expect(plan.requestFeedback).toBe(true)
      expect(shot.kind).toBe("binary")
      // walkthrough updatedAt (03:00) comes before plan (01:00)
      expect(res.artifacts.indexOf(walkthrough)).toBeLessThan(res.artifacts.indexOf(plan))

      // Missing brain directory returns empty cleanly
      const missing = listSessionArtifacts("aaaaaaaa-bbbb-cccc-dddd-eeeeeeeeeeee", { brainRoot: root })
      expect(missing.artifacts).toEqual([])
    } finally {
      fs.rmSync(root, { recursive: true, force: true })
    }
  })

  test("readSessionArtifact reads text, enforces truncation, detects binaries, and blocks traversal/symlink escapes", () => {
    const { root, cascadeId, brainDir } = makeBrainFixture()
    const outsideFile = path.join(root, "outside-secret.txt")
    try {
      fs.writeFileSync(outsideFile, "TOP_SECRET")
      fs.writeFileSync(path.join(brainDir, "plan.md"), "# Title\nLine 2\nLine 3")
      fs.writeFileSync(path.join(brainDir, "big.txt"), "A".repeat(4096))
      fs.writeFileSync(path.join(brainDir, "image.png"), Buffer.from([0x89, 0x50, 0x4e, 0x47]))
      fs.writeFileSync(path.join(brainDir, "nul.txt"), Buffer.from([0x41, 0x00, 0x42]))
      fs.symlinkSync(outsideFile, path.join(brainDir, "escape.md"))

      const md = readSessionArtifact(cascadeId, "plan.md", { brainRoot: root })
      expect(md.isBinary).toBe(false)
      expect(md.truncated).toBe(false)
      expect(md.lineCount).toBe(3)
      expect(md.content).toBe("# Title\nLine 2\nLine 3")

      const capped = readSessionArtifact(cascadeId, "big.txt", { brainRoot: root, maxBytes: 1024 })
      expect(capped.truncated).toBe(true)
      expect(capped.content.length).toBe(1024)

      const img = readSessionArtifact(cascadeId, "image.png", { brainRoot: root })
      expect(img.isBinary).toBe(true)
      expect(img.content).toBe("")

      const nul = readSessionArtifact(cascadeId, "nul.txt", { brainRoot: root })
      expect(nul.isBinary).toBe(true)

      expect(() => readSessionArtifact(cascadeId, "../outside-secret.txt", { brainRoot: root })).toThrow()
      expect(() => readSessionArtifact(cascadeId, "plan.md.metadata.json", { brainRoot: root })).toThrow()
      expect(() => readSessionArtifact(cascadeId, "escape.md", { brainRoot: root })).toThrow(/escapes/i)
      expect(() => readSessionArtifact(cascadeId, "missing.md", { brainRoot: root })).toThrow(/not found/i)
    } finally {
      fs.rmSync(root, { recursive: true, force: true })
    }
  })
})

describe("parseArtifactLines", () => {
  test("classifies headings, code fences, alerts, quotes, tables, lists, and cleans inline markdown", () => {
    const sample = [
      "# Main Plan",
      "## Section Two",
      "### Subheading",
      "---",
      "> [!IMPORTANT] Watch carefully",
      "> Follow-up line",
      "> Plain quote",
      "- [x] Done item with [link](file:///tmp/a.ts) and **bold**",
      "1. First step",
      "| Col A | Col B |",
      "```ts",
      "const x = 1",
      "```",
    ].join("\n")

    const styled = parseArtifactLines(sample, false)
    expect(styled.map((l) => l.kind)).toEqual([
      "h1",
      "h2",
      "h3",
      "hr",
      "alert_important",
      "alert_important",
      "alert_important",
      "list",
      "list",
      "table",
      "code_fence",
      "code_line",
      "code_fence",
    ])
    expect(styled[0]!.text).toBe("MAIN PLAN")
    expect(styled[1]!.text).toBe("▌ Section Two")
    expect(styled[7]!.text).toBe("• [✓] Done item with link and bold")
    expect(styled[8]!.text).toBe("1. First step")
    expect(styled[10]!.text).toBe("─── ts ───")
    expect(styled[11]!.text).toBe("  const x = 1")

    const raw = parseArtifactLines(sample, true)
    expect(raw.every((l) => l.kind === "text")).toBe(true)
    expect(raw[0]!.text).toBe("# Main Plan")
  })
})
