import type { PatientTreeNode, Recording } from '@shared/types'

// A bookmarked or noted recording that is only in a linked folder is not in the patient tree, so it is
// looked up by id (A-32, N121) -- once (CR-15), until missing files go or come back (N123).

/** The ids that are neither in the tree nor already looked up, each once. */
export function idsToLookUp(ids: readonly number[], patients: readonly PatientTreeNode[], lookedUp: ReadonlySet<number>): number[] {
  const inTree = new Set<number>()
  for (const p of patients) for (const a of p.assessments) for (const r of a.recordings) inTree.add(r.id)
  return [...new Set(ids)].filter((id) => !inTree.has(id) && !lookedUp.has(id))
}

/**
 * Looks the ids up, remembering them in `lookedUp`, and answers once for all of them (each answer redraws the
 * lists). "Not in the library" (null) stays remembered; a failed request is forgotten, so it is tried again the
 * next time the ids or the tree change.
 */
export async function lookUpRecordings(
  ids: readonly number[],
  lookedUp: Set<number>,
  get: (recordingId: number) => Promise<Recording | null>
): Promise<Map<number, Recording | null>> {
  const answers = new Map<number, Recording | null>()
  for (const id of ids) lookedUp.add(id)
  await Promise.all(
    ids.map((id) =>
      get(id).then(
        (recording) => void answers.set(id, recording),
        () => void lookedUp.delete(id)
      )
    )
  )
  return answers
}

/** `known` with the answers in it; `known` itself when they change nothing. */
export function withAnswers(known: ReadonlyMap<number, Recording>, answers: ReadonlyMap<number, Recording | null>): ReadonlyMap<number, Recording> {
  const next = new Map(known)
  let changed = false
  for (const [id, recording] of answers) {
    if (JSON.stringify(known.get(id) ?? null) === JSON.stringify(recording)) continue
    changed = true
    if (recording) next.set(id, recording)
    else next.delete(id)
  }
  return changed ? next : known
}
