/** `held`: a repeat to swallow. `none`: not the player's, leave it to the page. */
export type StageKeyAction = 'undo' | 'redo' | 'save' | 'compare' | 'plain' | 'held' | 'none'

const isArrow = (key: string): boolean => key === 'ArrowLeft' || key === 'ArrowRight'

/**
 * What a key press means to the player. With Ctrl held only the shortcuts made for it count, so Ctrl+C never saves
 * a capture (N91). A held key acts once (N90), except stepping, undo and redo.
 */
export function stageKeyAction(e: { key: string; ctrl: boolean; shift: boolean; repeat: boolean }): StageKeyAction {
  const key = e.key.toLowerCase()
  let action: StageKeyAction = 'plain'
  if (e.ctrl && !isArrow(e.key)) {
    if (key === 'z') return e.shift ? 'redo' : 'undo'
    if (key === 'y') return 'redo'
    action = key === 's' ? 'save' : key === 'd' ? 'compare' : 'none'
  }
  if (!e.repeat || isArrow(e.key)) return action
  // Tab, the up and down arrows, Page Down...: a held one keeps moving the focus or the list.
  return e.key.length === 1 ? 'held' : 'none'
}
