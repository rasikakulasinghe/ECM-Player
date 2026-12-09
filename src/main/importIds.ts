// Electron-free naming rules for an import's local patient ids and folders (BUG-REVIEW A-12/E-26, A-13/E-27).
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
