// Previous / next file arrows beside Repeat (guide §3): which file each arrow opens, and
// whether a video carries its play / pause state over. Pure logic, kept out of Stage.

import type { AfterVideoEndsMode } from '@shared/types'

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

/** The play intent handed to the file being opened: by an arrow press, auto-advance, Play all or a drop. */
export interface PlayCarry {
  recordingId: number
  play: boolean
}

/** Every step of Play all, its start included, and a drop (N77): the file plays as soon as it has loaded. */
export function playOnceLoaded(recordingId: number): PlayCarry {
  return { recordingId, play: true }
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

// Auto-advance when Repeat is off (guide §3). Pure choices; Stage owns the timers and state.

/**
 * The file that follows `currentId` by itself, or null when the chain ends. 'next' takes the next one
 * in list order (no wrap-around); 'random' any other one; 'stop' and 'loop' never move. Only videos,
 * and pictures unless `pictureSeconds` is 0 (Skip); other files can't be previewed.
 */
export function autoAdvanceTarget<T extends Filterable & { id: number }>(
  all: readonly T[],
  currentId: number | null,
  mode: AfterVideoEndsMode,
  kind: KindFilter,
  studyType: StudyFilter,
  pictureSeconds: number,
  random: () => number = Math.random
): T | null {
  if (mode !== 'next' && mode !== 'random') return null
  const at = currentId === null ? -1 : all.findIndex((r) => r.id === currentId)
  if (at === -1) return null
  const ok = (r: T): boolean =>
    r.id !== currentId && (r.kind === 'video' || (r.kind === 'image' && pictureSeconds > 0)) && matchesFileFilters(r, kind, studyType)
  if (mode === 'next') return all.slice(at + 1).find(ok) ?? null
  const pool = all.filter(ok)
  return pool[Math.floor(random() * pool.length)] ?? null
}

/**
 * Auto-advance never switches files behind a dialog, while text is being typed, or in the middle of
 * a stroke (checked when a video ends and when a countdown expires).
 */
export function switchBlocked(busy: { leavePrompt: boolean; compareChooser: boolean; modal: boolean; typing: boolean; stroke: boolean }): boolean {
  return busy.leavePrompt || busy.compareChooser || busy.modal || busy.typing || busy.stroke
}

/** A move the app wanted to make by itself while something blocked it. */
export interface PendingAdvance {
  kind: 'advance' | 'queueNext' | 'queueRandom' | 'queuePrev'
  /** The selection and auto-advance chain it was due under. */
  selection: number
  chain: number | null
}

/**
 * Dropped once another file was picked, the countdown was cancelled, or the user went back to this file.
 * Play all's picture timer ignores Repeat, so Repeat (and the chain it ends) doesn't drop that one.
 */
export function advanceStillWanted(
  pending: PendingAdvance,
  now: { selection: number; chain: number | null; repeat: boolean; comparing: boolean; resumed: boolean; picture?: boolean }
): boolean {
  if (now.selection !== pending.selection || now.comparing || now.resumed) return false
  if (now.picture && pending.kind !== 'advance') return true
  return now.chain === pending.chain && !now.repeat
}

/**
 * Whether a seek means any end that follows was reached by hand: stepping or dragging while paused,
 * or a seek straight to the end while playing. Playing again clears it.
 */
export function seekedByHand(paused: boolean, time: number, duration: number): boolean {
  return paused || time >= duration - 0.05
}

/** Play all's picture timer; held while comparing, and while drawing (F70: it would end in the leave prompt). */
export function dwellApplies(s: { isPicture: boolean; inQueue: boolean; compareOpen: boolean; drawMode?: boolean }): boolean {
  return s.isPicture && s.inQueue && !s.compareOpen && !s.drawMode
}

/** The chain after a change of view: Repeat, Draw or Compare end it for good. */
export function chainAfter(chain: number | null, s: { repeat: boolean; drawMode: boolean; comparing: boolean }): number | null {
  return s.repeat || s.drawMode || s.comparing ? null : chain
}

/**
 * Where Play all goes from a file that can't be played (N78): on the way it was going, so Previous can pass
 * one too; at the first item it turns round. Every pass ends at the last item, so it can't go on for ever.
 */
export function skipStep(goingBack: boolean, index: number): 'queueNext' | 'queuePrev' {
  return goingBack && index > 0 ? 'queuePrev' : 'queueNext'
}

/** Guide §12: how many files Play all has skipped so far. */
export function skippedMessage(count: number): string {
  return count === 1 ? "Play all skipped 1 file that can't be played." : `Play all has skipped ${count} files that can't be played.`
}

export type EndedAction = 'none' | 'replay' | 'queueNext' | 'queueRandom' | 'advance'

/**
 * What a video reaching its end does. Nothing moves to another file while comparing, or when the
 * end was reached by hand (`byHand`, see `seekedByHand`). Play all goes on whatever "After a video ends"
 * says: Stop and Loop are for a video opened on its own (N79).
 */
export function endedAction(s: { repeat: boolean; mode: AfterVideoEndsMode; inQueue: boolean; compareOpen: boolean; byHand: boolean }): EndedAction {
  if (s.repeat) return 'none'
  if (s.inQueue) {
    if (s.compareOpen || s.byHand) return 'none'
    return s.mode === 'random' ? 'queueRandom' : 'queueNext'
  }
  if (s.mode === 'stop') return 'none'
  if (s.mode === 'loop') return 'replay'
  return s.compareOpen || s.byHand ? 'none' : 'advance'
}

export interface CountdownState {
  /** The selection auto-advance made, or null once the chain was cancelled. */
  chain: number | null
  /** The current selection; any later pick (by hand too) differs from `chain`. */
  selection: number
  isPicture: boolean
  repeat: boolean
  drawMode: boolean
  /** Compare, or its chooser, is open. */
  comparing: boolean
  inQueue: boolean
  mode: AfterVideoEndsMode
  pictureSeconds: number
}

/** Whether the picture on screen is counting down to the next file. */
export function countdownApplies(s: CountdownState): boolean {
  if (s.chain !== s.selection || !s.isPicture || s.pictureSeconds <= 0) return false
  if (s.repeat || s.drawMode || s.comparing || s.inQueue) return false
  return s.mode === 'next' || s.mode === 'random'
}

/**
 * ← / → on the stage: with Ctrl while Repeat is on they open the previous / next file, once per
 * press ('held' swallows the key's auto-repeat); otherwise they step through the video as before.
 */
export function arrowKeyAction(s: { ctrl: boolean; shift: boolean; repeatOn: boolean; keyRepeat: boolean }): 'file' | 'held' | 'seek' {
  if (!s.ctrl || s.shift || !s.repeatOn) return 'seek'
  return s.keyRepeat ? 'held' : 'file'
}

/**
 * Ctrl+click in the file list (T39): toggles a file in the compare pick, keeping the last two. With two
 * picked, `open` names them (main side first) and the pick starts over.
 */
export function nextComparePick<T extends { id: number }>(picked: readonly T[], clicked: T): { picked: T[]; open: [T, T] | null } {
  const next = picked.some((m) => m.id === clicked.id) ? picked.filter((m) => m.id !== clicked.id) : [...picked, clicked].slice(-2)
  return next.length === 2 ? { picked: [], open: [next[0], next[1]] } : { picked: next, open: null }
}

/** The files picked for Compare that are still listed (the same array when all are): one the user can't see must not open (N123). */
export function stillListed<T extends { id: number }>(picked: T[], listed: readonly { id: number }[]): T[] {
  const kept = picked.filter((p) => listed.some((r) => r.id === p.id))
  return kept.length === picked.length ? picked : kept
}

/** The frame shown at `seconds`; at the very end that is the last one, not one past it (N99). */
export function frameAt(seconds: number, fps: number, frameCount: number | null | undefined): number {
  const frame = Math.max(0, Math.round(seconds * fps))
  return frameCount ? Math.min(frame, frameCount - 1) : frame
}
