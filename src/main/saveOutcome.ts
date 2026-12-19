import type { SaveResult, SaveWarning } from '@shared/types'

// Electron-free pieces of the capture and annotation saves (T16, T17).

/**
 * The reply to a save (T17): the written path, any warnings, plus 'saved-elsewhere' once when the
 * output had to go to a fallback folder, and the new library row when there is one (Undo needs it).
 */
export function saveResult(path: string, warnings: readonly SaveWarning[], savedElsewhere: Set<string>, recordingId?: number): SaveResult {
  const all: SaveWarning[] = savedElsewhere.delete(path) ? [...warnings, 'saved-elsewhere'] : [...warnings]
  return { path, ...(all.length ? { warnings: all } : {}), ...(recordingId !== undefined ? { recordingId } : {}) }
}

/**
 * A first annotated save of a video frame (T16): what went wrong besides the picture itself, and whether the
 * pristine base just written is now unreferenced clutter to remove.
 */
export function annotatedSaveOutcome(s: { inLibrary: boolean; baseWritten: boolean; annotationCreated: boolean }): { warnings: SaveWarning[]; dropBase: boolean } {
  const warnings: SaveWarning[] = []
  if (!s.inLibrary) warnings.push('not-in-library')
  const reEditable = s.inLibrary && s.baseWritten && s.annotationCreated
  if (!reEditable) warnings.push('not-re-editable')
  return { warnings, dropBase: !reEditable && s.baseWritten }
}
