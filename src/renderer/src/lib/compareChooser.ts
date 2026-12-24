import type { PatientTreeNode, Recording } from '@shared/types'

/** One recording the Compare chooser can offer, with what the search box looks at (guide §7 step 3). */
export interface CompareCandidate {
  recording: Recording
  patientId: string
  patientName: string
  assessmentDate: string | null
  folderName: string
}

export type StudyFilter = 'all' | 'ECHO' | 'CATH'
export type MediaFilter = 'all' | 'image' | 'video'

export function buildCandidates(patients: readonly PatientTreeNode[]): CompareCandidate[] {
  return patients.flatMap((p) =>
    p.assessments.flatMap((a) =>
      a.recordings.map((recording) => ({ recording, patientId: p.id, patientName: p.name, assessmentDate: a.date, folderName: a.rawFolderName }))
    )
  )
}

/**
 * "Suggested": the same patient on other dates (newest first), then what was
 * opened recently -- never the recording already on the left, no repeats.
 */
export function suggestedCandidates(
  all: readonly CompareCandidate[],
  main: Recording | null,
  patientId: string | null,
  recentIds: readonly number[]
): CompareCandidate[] {
  const out: CompareCandidate[] = []
  const seen = new Set<number>(main ? [main.id] : [])
  const add = (c: CompareCandidate | undefined): void => {
    if (!c || seen.has(c.recording.id)) return
    seen.add(c.recording.id)
    out.push(c)
  }
  const mainAssessment = main?.assessmentId ?? null
  const samePatient = all
    .filter((c) => patientId !== null && c.patientId === patientId)
    // Other dates first; the same visit's other files after them.
    .sort((a, b) => {
      const otherA = a.recording.assessmentId !== mainAssessment ? 0 : 1
      const otherB = b.recording.assessmentId !== mainAssessment ? 0 : 1
      if (otherA !== otherB) return otherA - otherB
      return (b.assessmentDate ?? '').localeCompare(a.assessmentDate ?? '')
    })
  samePatient.forEach(add)
  const byId = new Map(all.map((c) => [c.recording.id, c]))
  for (const id of recentIds) add(byId.get(id))
  return out
}

/**
 * Search (names, IDs, dates, folder names, optional note text) plus the Echo/Cath and Images/Videos buttons.
 * `mask` (Hide patient names on) is applied to the file, patient and folder names and note text first, so the search
 * only finds what is shown -- typing a hidden patient's real name finds nothing (E-51).
 */
export function filterCandidates(
  list: readonly CompareCandidate[],
  query: string,
  study: StudyFilter,
  media: MediaFilter,
  mask: (text: string) => string,
  noteTextByRecordingId?: ReadonlyMap<number, string>
): CompareCandidate[] {
  const words = query.trim().toLowerCase().split(/\s+/).filter(Boolean)
  return list.filter((c) => {
    if (study !== 'all' && c.recording.studyType !== study) return false
    if (media === 'image' && c.recording.kind !== 'image') return false
    if (media === 'video' && c.recording.kind !== 'video') return false
    if (words.length === 0) return true
    const hay = [mask(c.recording.fileName), mask(c.patientName), c.patientId, c.assessmentDate ?? '', mask(c.folderName), mask(noteTextByRecordingId?.get(c.recording.id) ?? '')]
      .join(' ')
      .toLowerCase()
    return words.every((w) => hay.includes(w))
  })
}

/** Preview warnings (guide §7 step 4: "warns you about differences, such as a different frame rate"). */
export function differenceWarnings(
  main: Recording | null,
  other: Recording,
  patients?: { mainPatientId: string | null; otherPatientId: string | null }
): string[] {
  if (!main) return []
  const warnings: string[] = []
  if (patients && patients.mainPatientId && patients.otherPatientId && patients.mainPatientId !== patients.otherPatientId) {
    warnings.push('A different patient from the left side.')
  }
  if (main.kind !== other.kind && main.kind !== 'other' && other.kind !== 'other') {
    warnings.push(other.kind === 'image' ? 'This is a picture; the left side is a video.' : 'This is a video; the left side is a picture.')
  }
  if (main.kind === 'video' && other.kind === 'video' && main.fps && other.fps && Math.abs(main.fps - other.fps) >= 0.5) {
    warnings.push(`Different frame rate: ${round(other.fps)} fps here, ${round(main.fps)} fps on the left.`)
  }
  if (main.studyType && other.studyType && main.studyType !== other.studyType && main.studyType !== 'IMG' && other.studyType !== 'IMG') {
    warnings.push(`Different study type: ${other.studyType === 'ECHO' ? 'Echo' : 'Cath'} here, ${main.studyType === 'ECHO' ? 'Echo' : 'Cath'} on the left.`)
  }
  return warnings
}

function round(n: number): string {
  return Number.isInteger(n) ? String(n) : n.toFixed(1)
}

/**
 * This PC list after adding files (Browse or drop): the added recordings first, in the order given,
 * then the earlier picks -- each recording once.
 */
export function mergePcIds(prev: readonly number[], added: readonly number[]): number[] {
  return [...new Set([...added, ...prev])]
}

/** True only for drags that carry files from the OS (not text or in-app drags). */
export function isFileDrag(types: ArrayLike<string> | null | undefined): boolean {
  return !!types && Array.from(types).includes('Files')
}

/** Which of the files just added to pick, and what to say when it can't be all of them (N105). */
export function pickAdded<T extends { id: number }>(added: readonly T[], leftId: number | null): { pick: T | null; note: string | null } {
  const pick = added.find((r) => r.id !== leftId) ?? null
  return { pick, note: added.some((r) => r.id === leftId) ? 'That file is already open on the left side.' : null }
}

/** Why the list is empty (N105): never "nothing" while it is still being read, or could not be. Null: say nothing. */
export function emptyListText(s: { searching: boolean; foldersBusy: boolean; section: string; loading: boolean; filteredOut: boolean }): string | null {
  if (s.searching) return s.foldersBusy ? 'Still looking in your folders…' : 'Nothing matches.'
  if (s.loading) return 'Loading…'
  if (s.filteredOut) return 'The buttons above hide the files here. Choose All to see them.'
  if (s.section === 'pc') return null
  return s.section === 'suggested' ? 'No suggestions yet — try Patients or the search box.' : 'Nothing here.'
}
