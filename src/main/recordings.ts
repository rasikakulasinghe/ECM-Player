import { getDb } from './db'
import { recordingRowByPath } from './recordingRows'
import { cacheKeyFor } from './cacheWrite'
import { createFailureMemo } from './failureMemo'
import { probe, thumbnail } from './ffmpeg'
import type { Recording, RecordingKind, StudyType } from '@shared/types'

export interface RecordingRow {
  id: number
  assessment_id: number | null
  file_path: string
  file_name: string
  kind: RecordingKind
  study_type: StudyType
  captured_at: string | null
  fps: number | null
  frame_count: number | null
  duration: number | null
  codec: string | null
  thumb_path: string | null
  source: 'capture' | 'converted' | null
}

export function toRecording(row: RecordingRow): Recording {
  return {
    id: row.id,
    assessmentId: row.assessment_id,
    filePath: row.file_path,
    fileName: row.file_name,
    kind: row.kind,
    studyType: row.study_type,
    capturedAt: row.captured_at,
    fps: row.fps,
    frameCount: row.frame_count,
    duration: row.duration,
    codec: row.codec,
    thumbPath: row.thumb_path,
    source: row.source
  }
}

export function getRecordingById(id: number): Recording | null {
  const row = getDb().prepare('SELECT * FROM recordings WHERE id = ?').get(id) as RecordingRow | undefined
  return row ? toRecording(row) : null
}

export function getRecordingByPath(filePath: string): Recording | null {
  const row = recordingRowByPath(getDb(), filePath) as RecordingRow | undefined
  return row ? toRecording(row) : null
}

/**
 * Sync insert-or-get for a library-independent recording (A-21 / E-18): a
 * concurrent caller that inserted the same path between lookup and insert
 * leaves this a no-op, and the existing row is returned.
 */
export function insertRecordingIfMissing(
  filePath: string,
  fileName: string,
  kind: 'video' | 'image',
  probed: ProbeAndThumbnailResult
): Recording {
  const existing = getRecordingByPath(filePath)
  if (existing) return existing
  getDb()
    .prepare(
      `INSERT INTO recordings (assessment_id, file_path, file_name, kind, captured_at, fps, frame_count, duration, codec, thumb_path)
       VALUES (NULL, ?, ?, ?, NULL, ?, ?, ?, ?, ?)
       ON CONFLICT(file_path) DO NOTHING`
    )
    .run(filePath, fileName, kind, probed.fps, probed.frameCount, probed.duration, probed.codec, probed.thumbPath)
  return getRecordingByPath(filePath)!
}

export interface ProbeAndThumbnailResult {
  fps: number | null
  frameCount: number | null
  duration: number | null
  codec: string | null
  thumbPath: string | null
}

/** Thumbnails and probes that failed recently, so a bad file costs its timeout once (see failureMemo.ts). */
const failedMedia = createFailureMemo()

async function tryThumbnail(filePath: string, isImage: boolean, key: string): Promise<string | null> {
  if (failedMedia.has(`thumb|${key}`)) return null
  try {
    return await thumbnail(filePath, isImage)
  } catch {
    failedMedia.add(`thumb|${key}`)
    return null
  }
}

/**
 * Probes (video only) and thumbnails a media file -- the one piece of logic
 * shared byte-for-byte across every "insert a recording row" call site
 * (`ensureRecordingForFile`/`insertRecordingForAssessment` below, `import.ts`'s
 * `probeImportedFile`, `diskImport.ts`, linked folders and `scan.ts`'s `scanLibrary`). Each call site keeps its own
 * INSERT/conflict/assessment-linking logic; this only extracts the
 * probe+thumbnail block itself. Thumbnailing failures are swallowed here
 * (as before); a probe failure is left to the caller to handle.
 */
export async function probeAndThumbnail(filePath: string, kind: 'video' | 'image'): Promise<ProbeAndThumbnailResult> {
  let fps: number | null = null
  let frameCount: number | null = null
  let duration: number | null = null
  let codec: string | null = null
  let thumbPath: string | null = null

  // A file that already failed (probe error or hung ffmpeg) is not retried on every rescan.
  const key = cacheKeyFor(filePath)
  if (kind === 'video') {
    if (failedMedia.has(`probe|${key}`)) throw new Error('This file could not be read earlier; it is not retried for a few minutes unless it changes.')
    let info: Awaited<ReturnType<typeof probe>>
    try {
      info = await probe(filePath)
    } catch (err) {
      failedMedia.add(`probe|${key}`)
      throw err
    }
    fps = info.fps
    frameCount = info.frameCount
    duration = info.duration
    codec = info.codec
    thumbPath = await tryThumbnail(filePath, false, key)
  } else {
    thumbPath = await tryThumbnail(filePath, true, key)
  }

  return { fps, frameCount, duration, codec, thumbPath }
}

