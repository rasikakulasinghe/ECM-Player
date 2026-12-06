// Previous / next file arrows beside Repeat (guide §3): which file each arrow opens, and
// whether a video carries its play / pause state over. Pure logic, kept out of Stage.

export type KindFilter = 'all' | 'video' | 'image'
export type StudyFilter = 'all' | 'ECHO' | 'CATH'

interface Filterable {
  kind: string
  studyType: string | null
}

/** The file list's two filters (File kind, Study type) as one predicate. */
export function matchesFileFilters(r: Filterable, kind: KindFilter, studyType: StudyFilter): boolean {
  if (kind !== 'all' && r.kind !== kind) return false
  if (studyType !== 'all' && r.studyType !== studyType) return false
  return true
}

export interface StepTargets<T> {
  prev: T | null
  next: T | null
}

/**
 * The files the arrows open. `all` is the patient's files in list order; only those passing the
 * filters count. A current file hidden by a filter still has its place in `all`, so the arrows go
 * to the nearest visible file before / after it. `excludeId` (Compare's right side) is skipped.
 * A current file that is not in the list gives no targets.
 */
export function fileStepTargets<T extends Filterable & { id: number }>(
  all: readonly T[],
  currentId: number | null,
  kind: KindFilter,
  studyType: StudyFilter,
  excludeId: number | null
): StepTargets<T> {
  const at = currentId === null ? -1 : all.findIndex((r) => r.id === currentId)
  if (at === -1) return { prev: null, next: null }
  const ok = (r: T): boolean => r.id !== currentId && r.id !== excludeId && matchesFileFilters(r, kind, studyType)
  let prev: T | null = null
  for (let i = at - 1; i >= 0; i--) {
    if (ok(all[i])) {
      prev = all[i]
      break
    }
  }
  let next: T | null = null
  for (let i = at + 1; i < all.length; i++) {
    if (ok(all[i])) {
      next = all[i]
      break
    }
  }
  return { prev, next }
}

/** During Play all the arrows walk the queue; no wrap-around. */
export function queueStepAvailable(index: number, length: number): { prev: boolean; next: boolean } {
  return { prev: index > 0, next: index + 1 < length }
}

/** The play intent an arrow press hands to the next file. */
export interface PlayCarry {
  recordingId: number
  play: boolean
}

/**
 * Whether the file reached by an arrow should play. On a video it is the video's own state; on a
 * picture or other file it is what the last video had (stored when the arrow brought us here).
 */
export function carriedPlay(currentIsVideo: boolean, playing: boolean, currentId: number | null, carry: PlayCarry | null): boolean {
  if (currentIsVideo) return playing
  return !!carry && carry.recordingId === currentId && carry.play
}

/**
 * When the opened file's metadata loads: whether to start it, and what the carry becomes. The carry
 * is spent by the file it was made for (whatever its value), and left alone for any other file.
 */
export function carryOnLoad(carry: PlayCarry | null, openedId: number | undefined): { play: boolean; carry: PlayCarry | null } {
  if (!carry || carry.recordingId !== openedId) return { play: false, carry }
  return { play: carry.play, carry: null }
}
