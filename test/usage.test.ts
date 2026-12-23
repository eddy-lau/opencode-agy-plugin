import { describe, expect, test } from "bun:test"
import {
  GatewayError,
  createAcpClient,
  parseAgyUsageOutput,
} from "../src/acp/index.js"
import { sanitizeUsageForRpc } from "../src/gateway.ts"
import {
  formatUsageBucketRow,
  formatUsageResetCountdown,
  formatUsageWindow,
  orderUsageBuckets,
  renderQuotaBar,
  shortenUsageGroupName,
  usageHealthLevel,
} from "../src/ui/usage-format.ts"

const SAMPLE_AGY_USAGE_JSON = JSON.stringify({
  conversation_id: "",
  status: "SUCCESS",
  response:
    "Gemini Models\tWeekly Limit Remaining\t79%\t2026-12-24T05:15:16Z\nGemini Models\tFive Hour Limit Remaining\t96%\t2026-12-23T04:54:37Z\nClaude and GPT models\tWeekly Limit Remaining\t88%\t2026-12-24T03:23:08Z\nClaude and GPT models\tFive Hour Limit Remaining\t100%\t\n",
  duration_seconds: 0,
  num_turns: 0,
  command: {
    name: "usage",
    data: {
      description: "Within each group, models share a weekly limit and a 5-hour limit.",
      groups: [
        {
          name: "Gemini Models",
          description: "Models within this group: Gemini Neon, Gemini Carbon",
          buckets: [
            {
              id: "gemini-weekly",
              name: "Weekly Limit Remaining",
              description: "Will refresh in 1 day, 5 hours.",
              window: "weekly",
              remaining_fraction: 0.7909745573997498,
              reset_time: "2026-12-24T05:15:16Z",
            },
            {
              id: "gemini-5h",
              name: "Five Hour Limit Remaining",
              window: "5h",
              remaining_fraction: 0.9608514308929443,
              reset_time: "2026-12-23T04:54:37Z",
            },
          ],
        },
        {
          name: "Claude and GPT models",
          description: "Models within this group: Claude Opus 5.5, Claude Sonnet 5.5",
          buckets: [
            {
              id: "3p-weekly",
              name: "Weekly Limit Remaining",
              window: "weekly",
              remaining_fraction: 0.8818653225898743,
              reset_time: "2026-12-24T03:23:08Z",
            },
            {
              id: "3p-5h",
              name: "Five Hour Limit Remaining",
              window: "5h",
              remaining_fraction: 1,
            },
          ],
        },
      ],
    },
  },
})

describe("parseAgyUsageOutput", () => {
  test("parses official agy usage --json output into normalized groups and buckets", () => {
    const fixedNow = new Date("2026-12-23T00:13:00Z")
    const out = parseAgyUsageOutput(SAMPLE_AGY_USAGE_JSON, fixedNow)

    expect(out.fetchedAt).toBe("2026-12-23T00:13:00.000Z")
    expect(out.description).toContain("weekly limit")
    expect(out.groups).toHaveLength(2)

    expect(out.groups[0]!.name).toBe("Gemini Models")
    expect(out.groups[0]!.buckets).toEqual([
      {
        id: "gemini-weekly",
        name: "Weekly Limit Remaining",
        description: "Will refresh in 1 day, 5 hours.",
        window: "weekly",
        remainingFraction: 0.7909745573997498,
        remainingPercent: 79,
        resetTime: "2026-12-24T05:15:16Z",
      },
      {
        id: "gemini-5h",
        name: "Five Hour Limit Remaining",
        window: "5h",
        remainingFraction: 0.9608514308929443,
        remainingPercent: 96,
        resetTime: "2026-12-23T04:54:37Z",
      },
    ])

    expect(out.groups[1]!.name).toBe("Claude and GPT models")
    expect(out.groups[1]!.buckets[1]).toEqual({
      id: "3p-5h",
      name: "Five Hour Limit Remaining",
      window: "5h",
      remainingFraction: 1,
      remainingPercent: 100,
    })
  })

  test("tolerates leading ANSI spinner frames and log lines before JSON", () => {
    const wrapped = `\r\x1b[36m⠋ Fetching usage...\x1b[0m\r\n${SAMPLE_AGY_USAGE_JSON}\n`
    const out = parseAgyUsageOutput(wrapped)
    expect(out.groups).toHaveLength(2)
    expect(out.groups[0]!.buckets[1]!.remainingPercent).toBe(96)
  })

  test("falls back to TSV response text when command.data.groups is absent", () => {
    const tsvOnly = JSON.stringify({
      status: "SUCCESS",
      response:
        "Gemini Models\tFive Hour Limit Remaining\t42%\t2026-12-23T04:54:37Z\nGemini Models\tWeekly Limit Remaining\t80%\t2026-12-24T05:15:16Z\n",
    })
    const out = parseAgyUsageOutput(tsvOnly)
    expect(out.groups).toHaveLength(1)
    expect(out.groups[0]!.buckets[0]!.window).toBe("5h")
    expect(out.groups[0]!.buckets[0]!.remainingPercent).toBe(42)
    expect(out.groups[0]!.buckets[0]!.resetTime).toBe("2026-12-23T04:54:37Z")
  })

  test("throws auth_required GatewayError on unauthenticated error payloads", () => {
    const errPayload = JSON.stringify({
      status: "ERROR",
      error: "Please sign in with `agy login`",
    })
    let caught: unknown
    try {
      parseAgyUsageOutput(errPayload)
    } catch (err) {
      caught = err
    }
    expect(caught).toBeInstanceOf(GatewayError)
    expect((caught as GatewayError).code).toBe("auth_required")
  })
})

