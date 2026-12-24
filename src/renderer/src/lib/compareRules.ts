import type { Shape } from '@shared/types'

// Pure decisions behind Compare and the projector (BUG-REVIEW compare/projector hotspot), kept here so they can be unit-tested.

/** A-31: opening the recording already on the compare right side swaps the sides instead (not while Swap itself selects it). */
export function reopensRightSide(
  state: { compareOpen: boolean; compareRecordingId: number | null; selectedRecordingId: number | null },
  recordingId: number,
  swapping: boolean
): boolean {
  return (
    !swapping &&
    state.compareOpen &&
    state.compareRecordingId === recordingId &&
    state.selectedRecordingId !== null &&
    state.selectedRecordingId !== recordingId
  )
}

/** E-87: linking only means something when both sides are videos; a picture on either side leaves the right video free. */
export function linkApplies(leftKind: string | null | undefined, rightKind: string | null | undefined): boolean {
  return !!leftKind && !!rightKind && leftKind !== 'image' && rightKind !== 'image'
}

/** E-49: leaving the Player with compare open unmounts the right side, so its unsaved drawings need the discard prompt. */
export function tabChangeNeedsRightGuard(from: string, to: string, compareOpen: boolean): boolean {
  return from === 'player' && to !== 'player' && compareOpen
}

/** Switches tabs through both questions, the left side's drawings first, then the right's (NT35). */
export function guardedTabChange(
  s: { from: string; to: string; compareOpen: boolean },
  deps: { askLeft: (proceed: () => void) => boolean; askRight: (proceed: () => void) => void; go: () => void }
): void {
  const leave = (): void => (tabChangeNeedsRightGuard(s.from, s.to, s.compareOpen) ? deps.askRight(deps.go) : deps.go())
  if (s.from === 'player' && s.to !== 'player' && deps.askLeft(leave)) return
  leave()
}

/** E-52: the laser after a fade tick -- the same array when nothing expired, so consumers keyed on it don't re-render. */
export function expireLaser(prev: Shape[], now: number, fadeMs: number): Shape[] {
  const next = prev.filter((s) => s.kind === 'laser' && now - s.createdAt < fadeMs)
  return next.length === prev.length ? prev : next
}

/** Where a side stands, in seconds: `pending` is a place it was given but has not reached yet (its video is still loading). */
export interface SidePlace {
  live: number | null
  pending: number | null
}

/**
 * E-48 Swap: where each side's recording continues on the other side. In seconds, so a video of unknown frame
 * rate keeps its place too, and a place not reached yet is passed on (N102).
 */
export function swapPlan(left: SidePlace, right: SidePlace): { compareStartTime: number; leftSeek: number | null } {
  const place = (side: SidePlace): number => side.pending ?? side.live ?? 0
  return { compareStartTime: place(left), leftSeek: place(right) > 0 ? place(right) : null }
}

/** Whether putting `next` on the right side loads it anew: the same file chosen again just carries on (N100). */
export function rightReloads(prev: { id: number; filePath: string } | null, next: { id: number; filePath: string }, failed: boolean): boolean {
  return failed || prev?.id !== next.id || prev.filePath !== next.filePath
}

/**
 * Whether opening `nextId` must first ask about unsaved drawings on the left (the navigation guard).
 * Swap carries both sides' drawings over, so it never asks; no guard, no current recording, or the same recording: no ask.
 */
export function leaveGuardApplies(input: { swapping: boolean; hasGuard: boolean; currentId: number | null; nextId: number }): boolean {
  return !input.swapping && input.hasGuard && input.currentId !== null && input.currentId !== input.nextId
}

// Linked playback (guide §7): the right side keeps a time offset, right = left + offset.

/** While both sides play, the right one is corrected only when it drifts this far. */
const LINK_DRIFT_SECONDS = 0.2
/** While paused, the right side lands exactly (well under one frame). */
const LINK_PAUSED_TOLERANCE_SECONDS = 0.005
/** This close to the end there is nothing left to play: the right side holds its last frame. */
const LINK_END_SECONDS = 0.05

