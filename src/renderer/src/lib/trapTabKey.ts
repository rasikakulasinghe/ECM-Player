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
  const checked = group.find((r) => r.checked)
  return checked ? checked === el : group[0] === el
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
  const first = items[0]
  const last = items[items.length - 1]
  const active = document.activeElement
  const outside = !panel.contains(active) || active === panel
  if (e.shiftKey && (active === first || outside)) {
    e.preventDefault()
    last.focus()
  } else if (!e.shiftKey && (active === last || outside)) {
    e.preventDefault()
    first.focus()
  }
}