describe("createAcpClient().getUsage", () => {
  test("caches usage within TTL, coalesces concurrent calls, and refetches on force", async () => {
    let calls = 0
    const seenArgs: string[][] = []
    const client = createAcpClient({
      agyBin: "/fake/agy",
      execFileFn: async (_file, args) => {
        calls += 1
        seenArgs.push([...args])
        await new Promise((r) => setTimeout(r, 10))
        return { stdout: SAMPLE_AGY_USAGE_JSON, stderr: "" }
      },
    })

    const [first, second] = await Promise.all([client.getUsage(), client.getUsage()])
    expect(calls).toBe(1)
    expect(seenArgs[0]).toEqual(["usage", "--json"])
    expect(first.cached).toBe(false)
    expect(second.groups).toHaveLength(2)

    const cached = await client.getUsage()
    expect(calls).toBe(1)
    expect(cached.cached).toBe(true)

    const forced = await client.getUsage({ force: true })
    expect(calls).toBe(2)
    expect(forced.cached).toBe(false)
  })

  test("maps auth failure stderr to auth_required GatewayError", async () => {
    const client = createAcpClient({
      agyBin: "/fake/agy",
      execFileFn: async () => {
        const err = new Error("Command failed") as Error & { stderr?: string }
        err.stderr = "unauthenticated: please login"
        throw err
      },
    })

    let caught: unknown
    try {
      await client.getUsage()
    } catch (err) {
      caught = err
    }
    expect(caught).toBeInstanceOf(GatewayError)
    expect((caught as GatewayError).code).toBe("auth_required")
  })
})

describe("sanitizeUsageForRpc", () => {
  test("strips undefined optional fields cleanly", () => {
    const parsed = parseAgyUsageOutput(SAMPLE_AGY_USAGE_JSON, new Date("2026-12-23T00:13:00Z"))
    const rpcDto = sanitizeUsageForRpc({ ...parsed, cached: false })
    expect(rpcDto.cached).toBe(false)
    expect(rpcDto.groups[1]!.buckets[1]).not.toHaveProperty("resetTime")
    expect(rpcDto.groups[1]!.buckets[1]).not.toHaveProperty("description")
  })
})

describe("sidebar usage formatting helpers", () => {
  test("shortens group names cleanly for narrow sidebar", () => {
    expect(shortenUsageGroupName("Gemini Models")).toBe("Gemini")
    expect(shortenUsageGroupName("Claude and GPT models")).toBe("Claude/GPT")
    expect(shortenUsageGroupName("Custom Alpha Models")).toBe("Custom Alpha")
  })

  test("formats quota windows and sorts shorter windows first", () => {
    const parsed = parseAgyUsageOutput(SAMPLE_AGY_USAGE_JSON)
    const ordered = orderUsageBuckets(parsed.groups[0]!.buckets)
    expect(ordered.map((b) => formatUsageWindow(b))).toEqual(["5h", "7d"])
  })

  test("formats reset countdowns concisely", () => {
    const now = Date.parse("2026-12-23T00:13:37Z")
    expect(formatUsageResetCountdown("2026-12-23T04:54:37Z", now)).toBe("4h41m")
    expect(formatUsageResetCountdown("2026-12-24T05:15:16Z", now)).toBe("1d5h")
    expect(formatUsageResetCountdown("2026-12-23T00:38:37Z", now)).toBe("25m")
    expect(formatUsageResetCountdown("2026-12-23T00:10:00Z", now)).toBe("now")
    expect(formatUsageResetCountdown(undefined, now)).toBe("")
  })

  test("renders accurate block progress bars and health thresholds", () => {
    expect(renderQuotaBar(0, 10)).toBe("░░░░░░░░░░")
    expect(renderQuotaBar(0.03, 10)).toBe("█░░░░░░░░░")
    expect(renderQuotaBar(0.5, 10)).toBe("█████░░░░░")
    expect(renderQuotaBar(0.96, 10)).toBe("█████████░")
    expect(renderQuotaBar(1, 10)).toBe("██████████")

    expect(usageHealthLevel(0)).toBe("error")
    expect(usageHealthLevel(15)).toBe("error")
    expect(usageHealthLevel(16)).toBe("warn")
    expect(usageHealthLevel(40)).toBe("warn")
    expect(usageHealthLevel(41)).toBe("ok")
    expect(usageHealthLevel(100)).toBe("ok")
  })

  test("formats aligned sidebar rows", () => {
    const now = Date.parse("2026-12-23T00:13:37Z")
    const row = formatUsageBucketRow(
      {
        id: "gemini-5h",
        name: "Five Hour Limit Remaining",
        window: "5h",
        remainingFraction: 0.96085,
        remainingPercent: 96,
        resetTime: "2026-12-23T04:54:37Z",
      },
      now,
    )
    expect(row).toEqual({
      windowLabel: "5h",
      bar: "█████████░",
      pctText: " 96%",
      resetText: "4h41m",
      health: "ok",
    })
  })
})
