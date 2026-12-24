/**
 * Holds the row being worked in, so a filter doesn't take it away (N122). When the focus leaves by a mouse press,
 * the row goes only once the button is up: the rows below would move, and the click would miss its target.
 */
export function createRowHold(show: (id: number | null) => void): { focus: (id: number) => void; blur: () => void; pointerDown: () => void; pointerUp: () => void } {
  let pressed = false
  let leaving = false
  let next: number | null = null
  return {
    focus: (id) => {
      // Moving on by a press keeps the old row until the button is up as well.
      if (pressed && leaving) {
        next = id
        return
      }
      leaving = false
      show(id)
    },
    blur: () => {
      leaving = true
      if (!pressed) {
        leaving = false
        show(null)
      }
    },
    pointerDown: () => {
      pressed = true
      next = null
    },
    pointerUp: () => {
      pressed = false
      if (leaving) show(next)
      leaving = false
      next = null
    }
  }
}
