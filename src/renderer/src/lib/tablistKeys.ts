import type { KeyboardEvent } from 'react'

export interface TablistKeyOptions<T> {
  ids: readonly T[]
  current: T
  /** DOM id of the role="tab" element for a tab id (focus moves by id, not DOM position). */
  tabElementId: (id: T) => string
  /** 'auto': selection follows focus. 'manual': arrows only move focus; Enter/Space (a native button click) selects. */
  activation: 'auto' | 'manual'
  select: (id: T) => void
}

/**
 * WAI-ARIA tablist keyboard support: Left/Right move to the previous/next tab
 * (wrapping), Home/End to the first/last. Attach to the role="tablist"
 * element's onKeyDown; tabs should use a roving tabIndex (0 on the selected
 * tab, -1 elsewhere). Handled keys are stopped here so window-level shortcut
 * listeners (e.g. the Player's frame stepping) don't also act on them.
 * Modified keys (Shift/Ctrl/Alt/Meta) are left alone.
 */
export function onTablistKeyDown<T>(e: KeyboardEvent<HTMLElement>, opts: TablistKeyOptions<T>): void {
  if (e.altKey || e.ctrlKey || e.metaKey || e.shiftKey) return
  const { ids, current, tabElementId, activation, select } = opts
  if (ids.length === 0) return
  // Start from the focused tab (manual activation lets it differ from the selection).
  const focusedIndex = ids.findIndex((id) => document.getElementById(tabElementId(id)) === document.activeElement)
  const i = focusedIndex !== -1 ? focusedIndex : Math.max(0, ids.indexOf(current))
  let next: number
  if (e.key === 'ArrowRight') next = (i + 1) % ids.length
  else if (e.key === 'ArrowLeft') next = (i - 1 + ids.length) % ids.length
  else if (e.key === 'Home') next = 0
  else if (e.key === 'End') next = ids.length - 1
  else return
  e.preventDefault()
  e.stopPropagation()
  if (activation === 'auto') select(ids[next])
  document.getElementById(tabElementId(ids[next]))?.focus()
}
