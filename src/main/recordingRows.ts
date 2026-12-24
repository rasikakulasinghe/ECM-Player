import type { Db } from './dbWrap'
import { pathMatchSql } from './pathKey'
import { visibleAssessment } from './sourceFolders'

// Electron-free SQL for finding and recording library files, so it can be tested against sql.js.

/**
 * The row stored for `filePath`. Windows paths differing only by case are the same file (E-33), so they
 * are compared case-insensitively on win32 only; the stored path is left as it was.
 */
export function recordingRowByPath(db: Db, filePath: string, platform: string = process.platform): unknown {
  // F10: separators too ("D:/x/a.mp4" is "D:\x\a.mp4").
  const match = pathMatchSql('file_path', platform)
  return db.prepare(`SELECT * FROM recordings WHERE ${match.sql} ORDER BY id LIMIT 1`).get(...match.params(filePath))
}

/**
 * A scan's insert-or-update. A rescan passes nulls for a file it did not probe (CR-47), so what is
 * already stored is kept. The file was just listed, so it is no longer missing (missingFiles.ts).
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
    thumb_path = COALESCE(excluded.thumb_path, recordings.thumb_path),
    missing = NULL
`

/** One probed file of a visit folder, as a scan writes it. */
export interface ScannedFile {
  filePath: string
  fileName: string
  kind: 'video' | 'image'
  capturedAt: string | null
  fps: number | null
  frameCount: number | null
  duration: number | null
  codec: string | null
  thumbPath: string | null
}

/** The path a scan stores a file under: a row already stored under another letter case keeps its path (CR-50). */
export function storedScanPath(db: Db, filePath: string, platform: string = process.platform): string {
  const known = recordingRowByPath(db, filePath, platform) as { file_path: string } | undefined
  return known?.file_path ?? filePath
}

/**
 * A scan's write for one visit folder (T4): its patient (unless already written this scan), the visit,
 * and every probed file, in one transaction -- so a crash mid-scan leaves the folder fully recorded or not at all.
 * A visit the user filed under another patient stays there, and the folder's own patient is then not created (N5).
 * On Windows a folder spelt with another letter case is the visit already stored, under its stored path (N8).
 * Returns the patient the visit is under, and whether `patient` itself was written.
 */
export function writeScannedFolder(
  db: Db,
  patient: { id: string; name: string; alreadyWritten: boolean },
  visit: { folderPath: string; folderName: string; date: string | null; /** The source folder the scan found it in. */ sourceFolder: string | null },
  files: readonly ScannedFile[],
  platform: string = process.platform
): { patientId: string; patientWritten: boolean } {
  const upsertPatient = db.prepare('INSERT INTO patients (id, name) VALUES (?, ?) ON CONFLICT(id) DO UPDATE SET name = excluded.name')
  const upsertAssessment = db.prepare(`
    INSERT INTO assessments (patient_id, folder_path, raw_folder_name, date, source_folder)
    VALUES (?, ?, ?, ?, ?)
    ON CONFLICT(folder_path) DO UPDATE SET
      patient_id = excluded.patient_id,
      raw_folder_name = excluded.raw_folder_name,
      date = COALESCE(excluded.date, assessments.date),
      source_folder = COALESCE(excluded.source_folder, assessments.source_folder),
      missing = NULL
  `)
  const match = pathMatchSql('folder_path', platform)
  const storedVisit = db.prepare(`SELECT folder_path, patient_id, patient_by_user FROM assessments WHERE ${match.sql} ORDER BY COALESCE(patient_by_user, 0) DESC, id LIMIT 1`)
  // The empty second visit an earlier version made for the same folder in another letter case.
  const removeEmptyTwins = db.prepare(
    `DELETE FROM assessments WHERE ${match.sql} AND id <> ? AND NOT EXISTS (SELECT 1 FROM recordings WHERE assessment_id = assessments.id)`
  )
  const getAssessmentId = db.prepare('SELECT id FROM assessments WHERE folder_path = ?')
  const upsertRecording = db.prepare(UPSERT_SCANNED_RECORDING)
  return db.transaction(() => {
    const stored = storedVisit.get(...match.params(visit.folderPath)) as { folder_path: string; patient_id: string; patient_by_user: number | null } | undefined
    const folderPath = stored?.folder_path ?? visit.folderPath
    const filed = stored?.patient_by_user === 1
    const patientId = filed ? stored.patient_id : patient.id
    if (!filed && !patient.alreadyWritten) upsertPatient.run(patient.id, patient.name)
    upsertAssessment.run(patientId, folderPath, visit.folderName, visit.date, visit.sourceFolder)
    const assessmentRow = getAssessmentId.get(folderPath) as { id: number }
    for (const r of files) {
      upsertRecording.run(assessmentRow.id, r.filePath, r.fileName, r.kind, r.capturedAt, r.fps, r.frameCount, r.duration, r.codec, r.thumbPath)
    }
    removeEmptyTwins.run(...match.params(visit.folderPath), assessmentRow.id)
    return { patientId, patientWritten: !filed }
  })
}

