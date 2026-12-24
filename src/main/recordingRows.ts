import type { Db } from './dbWrap'
import { pathMatchSql } from './pathKey'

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
 * Returns the patient the visit is under, and whether `patient` itself was written.
 */
export function writeScannedFolder(
  db: Db,
  patient: { id: string; name: string; alreadyWritten: boolean },
  visit: { folderPath: string; folderName: string; date: string | null; /** The source folder the scan found it in. */ sourceFolder: string | null },
  files: readonly ScannedFile[]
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
  const filedByUser = db.prepare('SELECT patient_id FROM assessments WHERE folder_path = ? AND patient_by_user = 1')
  const getAssessmentId = db.prepare('SELECT id FROM assessments WHERE folder_path = ?')
  const upsertRecording = db.prepare(UPSERT_SCANNED_RECORDING)
  return db.transaction(() => {
    const filed = filedByUser.get(visit.folderPath) as { patient_id: string } | undefined
    const patientId = filed?.patient_id ?? patient.id
    if (!filed && !patient.alreadyWritten) upsertPatient.run(patient.id, patient.name)
    upsertAssessment.run(patientId, visit.folderPath, visit.folderName, visit.date, visit.sourceFolder)
    const assessmentRow = getAssessmentId.get(visit.folderPath) as { id: number }
    for (const r of files) {
      upsertRecording.run(assessmentRow.id, r.filePath, r.fileName, r.kind, r.capturedAt, r.fps, r.frameCount, r.duration, r.codec, r.thumbPath)
    }
    return { patientId, patientWritten: !filed }
  })
}