/**
 * Finds or creates a library-independent recording for a file discovered
 * through a playlist's linked folder (not part of any scanned patient
 * assessment — `assessment_id` is left null). Probes/thumbnails only once
 * per file, same as the main library scan.
 */
export async function ensureRecordingForFile(filePath: string, fileName: string, kind: 'video' | 'image'): Promise<Recording> {
  const existing = getRecordingByPath(filePath)
  if (existing) return existing

  const probed = await probeAndThumbnail(filePath, kind)
  return insertRecordingIfMissing(filePath, fileName, kind, probed)
}

/**
 * Inserts a Converter output file into the library under the same assessment
 * as its source recording, so a finished conversion shows up next to the
 * original rather than only existing as a file on disk.
 */
export async function insertRecordingForAssessment(
  assessmentId: number,
  filePath: string,
  fileName: string,
  kind: 'video' | 'image',
  source: 'converted' | null = null
): Promise<Recording> {
  const { fps, frameCount, duration, codec, thumbPath } = await probeAndThumbnail(filePath, kind)

  // F10: the row for this file may be stored under another case or separator spelling -- update that
  // row rather than inserting a duplicate (ON CONFLICT(file_path) only catches the exact spelling).
  const existing = getRecordingByPath(filePath)
  if (existing) {
    getDb().prepare('UPDATE recordings SET assessment_id = ?, source = COALESCE(?, source), missing = NULL WHERE id = ?').run(assessmentId, source, existing.id)
    return getRecordingById(existing.id)!
  }
  getDb()
    .prepare(
      `INSERT INTO recordings (assessment_id, file_path, file_name, kind, source, captured_at, fps, frame_count, duration, codec, thumb_path)
       VALUES (?, ?, ?, ?, ?, NULL, ?, ?, ?, ?, ?)
       ON CONFLICT(file_path) DO UPDATE SET assessment_id = excluded.assessment_id, source = COALESCE(excluded.source, recordings.source), missing = NULL`
    )
    .run(assessmentId, filePath, fileName, kind, source, fps, frameCount, duration, codec, thumbPath)

  return getRecordingByPath(filePath)!
}

/**
 * Inserts a frame captured by the stage's capture/annotate/compare tools as
 * a library-tracked `recordings` row at save time -- AD-8's "a capture is a
 * recordings row at save time, not after the next scan." Fixed to
 * `kind='image'`, `source='capture'`; inherits the source recording's own
 * assessmentId/studyType (either may be null, for a capture taken from a
 * linked-folder file with no assessment) so the capture still matches that
 * study type's filter in the file list. The `ON CONFLICT(file_path)` clause
 * only refreshes `assessment_id` if this exact path is ever saved to twice
 * (it won't be, since `uniqueOutputPath` guarantees a fresh path each time);
 * a later *rescan* of this same file goes through `scan.ts`'s own
 * `UPSERT_SCANNED_RECORDING` (recordingRows.ts), not this function.
 */
export async function insertCaptureRecording(
  assessmentId: number | null,
  studyType: StudyType | null,
  filePath: string,
  fileName: string
): Promise<Recording> {
  const { thumbPath } = await probeAndThumbnail(filePath, 'image')

  // F10: a row stored under another spelling of this path is updated, never duplicated.
  const existing = getRecordingByPath(filePath)
  if (existing) {
    getDb()
      .prepare(
        `UPDATE recordings SET assessment_id = ?, file_name = ?, kind = 'image', source = 'capture', study_type = ?, captured_at = ?, thumb_path = ?,
           fps = NULL, frame_count = NULL, duration = NULL, codec = NULL, missing = NULL WHERE id = ?`
      )
      .run(assessmentId, fileName, studyType, new Date().toISOString(), thumbPath, existing.id)
    return getRecordingById(existing.id)!
  }
  getDb()
    .prepare(
      `INSERT INTO recordings (assessment_id, file_path, file_name, kind, study_type, source, captured_at, fps, frame_count, duration, codec, thumb_path)
       VALUES (?, ?, ?, 'image', ?, 'capture', ?, NULL, NULL, NULL, NULL, ?)
       ON CONFLICT(file_path) DO UPDATE SET
         assessment_id = excluded.assessment_id,
         file_name = excluded.file_name,
         kind = 'image',
         source = 'capture',
         study_type = excluded.study_type,
         captured_at = excluded.captured_at,
         thumb_path = excluded.thumb_path,
         fps = NULL, frame_count = NULL, duration = NULL, codec = NULL, missing = NULL`
    )
    .run(assessmentId, filePath, fileName, studyType, new Date().toISOString(), thumbPath)

  return getRecordingByPath(filePath)!
}
