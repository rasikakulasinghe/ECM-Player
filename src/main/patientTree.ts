import type { OtherFile, PatientTreeNode, Recording } from '@shared/types'

// Electron-free parts of library:getPatientTree (T18).

export interface TreeAssessmentRow {
  id: number
  patient_id: string
  folder_path: string
  raw_folder_name: string
  date: string | null
  source_folder: string | null
  /** Set while its folder is gone from the source (missingFiles.ts). */
  missing: string | null
}

/**
 * The patient tree from three flat reads (A-38): patients in their order, each with its visits in
 * theirs, each visit with its recordings (in theirs) and its other files.
 *
 * `visible` leaves out the visits of a removed source folder (M3) and those whose folder is gone. A patient who had visits but has
 * none left is left out too; a patient who never had a visit is still listed, as before.
 */
export function assemblePatientTree(
  patients: readonly { id: string; name: string }[],
  allAssessments: readonly TreeAssessmentRow[],
  recordings: readonly { assessmentId: number; recording: Recording }[],
  otherFiles: ReadonlyMap<string, OtherFile[]>,
  bookmarked: ReadonlySet<string>,
  visible: (row: TreeAssessmentRow) => boolean = () => true
): PatientTreeNode[] {
  const hiddenOnly = new Set<string>()
  const withVisible = new Set<string>()
  const assessments = allAssessments.filter((row) => {
    const shown = visible(row)
    if (shown) withVisible.add(row.patient_id)
    else hiddenOnly.add(row.patient_id)
    return shown
  })
  for (const id of withVisible) hiddenOnly.delete(id)
  const recordingsByAssessment = new Map<number, Recording[]>()
  for (const { assessmentId, recording } of recordings) {
    const list = recordingsByAssessment.get(assessmentId)
    if (list) list.push(recording)
    else recordingsByAssessment.set(assessmentId, [recording])
  }
  const assessmentsByPatient = new Map<string, TreeAssessmentRow[]>()
  for (const row of assessments) {
    const list = assessmentsByPatient.get(row.patient_id)
    if (list) list.push(row)
    else assessmentsByPatient.set(row.patient_id, [row])
  }
  return patients.filter((patient) => !hiddenOnly.has(patient.id)).map((patient) => ({
    id: patient.id,
    name: patient.name,
    assessments: (assessmentsByPatient.get(patient.id) ?? []).map((assessment) => ({
      id: assessment.id,
      patientId: assessment.patient_id,
      folderPath: assessment.folder_path,
      rawFolderName: assessment.raw_folder_name,
      date: assessment.date,
      sourceFolder: assessment.source_folder,
      recordings: recordingsByAssessment.get(assessment.id) ?? [],
      otherFiles: otherFiles.get(assessment.folder_path) ?? []
    })),
    bookmarked: bookmarked.has(patient.id)
  }))
}

/**
 * A folder's listing, read again only when the folder's modified time changed (A-38). A folder that
 * can't be read lists nothing and is forgotten: the next call tries again (N69).
 */
export function createMtimeCache<T>(mtimeOf: (folder: string) => Promise<number>, list: (folder: string) => Promise<T[]>): (folder: string) => Promise<T[]> {
  const cache = new Map<string, { mtimeMs: number; files: T[] }>()
  return async (folder) => {
    let mtimeMs: number
    try {
      mtimeMs = await mtimeOf(folder)
    } catch {
      cache.delete(folder)
      return []
    }
    const cached = cache.get(folder)
    if (cached && cached.mtimeMs === mtimeMs) return cached.files
    try {
      const files = await list(folder)
      cache.set(folder, { mtimeMs, files })
      return files
    } catch {
      cache.delete(folder)
      return []
    }
  }
}
