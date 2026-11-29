import { basename, dirname, extname } from 'node:path'
import { getDb } from './db'
import { classify } from './mediaTypes'
import { getRecordingById, getRecordingByPath, insertRecordingForAssessment } from './recordings'
import { parseName } from './scan'
import type { Recording } from '@shared/types'

export const UNASSIGNED_PATIENT_ID = 'unassigned'
const UNASSIGNED_PATIENT_NAME = 'Unassigned imports'

/**
 * The visit a picked file belongs to: its folder's existing library visit if
 * there is one; otherwise a new visit under the patient its folder name
 * describes (the same ID-name-date convention the library scan reads), or
 * under "Unassigned imports" when the name doesn't follow it.
 */
function visitForFolder(folder: string): number {
  const db = getDb()
  const existing = db.prepare('SELECT id FROM assessments WHERE folder_path = ?').get(folder) as { id: number } | undefined
  if (existing) return existing.id
  const parsed = parseName(basename(folder))
  const patientId = parsed?.patientId ?? UNASSIGNED_PATIENT_ID
  if (!db.prepare('SELECT 1 FROM patients WHERE id = ?').get(patientId)) {
    db.prepare('INSERT INTO patients (id, name) VALUES (?, ?)').run(patientId, parsed?.name ?? UNASSIGNED_PATIENT_NAME)
  }
  db.prepare('INSERT INTO assessments (patient_id, folder_path, raw_folder_name, date) VALUES (?, ?, ?, ?)').run(
    patientId,
    folder,
    basename(folder),
    parsed?.date ?? null
  )
  const row = db.prepare('SELECT id FROM assessments WHERE folder_path = ?').get(folder) as { id: number } | undefined
  if (!row) throw new Error('could not create a visit for its folder')
  return row.id
}

/**
 * Guide §11 "Files that are not in the app yet": the picked files join the
 * library -- staying where they are on disk -- and are returned so the caller
 * can add them to a playlist. A file already known to the app is reused; if it
 * was only known through a linked folder (no visit), it's attached to its
 * folder's visit so it appears under a patient. DICOM files can't be played
 * directly, so they're reported with a pointer to the Converter.
 */
export async function importFilesIntoLibrary(paths: readonly string[]): Promise<{ recordings: Recording[]; skipped: string[] }> {
  const db = getDb()
  const recordings: Recording[] = []
  const skipped: string[] = []
  for (const filePath of paths) {
    const name = basename(filePath)
    try {
      const existing = getRecordingByPath(filePath)
      if (existing) {
        if (existing.assessmentId === null) {
          db.prepare('UPDATE recordings SET assessment_id = ? WHERE id = ? AND assessment_id IS NULL').run(visitForFolder(dirname(filePath)), existing.id)
          recordings.push(getRecordingById(existing.id) ?? existing)
        } else {
          recordings.push(existing)
        }
        continue
      }
      const ext = extname(filePath).toLowerCase()
      const kind = classify(ext)
      if (kind === 'other') {
        skipped.push(
          ext === '.dcm'
            ? `${name}: DICOM files need converting first (Converter tab)`
            : `${name}: unrecognised file type (if this is a DICOM file, convert it in the Converter tab first)`
        )
        continue
      }
      recordings.push(await insertRecordingForAssessment(visitForFolder(dirname(filePath)), filePath, name, kind))
    } catch {
      skipped.push(`${name}: could not read this file`)
    }
  }
  return { recordings, skipped }
}
