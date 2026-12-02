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

/** E-47: the projector closes when the left recording changes, except for the change Swap made (it follows the sync's `recordingId`). */
export function projectorClosesOnChange(prevId: number | null, currentId: number | null, projectorOpen: boolean, swapTo: number | null): boolean {
  if (prevId === currentId || !projectorOpen) return false
  return !(swapTo !== null && swapTo === currentId)
}

/** E-52: the laser after a fade tick -- the same array when nothing expired, so consumers keyed on it don't re-render. */
export function expireLaser(prev: Shape[], now: number, fadeMs: number): Shape[] {
  const next = prev.filter((s) => s.kind === 'laser' && now - s.createdAt < fadeMs)
  return next.length === prev.length ? prev : next
}

/**
 * E-47/E-48 Swap: what to set once the right recording is selected on the left.
 * Start time and `compareSwapTo` only when the ids differ (same id: nothing would
 * consume or clear them); a seek only when the right side has a position to keep.
 */
export function swapPlan(
  left: { id: number; fps: number | null },
  right: { id: number; fps: number | null },
  currentFrame: number,
  rightTime: number
): { compareStartTime?: number; compareSwapTo?: number; seekFrame?: number } {
  const plan: { compareStartTime?: number; compareSwapTo?: number; seekFrame?: number } = {}
  if (left.id !== right.id) {
    plan.compareStartTime = left.fps ? currentFrame / left.fps : 0
    plan.compareSwapTo = right.id
  }
  if (right.fps && rightTime > 0) plan.seekFrame = Math.round(rightTime * right.fps)
  return plan
}

/**
 * Whether opening `nextId` must first ask about unsaved drawings on the left (the navigation guard).
 * Swap carries both sides' drawings over, so it never asks; no guard, no current recording, or the same recording: no ask.
 */
export function leaveGuardApplies(input: { swapping: boolean; hasGuard: boolean; currentId: number | null; nextId: number }): boolean {
  return !input.swapping && input.hasGuard && input.currentId !== null && input.currentId !== input.nextId
}
