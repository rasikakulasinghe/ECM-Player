import { parseAnnotationView } from '@shared/annotationView'
import type { AnnotationView } from '@shared/types'
import type { Db } from './dbWrap'

export function viewJson(view: AnnotationView | null | undefined): string | null {
  const parsed = parseAnnotationView(view ?? null)
  return parsed ? JSON.stringify(parsed) : null
}

/** Stores a drawing's changed shapes. The base picture never changes, and the view only when one is given (D9). */
export function updateShapesRow(db: Db, recordingId: number, shapesJson: string, view: AnnotationView | null | undefined, updatedAt: string): void {
  if (view === undefined) {
    db.prepare('UPDATE annotations SET shapes_json = ?, updated_at = ? WHERE recording_id = ?').run(shapesJson, updatedAt, recordingId)
  } else {
    db.prepare('UPDATE annotations SET shapes_json = ?, updated_at = ?, view_json = ? WHERE recording_id = ?').run(shapesJson, updatedAt, viewJson(view), recordingId)
  }
}
