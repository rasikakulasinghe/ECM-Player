import type { PlaylistItemNode, Recording } from './types'

/**
 * Guide §14 "2 · Contents": drops unticked items -- and everything inside an
 * unticked group or linked folder -- from a playlist tree before export.
 */
export function pruneExcluded(items: readonly PlaylistItemNode[], excluded: ReadonlySet<number>): PlaylistItemNode[] {
  return items.filter((item) => !excluded.has(item.id)).map((item) => ({ ...item, children: pruneExcluded(item.children, excluded) }))
}

/** One playlist's files as the export copies them: each recording once per playlist, split by whether it's on disk. */
export interface PlaylistCopyPlan {
  present: Recording[]
  missing: Recording[]
  /** Recording items whose recording is no longer in the library (F43): nothing to copy or name, but counted. */
  unavailable: number
}

function recordingsOf(items: readonly PlaylistItemNode[]): (Recording | null)[] {
  return items.flatMap((item) => (item.kind === 'recording' ? [item.recording] : recordingsOf(item.children)))
}

/**
 * Guide §14: "A file in two playlists is copied into each playlist's folder" -- so recordings are
 * de-duplicated within a playlist, never across playlists. A file missing from disk is left out
 * of the package entirely (A-42, E-39) and listed as missing instead.
 */
export function exportCopyPlan(playlists: readonly (readonly PlaylistItemNode[])[], exists: (recording: Recording) => boolean): PlaylistCopyPlan[] {
  return playlists.map((items) => {
    const seen = new Set<number>()
    const plan: PlaylistCopyPlan = { present: [], missing: [], unavailable: 0 }
    for (const recording of recordingsOf(items)) {
      if (!recording) {
        plan.unavailable++
        continue
      }
      if (seen.has(recording.id)) continue
      seen.add(recording.id)
      ;(exists(recording) ? plan.present : plan.missing).push(recording)
    }
    return plan
  })
}

/** Bytes the export copies for `plans` (each present file once per playlist, E-37), before any headroom. */
export function neededBytes(plans: readonly PlaylistCopyPlan[], sizeOf: (recording: Recording) => number): number {
  return plans.reduce((sum, plan) => sum + plan.present.reduce((s, r) => s + sizeOf(r), 0), 0)
}

/** False when every ticked file is missing from disk -- the export then refuses before creating a folder. */
export function hasFilesToCopy(plans: readonly PlaylistCopyPlan[]): boolean {
  return plans.some((plan) => plan.present.length > 0)
}

/**
 * Runs `work`; if it fails, runs `undo` and rethrows the original error -- so a failed export never
 * leaves a half-written folder behind (E-38). If `undo` fails too, the error says the partly written
 * folder is still there (original error kept as `cause`).
 */
export async function runOrUndo<T>(work: () => Promise<T>, undo: () => Promise<void>): Promise<T> {
  try {
    return await work()
  } catch (err) {
    try {
      await undo()
    } catch {
      const message = err instanceof Error ? err.message : String(err)
      throw new Error(`${message} The partly written export folder could not be removed; delete it by hand.`, { cause: err })
    }
    throw err
  }
}

/** A patient in the package: `realId` is the library id, `id` the exported one (the P01 label with names hidden). */
export interface ExportedPatient {
  realId: string
  id: string
  name: string
}

/**
 * patients.json and the patient-bookmark entries of bookmarks.json, built from one id mapping so every
 * `patientId` names a patient in patients.json (Import refuses the package otherwise). Bookmarks of
 * patients not in the package are dropped; `maskNote` hides patient names in notes when names are hidden.
 */
export function exportPatientRecords(
  patients: readonly ExportedPatient[],
  patientMarks: readonly { refId: string; note: string }[],
  maskNote: (note: string) => string = (note) => note
): { patientsOut: { id: string; name: string }[]; patientBookmarks: { patientId: string; note: string }[] } {
  const exportedId = new Map(patients.map((p) => [p.realId, p.id]))
  return {
    patientsOut: patients.map((p) => ({ id: p.id, name: p.name })),
    patientBookmarks: patientMarks.flatMap((m) => {
      const patientId = exportedId.get(m.refId)
      return patientId === undefined ? [] : [{ patientId, note: maskNote(m.note) }]
    })
  }
}

/**
 * F19: text labels in a saved drawing can hold a patient name. With Hide patient names on,
 * every text shape's words go through `maskText`. Unreadable JSON is replaced by no shapes
 * rather than copied verbatim (fails closed).
 */
export function maskShapesJson(shapesJson: string, maskText: (text: string) => string): string {
  let parsed: unknown
  try {
    parsed = JSON.parse(shapesJson)
  } catch {
    return '[]'
  }
  if (!Array.isArray(parsed)) return '[]'
  const masked = parsed.map((shape: unknown) => {
    if (shape && typeof shape === 'object' && (shape as { kind?: unknown }).kind === 'text') {
      const text = (shape as { text?: unknown }).text
      return { ...(shape as object), text: typeof text === 'string' ? maskText(text) : '' }
    }
    return shape
  })
  return JSON.stringify(masked)
}

/**
 * Notes and bookmarks fanned out to every copy of their recording (T13): each copy is its own recording
 * on the other computer, so each gets the text -- masked with `maskText` when names are hidden.
 */
export function perCopyEntries<R>(
  rows: readonly R[],
  recordingIdOf: (row: R) => number,
  noteOf: (row: R) => string,
  copiesByRecordingId: ReadonlyMap<number, readonly string[]>,
  maskText: ((text: string) => string) | null
): { row: R; mediaPath: string; note: string }[] {
  return rows.flatMap((row) =>
    (copiesByRecordingId.get(recordingIdOf(row)) ?? []).map((mediaPath) => ({ row, mediaPath, note: maskText ? maskText(noteOf(row)) : noteOf(row) }))
  )
}

/** summary.txt's lines about files left out for one reason (named as the caller masks them), or none. */
export function leftOutLines(reason: string, names: readonly string[]): string[] {
  return names.length === 0 ? [] : [`Left out (${reason}): ${names.length}`, ...names.map((name) => `  - ${name}`), '']
}
