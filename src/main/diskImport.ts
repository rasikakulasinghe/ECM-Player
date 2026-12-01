import { basename, dirname, extname } from 'node:path'
import { getDb } from './db'
import { createImportedRows, visitForFolder, type FolderVisit, type ImportedRow } from './importVisits'
import { classify } from './mediaTypes'
import { getRecordingById, getRecordingByPath, insertRecordingForAssessment } from './recordings'
import { parseName } from './scan'
import type { Recording } from '@shared/types'

export { UNASSIGNED_PATIENT_ID, type ImportedRow } from './importVisits'

function visitFor(folder: string): FolderVisit {
  return visitForFolder(getDb(), folder, parseName)
}

/**
 * Guide §11 "Files that are not in the app yet": the picked files join the
 * library -- staying where they are on disk -- and are returned so the caller
 * can add them to a playlist. A file already known to the app is reused; if it
 * was only known through a linked folder (no visit), it's attached to its
 * folder's visit so it appears under a patient. DICOM files can't be played
 * directly, so they're reported with a pointer to the Converter.
 */
export async function importFilesIntoLibrary(
  paths: readonly string[]
): Promise<{ recordings: Recording[]; skipped: string[]; added: ImportedRow[] }> {
  const db = getDb()
  const recordings: Recording[] = []
  const skipped: string[] = []
  // Only rows inserted by this call (a file already in the library is never "added").
  const added = createImportedRows()
  for (const filePath of paths) {
    const name = basename(filePath)
    try {
      const existing = getRecordingByPath(filePath)
      if (existing) {
        if (existing.assessmentId === null) {
          db.prepare('UPDATE recordings SET assessment_id = ? WHERE id = ? AND assessment_id IS NULL').run(visitFor(dirname(filePath)).id, existing.id)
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
      const visit = visitFor(dirname(filePath))
      const recording = await insertRecordingForAssessment(visit.id, filePath, name, kind)
      recordings.push(recording)
      added.add(visit, recording.id)
    } catch {
      skipped.push(`${name}: could not read this file`)
    }
  }
  return { recordings, skipped, added: added.rows }
}
