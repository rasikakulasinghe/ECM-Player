export type NavigationGuard = (proceed: () => void, reason?: 'navigate' | 'close') => boolean

/**
 * Undo of a capture (F62). When the capture is the picture on screen, removing it leaves that
 * picture, so it goes through the navigation guard: with unsaved drawings the guard shows the
 * Save / Discard / Cancel prompt and calls `remove` only after Save or Discard (Cancel keeps the
 * capture). Otherwise `remove` runs at once.
 */
export function undoCaptureThroughGuard(onScreen: boolean, guard: NavigationGuard | null, remove: () => void): void {
  if (onScreen && guard?.(remove)) return
  remove()
}
