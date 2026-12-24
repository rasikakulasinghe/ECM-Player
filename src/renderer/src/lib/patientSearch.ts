import type { PatientTreeNode } from '@shared/types'

// Guide §2 Find a patient: the Search panel's list, as a pure function so it can be tested.

/**
 * The patients the Search panel lists (M7, M8). With `source` set, each patient keeps only the
 * visits found in that source folder, and a patient with none is left out. A non-empty `query`
 * (case ignored) then keeps the patients whose name, ID, a visit date or a visit folder name holds
 * it. `shownFolderName` is applied to each folder name before matching, so while patient names are
 * hidden a folder name can't find a patient by the name it holds. With `onlyId` set, just that patient is
 * listed, whatever the query: two can share a name, and a name can be part of another (N119).
 */
export function filterPatients(
  patients: readonly PatientTreeNode[],
  query: string,
  source: string | null,
  shownFolderName: (folderName: string) => string,
  onlyId: string | null = null
): PatientTreeNode[] {
  const inSource: PatientTreeNode[] =
    source === null
      ? [...patients]
      : patients.flatMap((patient) => {
          const assessments = patient.assessments.filter((a) => a.sourceFolder === source)
          return assessments.length > 0 ? [{ ...patient, assessments }] : []
        })
  // One who left the list meanwhile is looked for by the text in the box again.
  if (onlyId !== null && patients.some((p) => p.id === onlyId)) return inSource.filter((p) => p.id === onlyId)
  const q = query.trim().toLowerCase()
  if (!q) return inSource
  const has = (text: string | null): boolean => !!text && text.toLowerCase().includes(q)
  return inSource.filter(
    (patient) =>
      has(patient.name) ||
      has(patient.id) ||
      patient.assessments.some((a) => has(a.date) || has(shownFolderName(a.rawFolderName)))
  )
}

/** The source filter in effect: none with fewer than two sources, or when the chosen one was removed. */
export function effectiveSourceFilter(chosen: string | null, sources: readonly string[]): string | null {
  return sources.length >= 2 && chosen !== null && sources.includes(chosen) ? chosen : null
}

/** The last part of a folder path, for a source's row label (`D:\Echo\` → `Echo`, `D:\` → `D:`). */
export function folderLabel(path: string): string {
  const parts = path.split(/[\\/]+/).filter((p) => p.length > 0)
  return parts[parts.length - 1] ?? path
}

/** The line shown when a scan could not read some source folders (M5). */
export function unreadableSourcesMessage(sources: readonly string[]): string {
  const names = sources.map((source) => `"${source}"`).join(', ')
  return sources.length === 1
    ? `Could not read the source folder ${names} (is the drive plugged in?).`
    : `Could not read the source folders ${names} (are the drives plugged in?).`
}

interface SearchState {
  query: string
  onlyPatientId: string | null
}

/** Typing, or clearing the box, searches by text. */
export const searchTyped = (query: string): SearchState => ({ query, onlyPatientId: null })

/** Opening one patient lists just them, from whichever source (N119). */
export const searchOpened = (patient: { id: string; name: string }): SearchState & { sourceFilter: null } => ({ query: patient.name, onlyPatientId: patient.id, sourceFilter: null })
