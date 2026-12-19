/** What App's window-level Escape does, given the screen (T39). */
export type EscapeAction = 'none' | 'closeSearch' | 'closeRelink' | 'closeImport' | 'closeExport' | 'closeSettings' | 'clearQuery' | 'closePanel' | 'closeCompare'

export interface EscapeState {
  /** A dialog is mid-operation (data-busy): it can't be closed from here either. */
  busyDialog: boolean
  searchOpen: boolean
  relinkOpen: boolean
  importOpen: boolean
  exportOpen: boolean
  settingsOpen: boolean
  query: string
  panelOpen: boolean
  /** Focus is in the side panel's content, not in one of its text fields. */
  focusInPanel: boolean
  compareOpen: boolean
  compareChooserOpen: boolean
  tab: string
  /** Some aria-modal dialog is open. */
  anyModal: boolean
}

/**
 * One layer per press, topmost first: the open dialogs, the search query, the side panel (keyboard users who
 * tabbed into it), and -- last -- compare (guide §7).
 */
export function appEscapeAction(s: EscapeState): EscapeAction {
  if (s.busyDialog) return 'none'
  if (s.searchOpen) return 'closeSearch'
  if (s.relinkOpen) return 'closeRelink'
  if (s.importOpen) return 'closeImport'
  if (s.exportOpen) return 'closeExport'
  if (s.settingsOpen) return 'closeSettings'
  if (s.query) return 'clearQuery'
  if (s.panelOpen && s.focusInPanel) return 'closePanel'
  if (s.compareOpen && !s.compareChooserOpen && s.tab === 'player' && !s.anyModal) return 'closeCompare'
  return 'none'
}
