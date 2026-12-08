interface KeyEventLike {
  key: string
  target: unknown
  currentTarget: unknown
  preventDefault: () => void
  stopPropagation: () => void
}

/**
 * Enter/Space activate a div[role=button] row, like a native button (CR-55). A key from a control inside
 * the row is left to that control. The key stops here, so a window shortcut (Space plays) doesn't also run.
 */
export function activateOnKey<E extends KeyEventLike>(e: E, action: (e: E) => void): void {
  if (e.target !== e.currentTarget || (e.key !== 'Enter' && e.key !== ' ')) return
  e.preventDefault()
  e.stopPropagation()
  action(e)
}