/** The recordings the patient tree lists, as far as their files go (guide §1). */
export function treeRecordingRows<T>(db: Db): T[] {
  return db.prepare('SELECT * FROM recordings WHERE assessment_id IS NOT NULL AND missing IS NULL ORDER BY captured_at').all() as T[]
}

/**
 * Whether the patient list shows the recording stored for a path. One known only through a linked folder, of a
 * removed source, or marked missing is in the library but in no list, so a search has to offer it (N24).
 */
export function listedRecordingCheck(db: Db, sources: readonly string[], platform: string = process.platform): (path: string) => boolean {
  const match = pathMatchSql('r.file_path', platform)
  const find = db.prepare(`SELECT a.source_folder FROM recordings r JOIN assessments a ON a.id = r.assessment_id WHERE ${match.sql} AND r.missing IS NULL`)
  return (path) => (find.all(...match.params(path)) as { source_folder: string | null }[]).some((visit) => visibleAssessment(visit, sources, platform))
}

/** A file the app wrote itself, and what probing it found. */
export interface OwnFile {
  assessmentId: number | null
  filePath: string
  fileName: string
  thumbPath: string | null
}

/**
 * Records a converted file in its source's visit. A row already stored for the path, under any spelling (F10)
 * and also one marked missing, is used again and shows again.
 */
export function writeConvertedRow(
  db: Db,
  file: OwnFile & { kind: 'video' | 'image'; source: 'converted' | null; fps: number | null; frameCount: number | null; duration: number | null; codec: string | null },
  platform: string = process.platform
): void {
  const existing = recordingRowByPath(db, file.filePath, platform) as { id: number } | undefined
  if (existing) {
    db.prepare('UPDATE recordings SET assessment_id = ?, source = COALESCE(?, source), missing = NULL WHERE id = ?').run(file.assessmentId, file.source, existing.id)
    return
  }
  db.prepare(
    `INSERT INTO recordings (assessment_id, file_path, file_name, kind, source, captured_at, fps, frame_count, duration, codec, thumb_path)
     VALUES (?, ?, ?, ?, ?, NULL, ?, ?, ?, ?, ?)`
  ).run(file.assessmentId, file.filePath, file.fileName, file.kind, file.source, file.fps, file.frameCount, file.duration, file.codec, file.thumbPath)
}

/** Records a picture the app captured, using a row already stored for the path as `writeConvertedRow` does. */
export function writeCaptureRow(db: Db, file: OwnFile & { studyType: string | null; capturedAt: string }, platform: string = process.platform): void {
  const existing = recordingRowByPath(db, file.filePath, platform) as { id: number } | undefined
  if (existing) {
    db.prepare(
      `UPDATE recordings SET assessment_id = ?, file_name = ?, kind = 'image', source = 'capture', study_type = ?, captured_at = ?, thumb_path = ?,
         fps = NULL, frame_count = NULL, duration = NULL, codec = NULL, missing = NULL WHERE id = ?`
    ).run(file.assessmentId, file.fileName, file.studyType, file.capturedAt, file.thumbPath, existing.id)
    return
  }
  db.prepare(
    `INSERT INTO recordings (assessment_id, file_path, file_name, kind, study_type, source, captured_at, thumb_path)
     VALUES (?, ?, ?, 'image', ?, 'capture', ?, ?)`
  ).run(file.assessmentId, file.filePath, file.fileName, file.studyType, file.capturedAt, file.thumbPath)
}
