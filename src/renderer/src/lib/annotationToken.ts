import type { AnnotationView } from '@shared/types'

/**
 * A compare side's version token for an annotated picture: the `updatedAt` of the saved
 * annotation its drawing layer is based on, sent with an in-place save so main can refuse
 * an overwrite of drawings the other side saved meanwhile. Shared by the main stage (left)
 * and the compare pane (right).
 */
export interface AnnotationToken {
  recordingId: number
  updatedAt: string
}

/**
 * After an annotation read for the shown recording: taken only when the side has no token for
 * that recording yet. A later re-read must not advance it while the layer still holds the
 * older drawings -- only a save result or an adopt does.
 */
export function tokenAfterRead(current: AnnotationToken | null, read: { recordingId: number; updatedAt: string } | null): AnnotationToken | null {
  if (!read || current?.recordingId === read.recordingId) return current
  return { recordingId: read.recordingId, updatedAt: read.updatedAt }
}

/**
 * After this side's in-place save result, or an adopt of a version saved elsewhere: the
 * token becomes `updatedAt` -- for the recording the token is about only (a save that
 * returns after the side moved to another recording changes nothing), and only when a
 * version was returned (`shapes-not-recorded` leaves the stored row, and so the token, as it was).
 */
export function tokenAfterSave(current: AnnotationToken | null, recordingId: number, updatedAt: string | undefined): AnnotationToken | null {
  if (!updatedAt || current?.recordingId !== recordingId) return current
  return { recordingId, updatedAt }
}

/** This side's token to send for `recordingId` (null: none known). */
export function tokenFor(current: AnnotationToken | null, recordingId: number): string | null {
  return current?.recordingId === recordingId ? current.updatedAt : null
}

/**
 * Whether a side takes a version of `recordingId` saved elsewhere: it must show that picture
 * with its annotation loaded (otherwise the pending read brings the new version anyway) and,
 * unless `force` (its edits were just saved as a copy), have no unsaved drawings -- a dirty
 * side keeps its layer and old token, so its next save is refused instead.
 */
export function mayAdopt(args: {
  recordingId: number
  shownRecordingId: number | null
  loadedAnnotationRecordingId: number | null
  unsavedCount: number
  force?: boolean
}): boolean {
  const { recordingId, shownRecordingId, loadedAnnotationRecordingId, unsavedCount, force = false } = args
  if (shownRecordingId !== recordingId || loadedAnnotationRecordingId !== recordingId) return false
  return force || unsavedCount === 0
}

/**
 * The annotation a side holds after adopting what was saved elsewhere: its drawings, version, and brightness
 * and contrast too, or this side's next save would undo them (N85).
 */
export function adoptedAnnotation<A extends { shapesJson: string; updatedAt: string; view?: AnnotationView | null }>(
  current: A,
  saved: { shapesJson: string; updatedAt: string; view?: AnnotationView | null }
): A {
  return { ...current, shapesJson: saved.shapesJson, updatedAt: saved.updatedAt, view: saved.view ?? current.view }
}
