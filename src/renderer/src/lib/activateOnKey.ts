interface KeyEventLike {
  key: string
  target: unknown
  currentTarget: unknown
  preventDefault: () => void
  stopPropagation: () => void
}

/**
 * Remembers what the last pointer press was on. A clicked row keeps focus, but Space there still means
 * play/pause; Tab moves focus by keyboard, which ends that.
 */
export function createPointerFocus(): {
  press: (target: unknown) => void
  key: (key: string) => void
  fromPointer: (row: unknown) => boolean
} {
  let pressed: unknown = null
  return {
    press: (target) => {
      pressed = target
    },
    key: (key) => {
      if (key === 'Tab') pressed = null
    },
    fromPointer: (row) => !!pressed && !!(row as { contains?: (node: unknown) => boolean } | null)?.contains?.(pressed)
  }
}

const pointerFocus = createPointerFocus()
if (typeof window !== 'undefined') {
  window.addEventListener('pointerdown', (e) => pointerFocus.press(e.target), true)
  window.addEventListener('keydown', (e) => pointerFocus.key(e.key), true)
}

/**
 * Enter/Space activate a div[role=button] row, like a native button (CR-55). A key from a control inside
 * the row is left to that control. The key stops here, so a window shortcut (Space plays) doesn't also run.
 * Space on a row focused by a pointer press is not handled at all: it stays the window's.
 */
export function activateOnKey<E extends KeyEventLike>(
  e: E,
  action: (e: E) => void,
  fromPointer: (row: unknown) => boolean = pointerFocus.fromPointer
): void {
  if (e.target !== e.currentTarget || (e.key !== 'Enter' && e.key !== ' ')) return
  if (e.key === ' ' && fromPointer(e.currentTarget)) return
  e.preventDefault()
  e.stopPropagation()
  action(e)
}
