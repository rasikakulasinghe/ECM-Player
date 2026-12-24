import { UNASSIGNED_PATIENT_ID } from './importVisits'
import type { Db } from './dbWrap'
import { localPatientIdFor, resolveImportedPatient, type LocalPatient } from './importIds'

// Electron-free: which patients and visits an import writes (guide §15). Runs inside the import's transaction.

const UNLINKED_PATIENT_ID = 'unlinked'

export interface FileToPlace {
  destPath: string
  /** The exported patient id, or null for "Unlinked files". */
  importedPatientId: string | null
  /** A copy that is in the library already is used. */
  reusedEarlierCopy?: boolean
}

export interface PatientsToFile {
  manifest: { exportId: string; hidePatientNames: boolean }
  patients: readonly { id: string; name: string }[]
  files: readonly FileToPlace[]
  /** Exported ids of patients that have a bookmark in the package. */
  bookmarked: ReadonlySet<string>
  resolutions: Record<string, 'merge' | 'keep-separate'>
  /** `settledPatients()` for this export. */
  settled: (visitFolder: string) => LocalPatient | null
  /** Each patient's visit folder, by exported id, and the folder for files of no patient. */
  folders: ReadonlyMap<string, string>
  unlinkedFolder: string
  visitName: string
  makeFolder: (path: string) => void
}

/** The visit a reused copy is in already, where it stays; null when it needs one. */
export function visitOfReusedCopy(db: Db, file: FileToPlace): { visitId: number; patientId: string } | null {
  if (!file.reusedEarlierCopy) return null
  const row = db.prepare('SELECT a.id, a.patient_id FROM recordings r JOIN assessments a ON a.id = r.assessment_id WHERE r.file_path = ?').get(file.destPath) as
    | { id: number; patient_id: string }
    | undefined
  return row ? { visitId: Number(row.id), patientId: row.patient_id } : null
}

/** The patient most of these copies are under, the first of equals; the shared collecting patients don't count. */
export function mainOwner(patientIds: readonly string[]): string | null {
  const counts = new Map<string, number>()
  for (const id of patientIds) if (id !== UNLINKED_PATIENT_ID && id !== UNASSIGNED_PATIENT_ID) counts.set(id, (counts.get(id) ?? 0) + 1)
  return [...counts].sort((a, b) => b[1] - a[1])[0]?.[0] ?? null
}

/**
 * Writes the patients and visits that something in the package needs: a file that isn't in a visit yet, or a
 * patient bookmark. A second export of a set that is already here therefore adds none (N10).
 * The patient is, in this order: the one an earlier import settled (ND8); the one that already has this
 * patient's files; the answer given in the window; else the exported id itself.
 */
export function filePatients(db: Db, args: PatientsToFile): { patientIds: Map<string, string>; visitIds: Map<string, number>; unlinkedVisitId: number | null; created: number } {
  const patientIds = new Map<string, string>()
  const visitIds = new Map<string, number>()
  let created = 0
  const known = new Set(args.patients.map((p) => p.id))
  const placed = args.files.map((file) => ({ file, at: visitOfReusedCopy(db, file) }))

  const visitIn = (patientId: string, folder: string): number => {
    args.makeFolder(folder)
    db.prepare(
      `INSERT INTO assessments (patient_id, folder_path, raw_folder_name, date) VALUES (?, ?, ?, NULL)
       ON CONFLICT(folder_path) DO NOTHING`
    ).run(patientId, folder, args.visitName)
    return Number((db.prepare('SELECT id FROM assessments WHERE folder_path = ?').get(folder) as { id: number }).id)
  }

  for (const p of args.patients) {
    const mine = placed.filter(({ file }) => file.importedPatientId === p.id)
    const needsVisit = mine.some(({ at }) => at === null)
    if (!needsVisit && !args.bookmarked.has(p.id)) continue
    const folder = args.folders.get(p.id)
    if (folder === undefined) throw new Error('A patient of the package has no folder.')
    const here = args.settled(folder)?.id ?? mainOwner(mine.flatMap(({ at }) => (at ? [at.patientId] : []))) ?? undefined
    if (here !== undefined) {
      patientIds.set(p.id, here)
    } else {
      const resolved = resolveImportedPatient(db, { desiredId: localPatientIdFor(args.manifest, p.id), name: p.name, resolution: args.resolutions[p.id] })
      if (resolved.created) created++
      patientIds.set(p.id, resolved.localPatientId)
    }
    // A patient settled just now gets its visit even without a file: that is where the next import finds the decision.
    if (needsVisit || here === undefined) visitIds.set(p.id, visitIn(patientIds.get(p.id)!, folder))
  }

  // F14: the "Unlinked files" patient and visit only when some file matches no imported patient.
  let unlinkedVisitId: number | null = null
  if (placed.some(({ file, at }) => at === null && (file.importedPatientId === null || !known.has(file.importedPatientId)))) {
    db.prepare("INSERT INTO patients (id, name) VALUES (?, 'Unlinked files') ON CONFLICT(id) DO NOTHING").run(UNLINKED_PATIENT_ID)
    unlinkedVisitId = visitIn(UNLINKED_PATIENT_ID, args.unlinkedFolder)
  }
  return { patientIds, visitIds, unlinkedVisitId, created }
}
