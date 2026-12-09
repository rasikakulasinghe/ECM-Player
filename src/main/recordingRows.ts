import type { Db } from './dbWrap'

// Electron-free SQL for finding and recording library files, so it can be tested against sql.js.

/**
 * The row stored for `filePath`. Windows paths differing only by case are the same file (E-33), so they
 * are compared case-insensitively on win32 only; the stored path is left as it was.
 */
export function recordingRowByPath(db: Db, filePath: string, platform: string = process.platform): unknown {
  const where = platform === 'win32' ? 'file_path = ? COLLATE NOCASE' : 'file_path = ?'
  return db.prepare(`SELECT * FROM recordings WHERE ${where} ORDER BY id LIMIT 1`).get(filePath)
}

/**
 * A scan's insert-or-update. A rescan passes nulls for a file it did not probe (CR-47), so what is
 * already stored is kept.
 */
export const UPSERT_SCANNED_RECORDING = `
  INSERT INTO recordings (
    assessment_id, file_path, file_name, kind, captured_at, fps, frame_count, duration, codec, thumb_path
  ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
  ON CONFLICT(file_path) DO UPDATE SET
    assessment_id = COALESCE(recordings.assessment_id, excluded.assessment_id),
    captured_at = COALESCE(excluded.captured_at, recordings.captured_at),
    fps = COALESCE(excluded.fps, recordings.fps),
    frame_count = COALESCE(excluded.frame_count, recordings.frame_count),
    duration = COALESCE(excluded.duration, recordings.duration),
    codec = COALESCE(excluded.codec, recordings.codec),
    thumb_path = COALESCE(excluded.thumb_path, recordings.thumb_path)
`
