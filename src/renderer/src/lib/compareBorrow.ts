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
  mask: (text: string) => string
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

/** The files to ask about, and the ones that vanished: after a failed read a file only looks gone, so none is released then (F55). */
export function keepQuestion<T>(ids: readonly number[], loaded: boolean, find: (id: number) => T | null): { items: T[]; release: number[] } {
  const items: T[] = []
  const gone: number[] = []
  for (const id of ids) {
    const item = find(id)
    if (item) items.push(item)
    else gone.push(id)
  }
  return { items, release: loaded ? gone : [] }
}

/** What Add sends: only the ticked files, each with its chosen patient. */
export function keepAnswer(ids: readonly number[], ticked: ReadonlySet<number>, patientFor: ReadonlyMap<number, string | null>, playlistId: number | null): KeepDecision {
  return { add: ids.filter((id) => ticked.has(id)).map((id) => ({ recordingId: id, patientId: patientFor.get(id) ?? null })), playlistId }
}

export interface KeepDeps {
  keep: (items: { recordingId: number; patientId: string | null }[]) => Promise<{ stayed: readonly unknown[] }>
  addToPlaylist: (playlistId: number, recordingId: number) => Promise<unknown>
  /** Resolves to messages about files that stay for their saved data. */
  release: (recordingIds: number[]) => Promise<string[]>
  errorText: (err: unknown) => string
}

/**
 * Carries out the keep question's answer. `answered` false: the ticked files could not be kept, so the question
 * stays open and nothing is released (N103) -- otherwise the next start would remove them without a word.
 */
export async function carryOutKeepDecision(
  items: readonly KeepPromptItem[],
  decision: KeepDecision | null,
  deps: KeepDeps
): Promise<{ answered: boolean; messages: string[] }> {
  const { keep, declined } = partitionKeepDecision(items, decision)
  const messages: string[] = []
  if (keep.length) {
    try {
      const { stayed } = await deps.keep(keep)
      messages.push(keep.length === 1 ? 'Added to the library.' : `${keep.length} files added to the library.`)
      if (stayed.length) messages.push(`${stayed.length === 1 ? 'One file stays' : `${stayed.length} files stay`} with the patient its folder already belongs to.`)
    } catch (err) {
      return { answered: false, messages: [deps.errorText(err) || 'Couldn’t add the files to the library.'] }
    }
  }
  if (keep.length && decision?.playlistId != null) {
    let failed = 0
    let reason = ''
    // One at a time, so they keep their order; one failure doesn't stop the rest.
    for (const k of keep) {
      try {
        await deps.addToPlaylist(decision.playlistId, k.recordingId)
      } catch (err) {
        failed++
        reason = deps.errorText(err)
      }
    }
    if (failed) messages.push(`${failed === 1 ? 'One file' : `${failed} files`} couldn’t be added to the playlist${reason ? `: ${reason}` : '.'}`)
  }
  if (declined.length) {
    try {
      messages.push(...(await deps.release(declined)))
    } catch (err) {
      messages.push(deps.errorText(err) || 'Couldn’t remove the files you didn’t add.')
    }
  }
  return { answered: true, messages }
}
