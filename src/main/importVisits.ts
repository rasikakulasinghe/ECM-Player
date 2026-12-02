import { basename, dirname } from 'node:path'
import type { Db } from './dbWrap'
import { parseFolderDate, parsePatientFolder } from './nameParse'

// Electron-free visit bookkeeping for `diskImport.ts` (guide §11 Browse, guide §7
// compare picks): which visit a picked file joins, and -- for compare's borrow --
// which visit/patient an import created. Unit-tested against sql.js.

export const UNASSIGNED_PATIENT_ID = 'unassigned'
const UNASSIGNED_PATIENT_NAME = 'Unassigned imports'

/** What a folder name says about its patient (by default `nameParse.ts`'s `parsePatientFolder`). */
export type ParseFolderName = (name: string) => { patientId: string; name: string; date: string | null } | null

export interface FolderVisit {
  id: number
  /** True when this call created the visit (it wasn't in the library before). */
  createdVisit: boolean
  /** The patient this call created for the new visit, or null when the patient already existed. */
  createdPatientId: string | null
}

/**
 * The visit a picked file belongs to: its folder's existing library visit if
 * there is one; otherwise a new visit under the patient its folder name
 * describes (the same convention the library scan reads), or
 * under "Unassigned imports" when the name doesn't follow it.
 */
export function visitForFolder(db: Db, folder: string, parse: ParseFolderName = parsePatientFolder): FolderVisit {
  const existing = db.prepare('SELECT id FROM assessments WHERE folder_path = ?').get(folder) as { id: number } | undefined
  if (existing) return { id: Number(existing.id), createdVisit: false, createdPatientId: null }
  const parsed = parse(basename(folder))
  const patientId = parsed?.patientId ?? UNASSIGNED_PATIENT_ID
  let createdPatientId: string | null = null
  if (!db.prepare('SELECT 1 FROM patients WHERE id = ?').get(patientId)) {
    db.prepare('INSERT INTO patients (id, name) VALUES (?, ?)').run(patientId, parsed?.name ?? UNASSIGNED_PATIENT_NAME)
    createdPatientId = patientId
  }
  db.prepare('INSERT INTO assessments (patient_id, folder_path, raw_folder_name, date) VALUES (?, ?, ?, ?)').run(
    patientId,
    folder,
    basename(folder),
    parsed ? (parsed.date ?? parseFolderDate(basename(dirname(folder)))) : null
  )
  const row = db.prepare('SELECT id FROM assessments WHERE folder_path = ?').get(folder) as { id: number } | undefined
  if (!row) throw new Error('could not create a visit for its folder')
  return { id: Number(row.id), createdVisit: true, createdPatientId }
}

/** A recording row an import newly inserted, with the visit/patient the import created for it (null = already existed). */
export interface ImportedRow {
  recordingId: number
  createdVisitId: number | null
  createdPatientId: string | null
}

/**
 * Per-import record of new rows. A visit created earlier in the same import is
 * reported for every file that lands in it, not only the first.
 */
export function createImportedRows(): { add: (visit: FolderVisit, recordingId: number) => ImportedRow; rows: ImportedRow[] } {
  const createdVisits = new Map<number, string | null>()
  const rows: ImportedRow[] = []
  return {
    rows,
    add(visit, recordingId) {
      if (visit.createdVisit) createdVisits.set(visit.id, visit.createdPatientId)
      const createdHere = createdVisits.has(visit.id)
      const row = {
        recordingId,
        createdVisitId: createdHere ? visit.id : null,
        createdPatientId: createdHere ? (createdVisits.get(visit.id) ?? null) : null
      }
      rows.push(row)
      return row
    }
  }
}
