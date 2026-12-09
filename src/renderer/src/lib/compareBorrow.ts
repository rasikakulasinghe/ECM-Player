import type { FolderHit } from '@shared/types'
import type { MediaFilter, StudyFilter } from './compareChooser'

export interface CompareClosePlan {
  /** Borrowed files that were shown on the right: ask "add to a patient?". */
  prompt: number[]
  /** Borrowed files never shown (or no longer wanted): released without asking. */
  release: number[]
  /** Borrowed files now on the left (Swap, or opened as the main recording): kept without asking. */
  keepSilently: number[]
}

/**
 * Guide §7: what closing compare does with each borrowed file. The one on the
 * left is the main recording now, so it's kept; the ones shown on the right
 * are asked about; the rest are released silently.
 */
export function planCompareClose({
  borrowed,
  shown,
  leftId
}: {
  borrowed: readonly number[]
  shown: readonly number[]
  leftId: number | null
}): CompareClosePlan {
  const shownSet = new Set(shown)
  const plan: CompareClosePlan = { prompt: [], release: [], keepSilently: [] }
  for (const id of new Set(borrowed)) {
    if (id === leftId) plan.keepSilently.push(id)
    else if (shownSet.has(id)) plan.prompt.push(id)
    else plan.release.push(id)
  }
  return plan
}

/**
 * Folder-search hits the chooser may show (guide §7 "Choose folders…"). Hide
 * patient names masks the relative path before matching, so a hidden name finds
 * nothing (as E-51 for library results); Images/Videos applies; Echo/Cath hides
 * them all, since a file outside the library has no known study type.
 */
export function filterFolderHits(
  hits: readonly FolderHit[],
  query: string,
  media: MediaFilter,
  study: StudyFilter,
  mask: (text: string) => string = (text) => text
): FolderHit[] {
  if (study !== 'all') return []
  const words = query.trim().toLowerCase().split(/\s+/).filter(Boolean)
  if (words.length === 0) return []
  return hits.filter((h) => {
    if (media !== 'all' && h.kind !== media) return false
    const hay = mask(h.relPath).toLowerCase()
    return words.every((w) => hay.includes(w))
  })
}

/** The right side's shown list after `recordingId` is put there (each id once, in first-shown order). */
export function markShown(shownIds: readonly number[], recordingId: number): number[] {
  return shownIds.includes(recordingId) ? [...shownIds] : [...shownIds, recordingId]
}

export interface KeepPromptItem {
  recordingId: number
  /** False when its folder visit pre-existed: it can't be filed under another patient. */
  visitCreated: boolean
}

export interface KeepDecision {
  add: { recordingId: number; patientId: string | null }[]
  playlistId: number | null
}

/**
 * The keep dialog's answer split into calls: `null` ("Don't add", Esc, backdrop)
 * declines every file; a file not in `add` (unticked) is declined too; a kept
 * file whose visit pre-existed is never moved (its patient is forced to null).
 */
export function partitionKeepDecision(
  items: readonly KeepPromptItem[],
  decision: KeepDecision | null
): { keep: { recordingId: number; patientId: string | null }[]; declined: number[] } {
  const byId = new Map(items.map((i) => [i.recordingId, i]))
  const keep = (decision?.add ?? [])
    .filter((a) => byId.has(a.recordingId))
    .map((a) => ({ recordingId: a.recordingId, patientId: byId.get(a.recordingId)?.visitCreated ? a.patientId : null }))
  const kept = new Set(keep.map((k) => k.recordingId))
  return { keep, declined: items.filter((i) => !kept.has(i.recordingId)).map((i) => i.recordingId) }
}

/** Adds newly asked-about files to a keep prompt that is still open, each recording once. */
export function mergeKeepItems<T extends { recording: { id: number } }>(existing: readonly T[] | null, incoming: readonly T[]): T[] {
  const out = [...(existing ?? [])]
  const seen = new Set(out.map((i) => i.recording.id))
  for (const item of incoming) {
    if (seen.has(item.recording.id)) continue
    seen.add(item.recording.id)
    out.push(item)
  }
  return out
}
