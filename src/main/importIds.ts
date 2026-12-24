// Electron-free naming rules for an import's local patient ids and folders (BUG-REVIEW A-12/E-26, A-13/E-27).
import type { PatientConflict, SettledPatient } from '@shared/types'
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

export interface LocalPatient {
  id: string
  name: string
}

/**
 * Finds the patient an earlier import of this export put a package patient's files under (ND8, N11), by the
 * patient's visit folder. Those folders are `<any folder>/<export id>/<name>`: the very folder wins, else the
 * first with that name, so a decision is found whichever "Copy files to" folder is used now.
 */
export function settledPatients(db: Db, exportId: string): (visitFolder: string) => LocalPatient | null {
  const rows = (
    db
      .prepare("SELECT a.folder_path, p.id, p.name FROM assessments a JOIN patients p ON p.id = a.patient_id WHERE a.folder_path LIKE '%' || ? || '%' ORDER BY a.id")
      .all(exportId) as { folder_path: string; id: string; name: string }[]
  ).map((row) => ({ parts: folderParts(row.folder_path), patient: { id: row.id, name: row.name } }))
  return (visitFolder) => {
    const wanted = folderParts(visitFolder)
    const exact = rows.find((r) => r.parts.join('/') === wanted.join('/'))
    const sameName = rows.find((r) => r.parts.at(-2) === exportId.toLowerCase() && r.parts.at(-1) === wanted.at(-1))
    return (exact ?? sameName)?.patient ?? null
  }
}

const folderParts = (path: string): string[] => path.toLowerCase().split(/[\\/]+/).filter(Boolean)

/**
 * What to ask about the package's patients: an id used here with another name -- unless it is settled, which
 * is then only told: by an earlier import of this package (ND8, N11), or because `ownerOf` finds the
 * patient's files here already, under one of the local patients (N10).
 */
export async function patientQuestions(
  db: Db,
  manifest: { exportId: string; hidePatientNames: boolean },
  patients: readonly { id: string; name: string }[],
  visitFolders: ReadonlyMap<string, string>,
  ownerOf: (importedId: string) => Promise<string | null>
): Promise<{ patientConflicts: PatientConflict[]; settledPatients: SettledPatient[] }> {
  const settled = settledPatients(db, manifest.exportId)
  const nameOf = (id: string): string | undefined => (db.prepare('SELECT name FROM patients WHERE id = ?').get(id) as { name: string } | undefined)?.name
  const patientConflicts: PatientConflict[] = []
  const told: SettledPatient[] = []
  for (const p of patients) {
    const desiredId = localPatientIdFor(manifest, p.id)
    const localName = nameOf(desiredId)
    const clash = localName !== undefined && localName !== p.name
    const earlier = settled(visitFolders.get(p.id) ?? '')
    if (earlier) {
      if (clash || earlier.id !== desiredId) told.push({ importedId: p.id, localId: earlier.id, localName: earlier.name })
      continue
    }
    if (!clash) continue
    const owner = await ownerOf(p.id)
    const ownerName = owner === null ? undefined : nameOf(owner)
    if (owner !== null && ownerName !== undefined) told.push({ importedId: p.id, localId: owner, localName: ownerName })
    else patientConflicts.push({ importedId: p.id, importedName: p.name, localName })
  }
  return { patientConflicts, settledPatients: told }
}

/**
 * The local patient an imported patient lands on (T3): a new id when the user chose to keep a clashing
 * patient separate, the id itself when it is free, or the existing patient on a merge. A clash nobody was
 * asked about is kept separate: two people must never be joined by default. Writes the patient
 * row when it creates one; `created` says so. A patient settled earlier never gets here (`filePatients`),
 * so importing again never mints another `-n` id (E-27).
 */
export function resolveImportedPatient(
  db: Db,
  args: { desiredId: string; name: string; resolution: 'merge' | 'keep-separate' | undefined }
): { localPatientId: string; created: boolean } {
  const { desiredId, name, resolution } = args
  const local = db.prepare('SELECT name FROM patients WHERE id = ?').get(desiredId) as { name: string } | undefined
  const localExists = local !== undefined
  if (localExists && (resolution === 'keep-separate' || (resolution === undefined && local.name !== name))) {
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
