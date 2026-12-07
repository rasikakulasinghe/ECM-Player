import type { Mark, PatientTreeNode, Recording } from '@shared/types'

// A bookmarked recording that is only in a linked folder is not in the patient tree, so it is looked
// up by id (A-32) -- once (CR-15).

/** The file-bookmark ids that are neither in the tree nor already looked up. */
export function idsToLookUp(marks: readonly Mark[], patients: readonly PatientTreeNode[], lookedUp: ReadonlySet<string>): string[] {
  const inTree = new Set<string>()
  for (const p of patients) for (const a of p.assessments) for (const r of a.recordings) inTree.add(String(r.id))
  return [...new Set(marks.filter((m) => m.kind === 'file' && !inTree.has(m.refId) && !lookedUp.has(m.refId)).map((m) => m.refId))]
}

/**
 * Looks each id up, remembering it in `lookedUp`. "Not in the library" (null) stays remembered; a
 * failed request is forgotten, so it is tried again the next time the bookmarks or the tree change.
 */
export function lookUpRecordings(
  ids: readonly string[],
  lookedUp: Set<string>,
  get: (recordingId: number) => Promise<Recording | null>,
  onFound: (id: string, recording: Recording) => void
): void {
  for (const id of ids) {
    lookedUp.add(id)
    void get(Number(id)).then(
      (recording) => {
        if (recording) onFound(id, recording)
      },
      () => void lookedUp.delete(id)
    )
  }
}
