import { useLayoutEffect, type RefObject } from 'react'

/**
 * While a dialog is busy it disables its own controls, which can drop focus
 * from the just-pressed button to <body> -- outside the panel, where its Tab
 * trap and Escape handling no longer apply. When `busy` turns on, move focus to
 * the panel itself (it must have tabIndex={-1}) unless an enabled element inside
 * it already has focus.
 */
export function useKeepFocusWhileBusy(panelRef: RefObject<HTMLElement>, busy: boolean): void {
  // Layout effect: runs in the same commit that disables the controls, so no key press lands on <body> in between.
  useLayoutEffect(() => {
    const panel = panelRef.current
    if (!busy || !panel) return
    const active = document.activeElement
    if (!active || !panel.contains(active) || active.matches(':disabled')) panel.focus()
  }, [busy, panelRef])
}
