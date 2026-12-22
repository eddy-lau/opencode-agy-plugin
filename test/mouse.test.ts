import { describe, expect, test } from "bun:test"
import type { MouseEvent } from "@opentui/core"
import { createClickHandlers } from "../src/ui/mouse.ts"

function makeEvent(overrides: {
  button?: number
  x?: number
  y?: number
  target?: { x: number; y: number; width: number; height: number } | null
} = {}) {
  let stopped = false
  const event = {
    button: overrides.button ?? 0,
    x: overrides.x ?? 102,
    y: overrides.y ?? 18,
    currentTarget:
      overrides.target === undefined ? { x: 100, y: 18, width: 24, height: 1 } : overrides.target,
    stopPropagation() {
      stopped = true
    },
  } as unknown as MouseEvent
  return {
    event,
    isStopped: () => stopped,
  }
}

describe("createClickHandlers", () => {
  test("does not fire on mouse-down and fires once on left-button mouse-up inside bounds", () => {
    let calls = 0
    const handlers = createClickHandlers(() => {
      calls += 1
    })

    const down = makeEvent({ button: 0, x: 105, y: 18 })
    handlers.onMouseDown(down.event)
    expect(calls).toBe(0)
    expect(down.isStopped()).toBe(true)

    const up = makeEvent({ button: 0, x: 105, y: 18 })
    handlers.onMouseUp(up.event)
    expect(calls).toBe(1)
    expect(up.isStopped()).toBe(true)

    // Subsequent stray mouse-up without a press is ignored
    const strayUp = makeEvent({ button: 0, x: 105, y: 18 })
    handlers.onMouseUp(strayUp.event)
    expect(calls).toBe(1)
    expect(strayUp.isStopped()).toBe(false)
  })

  test("cancels click when released outside target bounds", () => {
    let calls = 0
    const handlers = createClickHandlers(() => {
      calls += 1
    })

    handlers.onMouseDown(makeEvent({ x: 105, y: 18 }).event)
    const upOutside = makeEvent({ x: 50, y: 18 })
    handlers.onMouseUp(upOutside.event)
    expect(calls).toBe(0)
    expect(upOutside.isStopped()).toBe(false)
  })

  test("ignores mouse-up without prior mouse-down on the same element", () => {
    let calls = 0
    const handlers = createClickHandlers(() => {
      calls += 1
    })

    const up = makeEvent({ x: 105, y: 18 })
    handlers.onMouseUp(up.event)
    expect(calls).toBe(0)
    expect(up.isStopped()).toBe(false)
  })

  test("ignores non-left mouse buttons (middle/right)", () => {
    let calls = 0
    const handlers = createClickHandlers(() => {
      calls += 1
    })

    for (const button of [1, 2]) {
      const down = makeEvent({ button })
      const up = makeEvent({ button })
      handlers.onMouseDown(down.event)
      handlers.onMouseUp(up.event)
      expect(down.isStopped()).toBe(false)
      expect(up.isStopped()).toBe(false)
    }
    expect(calls).toBe(0)
  })
})
