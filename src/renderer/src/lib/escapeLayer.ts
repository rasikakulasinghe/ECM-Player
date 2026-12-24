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
  /** An aria-modal dialog other than the five above is open: it handles Escape itself. */
  otherModal: boolean
}

/**
 * Whether Ctrl+K (Search) or Ctrl+H / ? (Shortcuts) may open now (N130): not over an open dialog, whose
 * screen Search could change and which would hide Settings -- except the shortcuts inside Settings itself.
 */
export function shortcutMayOpen(what: 'search' | 'shortcuts', openModals: number, settingsOpen: boolean): boolean {
  return openModals === 0 || (what === 'shortcuts' && settingsOpen && openModals === 1)
}

/**
 * One layer per press, topmost first: the open dialogs, the search query, the side panel (keyboard users who
 * tabbed into it), and -- last -- compare (guide §7). Nothing behind an open dialog (N130).
 */
export function appEscapeAction(s: EscapeState): EscapeAction {
  if (s.busyDialog || s.otherModal) return 'none'
  if (s.searchOpen) return 'closeSearch'
  if (s.relinkOpen) return 'closeRelink'
  if (s.importOpen) return 'closeImport'
  if (s.exportOpen) return 'closeExport'
  if (s.settingsOpen) return 'closeSettings'
  if (s.query) return 'clearQuery'
  if (s.panelOpen && s.focusInPanel) return 'closePanel'
  if (s.compareOpen && !s.compareChooserOpen && s.tab === 'player') return 'closeCompare'
  return 'none'
}
