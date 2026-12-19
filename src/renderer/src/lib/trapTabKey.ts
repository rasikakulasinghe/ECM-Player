import type { KeyboardEvent as ReactKeyboardEvent } from 'react'

const FOCUSABLE =
  'a[href], button:not([disabled]), input:not([disabled]):not([type="hidden"]), select:not([disabled]), textarea:not([disabled]), video[controls], audio[controls], summary, [tabindex]:not([tabindex="-1"]), [contenteditable="true"], [contenteditable=""]'

/**
 * Whether Tab can land on `el` (F60): not disabled (a `[tabindex]` match may be), and of a radio group only
 * the checked button -- or the first one when none is -- as the browser does.
 */
function tabbable(el: HTMLElement, panel: HTMLElement): boolean {
  if (el.tabIndex < 0 || el.getClientRects().length === 0 || el.matches(':disabled')) return false
  if (!(el instanceof HTMLInputElement) || el.type !== 'radio' || !el.name) return true
  const group = Array.from(panel.querySelectorAll<HTMLInputElement>('input[type="radio"]')).filter((r) => r.name === el.name && !r.disabled)
  return radioTabStop(group) === el
}

/** The one radio of a group Tab lands on: the checked one, else the first (T24). */
export function radioTabStop<R extends { checked: boolean }>(group: readonly R[]): R | undefined {
  return group.find((r) => r.checked) ?? group[0]
}

/**
 * Where Tab wraps to (T24): from the last item (or from outside the items) to the first, Shift+Tab from the
 * first (or outside) to the last; null lets the browser move focus normally.
 */
export function tabWrapTarget(count: number, activeIndex: number, shift: boolean): 'first' | 'last' | null {
  const outside = activeIndex < 0
  if (shift) return activeIndex === 0 || outside ? 'last' : null
  return activeIndex === count - 1 || outside ? 'first' : null
}

/**
 * Keeps Tab / Shift+Tab focus inside a modal dialog panel by wrapping between
 * its first and last visible, enabled focusable elements. Call from the
 * panel's onKeyDown; ignores every other key. If the panel has nothing
 * focusable, focus stays on the panel itself. The panel should have
 * tabIndex={-1} so a click on its blank area keeps focus (and this handler) inside it.
 */
export function trapTabKey(e: ReactKeyboardEvent<HTMLElement>): void {
  if (e.key !== 'Tab') return
  const panel = e.currentTarget
  const items = Array.from(panel.querySelectorAll<HTMLElement>(FOCUSABLE)).filter((el) => tabbable(el, panel))
  if (items.length === 0) {
    e.preventDefault()
    panel.focus()
    return
  }
  const active = document.activeElement
  const outside = !panel.contains(active) || active === panel
  const target = tabWrapTarget(items.length, outside ? -1 : items.indexOf(active as HTMLElement), e.shiftKey)
  if (target === null) return
  e.preventDefault()
  ;(target === 'first' ? items[0] : items[items.length - 1]).focus()
}