/**
 * The right side's time for a left time: left + offset, held on its first or last frame outside its range.
 * A duration not known yet (NaN, or 0 before the metadata loads) only holds it at the start (F60).
 */
export function linkedRightTime(leftTime: number, offset: number, rightDuration: number): number {
  const end = Number.isFinite(rightDuration) && rightDuration > 0 ? rightDuration : Number.POSITIVE_INFINITY
  const wanted = leftTime + offset
  return Math.max(0, Math.min(end, Number.isFinite(wanted) ? wanted : 0))
}

/** The offset to keep when the sides are linked again where they stand. */
export function relinkOffset(leftTime: number, rightTime: number): number {
  return rightTime - leftTime
}

/** Swap exchanges the sides, so the gap changes sign. */
export function swapOffset(offset: number): number {
  return offset === 0 ? 0 : -offset
}

/** The offset after a recording is selected on the left: a new file starts level again; Swap has set its own. */
export function offsetAfterLeftSelect(offset: number, prevId: number | null, nextId: number, isSwap: boolean): number {
  return isSwap || prevId === nextId ? offset : 0
}

/** The offset after a recording is put on the right side. */
export function offsetAfterRightSelect(offset: number, prevId: number | null, nextId: number): number {
  return prevId === nextId ? offset : 0
}

/** The offset after L / the Linked button: linking again takes the gap the sides stand at, when known. */
export function offsetAfterLinkToggle(wasLinked: boolean, offset: number, times?: { left: number; right: number } | null): number {
  return !wasLinked && times ? relinkOffset(times.left, times.right) : offset
}

export interface LinkFollowInput {
  leftTime: number
  leftPlaying: boolean
  offset: number
  rightDuration: number
  rightTime: number
  rightPaused: boolean
  rightEnded: boolean
}

/** What the linked right video should do now: `seekTo` (or leave it), and play (true) / pause (false) / leave (null). */
export function planLinkedFollow(input: LinkFollowInput): { seekTo: number | null; play: boolean | null } {
  const { leftTime, leftPlaying, offset, rightDuration, rightTime, rightPaused, rightEnded } = input
  const wanted = leftTime + offset
  const target = linkedRightTime(leftTime, offset, rightDuration)
  const off = Math.abs(rightTime - target)
  if (leftPlaying && wanted >= 0 && wanted < rightDuration - LINK_END_SECONDS) {
    // It got to its end a moment ahead of the left: playing it again would restart it from the top.
    if (rightEnded && rightDuration - target <= LINK_DRIFT_SECONDS) return { seekTo: null, play: null }
    return { seekTo: rightEnded || off > LINK_DRIFT_SECONDS ? target : null, play: rightPaused ? true : null }
  }
  return { seekTo: off > LINK_PAUSED_TOLERANCE_SECONDS ? target : null, play: rightPaused ? null : false }
}

/** The compare toolbar's status text: the kept offset while linked, else which side is active. Empty when linked but a picture makes linking meaningless. */
export function compareStatusText(linked: boolean, offset: number, activePane: 0 | 1, applies = true): string {
  if (!linked) return `${activePane === 1 ? 'Right' : 'Left'} side active`
  if (!applies) return ''
  const rounded = Math.round((Number.isFinite(offset) ? offset : 0) * 100) / 100
  return `Offset ${rounded < 0 ? '-' : '+'}${Math.abs(rounded).toFixed(2)} s`
}

/** Opening compare turns Repeat on, remembering what it was; changing the right file leaves it alone. */
export function repeatOnCompareOpen(wasOpen: boolean, repeat: boolean, before: boolean): { repeat: boolean; repeatBeforeCompare: boolean } {
  return wasOpen ? { repeat, repeatBeforeCompare: before } : { repeat: true, repeatBeforeCompare: repeat }
}

/** The right video loops by itself only when the left isn't driving it (linked follow restarts it). */
export function rightVideoLoops(repeat: boolean, linkActive: boolean): boolean {
  return repeat && !linkActive
}
