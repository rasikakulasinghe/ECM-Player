// Electron-free naming rules for an import's local patient ids and folders (BUG-REVIEW A-12/E-26, A-13/E-27).
import type { Db } from './dbWrap'
import { safeFolderName } from './packagePaths'

/**
 * The local patient id for an exported patient. A package exported with names hidden numbers its
 * patients P01, P02... in every export, so those ids are namespaced by the export: P01 of one
 * package is never mistaken for P01 of another. Re-importing the same package gives the same id.
 */
export function localPatientIdFor(manifest: { exportId: string; hidePatientNames: boolean }, exportedId: string): string {
  return manifest.hidePatientNames ? `${manifest.exportId.slice(0, 8)}-${exportedId}` : exportedId
}

/**
 * One assessment folder name per exported patient id. Two patients with the same name get
 * "Name", "Name (2)"... in package order (case-insensitive, as on Windows), so they never share a folder.
 */
export function assessmentFolderNames(patients: readonly { id: string; name: string }[]): Map<string, string> {
  const taken = new Set<string>()
  const out = new Map<string, string>()
  for (const p of patients) {
    const base = safeFolderName(p.name)
    let candidate = base
    for (let n = 2; taken.has(candidate.toLowerCase()); n++) candidate = `${base} (${n})`
    taken.add(candidate.toLowerCase())
    out.set(p.id, candidate)
  }
  return out
}

/** `desiredId`, or the first free `desiredId-2`, `-3`… (a numeric suffix never runs out like a letter would). */
export function uniquePatientId(db: Db, desiredId: string): string {
  const exists = (id: string): boolean => !!db.prepare('SELECT 1 FROM patients WHERE id = ?').get(id)
  if (!exists(desiredId)) return desiredId
  let n = 2
  while (exists(`${desiredId}-${n}`)) n++
  return `${desiredId}-${n}`
}

/**
 * The local patient an imported patient lands on (T3). A re-import of the same package finds its folder
 * already owned by the patient the earlier import chose (merged, kept separate or new) and reuses it, so it
 * never mints another `-n` id (E-27). Otherwise: a new id when the user chose to keep a clashing patient
 * separate, the id itself when it is free, or the existing patient on a merge. Writes the patient row when
 * it creates one; `created` says so.
 */
export function resolveImportedPatient(
  db: Db,
  args: { desiredId: string; name: string; resolution: 'merge' | 'keep-separate' | undefined; assessmentFolder: string }
): { localPatientId: string; created: boolean } {
  const { desiredId, name, resolution, assessmentFolder } = args
  const earlier = db.prepare('SELECT patient_id FROM assessments WHERE folder_path = ?').get(assessmentFolder) as { patient_id: string } | undefined
  if (earlier) return { localPatientId: earlier.patient_id, created: false }
  const localExists = !!db.prepare('SELECT 1 FROM patients WHERE id = ?').get(desiredId)
  if (localExists && resolution === 'keep-separate') {
    const localPatientId = uniquePatientId(db, desiredId)
    db.prepare('INSERT INTO patients (id, name) VALUES (?, ?)').run(localPatientId, name)
    return { localPatientId, created: true }
  }
  if (!localExists) {
    db.prepare('INSERT INTO patients (id, name) VALUES (?, ?)').run(desiredId, name)
    return { localPatientId: desiredId, created: true }
  }
  // Merge: reuse the existing local patient as-is.
  return { localPatientId: desiredId, created: false }
}
