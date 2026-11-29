import { app } from 'electron'
import { randomUUID } from 'node:crypto'
import { existsSync, mkdirSync, unlinkSync } from 'node:fs'
import { join } from 'node:path'
import { getDb } from './db'
import { cacheDir, hashFor } from './ffmpeg'
import { probeAndThumbnail } from './recordings'
import type { Annotation } from '@shared/types'

interface AnnotationRow {
  id: number
  recording_id: number
  base_path: string
  shapes_json: string
  created_at: string
  updated_at: string
}

function toAnnotation(row: AnnotationRow): Annotation {
  return {
    recordingId: row.recording_id,
    basePath: row.base_path,
    shapesJson: row.shapes_json,
    createdAt: row.created_at,
    updatedAt: row.updated_at
  }
}

export function getAnnotation(recordingId: number): Annotation | null {
  const row = getDb().prepare('SELECT * FROM annotations WHERE recording_id = ?').get(recordingId) as
    | AnnotationRow
    | undefined
  return row ? toAnnotation(row) : null
}

/**
 * Creates the annotation row for a just-minted annotated picture. Only ever
 * called by `saveAnnotatedFrame` for a recording id it has just inserted, so
 * no conflict handling is needed (AD-10: creation happens only there).
 */
export function createAnnotation(recordingId: number, shapesJson: string, basePath: string): Annotation {
  const now = new Date().toISOString()
  // Upsert: `insertCaptureRecording` can reuse an existing recordings row
  // (ON CONFLICT(file_path)), which may already carry a stale annotation.
  getDb()
    .prepare(
      `INSERT INTO annotations (recording_id, base_path, shapes_json, created_at, updated_at) VALUES (?, ?, ?, ?, ?)
       ON CONFLICT(recording_id) DO UPDATE SET base_path = excluded.base_path, shapes_json = excluded.shapes_json, updated_at = excluded.updated_at`
    )
    .run(recordingId, basePath, shapesJson, now, now)
  return getAnnotation(recordingId)!
}

/**
 * Updates an existing annotation's shapes only -- `base_path` is immutable.
 * Returns null (and changes nothing) if the recording has no annotation.
 */
export function updateAnnotationShapes(recordingId: number, shapesJson: string): Annotation | null {
  getDb()
    .prepare('UPDATE annotations SET shapes_json = ?, updated_at = ? WHERE recording_id = ?')
    .run(shapesJson, new Date().toISOString(), recordingId)
  return getAnnotation(recordingId)
}

/**
 * Regenerates a picture's thumbnail after its file was overwritten in place.
 * `ffmpeg.ts`'s thumbnail cache is keyed on path alone and short-circuits on
 * `existsSync`, so the stale cached file must be deleted first or the old
 * thumbnail would simply be returned again.
 */
export async function refreshThumbnail(recordingId: number, filePath: string): Promise<void> {
  const cached = join(cacheDir(), `${hashFor(filePath)}.thumb.jpg`)
  try {
    if (existsSync(cached)) unlinkSync(cached)
  } catch {
    // A locked cache file shouldn't abort regeneration attempt below.
  }
  const { thumbPath } = await probeAndThumbnail(filePath, 'image')
  if (thumbPath) {
    getDb().prepare('UPDATE recordings SET thumb_path = ? WHERE id = ?').run(thumbPath, recordingId)
  }
}

/**
 * Directory holding every annotation's hidden pristine base image. Lives in
 * userData, never in a patient folder, so a library rescan can't import a
 * base as a visible recording.
 */
export function annotationBasesDir(): string {
  const dir = join(app.getPath('userData'), 'annotation-bases')
  mkdirSync(dir, { recursive: true })
  return dir
}

/** A fresh, unique path inside `annotationBasesDir()` for one base image. */
export function newAnnotationBasePath(): string {
  return join(annotationBasesDir(), `${randomUUID()}.png`)
}
