import type { MouseEvent } from "@opentui/core"

export interface ClickHandlers {
  onMouseDown: (event: MouseEvent) => void
  onMouseUp: (event: MouseEvent) => void
}

/**
 * Triggers `onClick` on left-button release (`mouse-up`) only when the press
 * started on the same element and released within its bounds.
 *
 * Firing modal-opening actions on `onMouseUp` prevents OpenCode's dialog
 * backdrop (which listens for outside clicks on `mouse-up`) from immediately
 * dismissing a freshly mounted modal when the user releases the mouse button.
 */
export function createClickHandlers(onClick: () => void): ClickHandlers {
  let pressed = false
  return {
    onMouseDown(event) {
      if (event.button !== 0) return
      pressed = true
      event.stopPropagation()
    },
    onMouseUp(event) {
      const wasPressed = pressed
      pressed = false
      if (!wasPressed || event.button !== 0) return
      const target = event.currentTarget
      if (
        target &&
        target.width > 0 &&
        target.height > 0 &&
        (event.x < target.x ||
          event.x >= target.x + target.width ||
          event.y < target.y ||
          event.y >= target.y + target.height)
      ) {
        return
      }
      event.stopPropagation()
      onClick()
    },
  }
}
