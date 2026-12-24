import type { Point, Shape } from '@shared/types'
import type { SavedSnapshot } from './annotationDiff'
import { tokenFor, type AnnotationToken } from './annotationToken'
import { applyRedo, restoreErased, type HistoryAction } from './drawingEngine'

// Guide §7 "Swap … Each side keeps its own drawings": Swap hands each side's
// unsaved drawing layer to the side that receives its recording. In memory only.

type TextShape = Extract<Shape, { kind: 'text' }>

/** One side's drawing layer, as handed to the other side by Swap. */
export interface DrawingSnapshot {
  shapes: Shape[]
  undoStack: HistoryAction[]
  redoStack: HistoryAction[]
  /** The saved annotation was already merged in: the receiving side must not seed it again. */
  seeded: boolean
  /** What a save as a new file wrote, so those drawings stay saved on the other side (N94); null when none was made. */
  saved: SavedSnapshot | null
  /** The version of the saved annotation the layer is based on: an older one must still be refused after Swap (N87). */
  token: AnnotationToken | null
}

/** A label being typed (new) or edited -- the fields both sides' editors share. */
export interface LabelDraft {
  id: string
  mediaPoint: Point
  value: string
  fontSizeNative: number
  color: string
  bg: string | null
  editing: TextShape | null
}

function pushed(snap: DrawingSnapshot, shapes: Shape[], action: HistoryAction): DrawingSnapshot {
  return { ...snap, shapes, undoStack: [...snap.undoStack, action], redoStack: [] }
}

/**
 * The label rules both sides' editors share (T29): a new label with text is added, an edit that
 * changes the text replaces the label (in its place), an edit that empties it erases it, anything
 * else changes nothing (null).
 */
export function textCommitAction(draft: LabelDraft | null): HistoryAction | null {
  if (!draft) return null
  const value = draft.value.trim()
  if (draft.editing) {
    const before = draft.editing
    if (value === before.text) return null
    if (!value) return { type: 'erase', removed: [before] }
    return { type: 'replace', before, after: { ...before, text: value } }
  }
  if (!value) return null
  return { type: 'add', shape: { id: draft.id, kind: 'text', at: draft.mediaPoint, text: value, color: draft.color, width: draft.fontSizeNative, fontSize: draft.fontSizeNative, bg: draft.bg } }
}

/** `action` with the places an erase needs to be undone (N96). `shapes`: the layer before it. */
export function rememberOrder<T extends HistoryAction | null>(action: T, shapes: readonly Shape[]): T {
  return action?.type === 'erase' ? { ...action, order: shapes.map((s) => s.id) } : action
}

/** `shapes` as they will be once `draft` is committed: an edited label keeps its place in the z-order (F57). */
export function shapesWithDraft(shapes: readonly Shape[], draft: LabelDraft | null): Shape[] {
  const action = textCommitAction(draft)
  return action ? applyRedo(shapes, action) : [...shapes]
}

/** `snap` with `draft` committed by `textCommitAction`; a pushed step clears redo. */
export function commitLabelDraft(snap: DrawingSnapshot, draft: LabelDraft | null): DrawingSnapshot {
  const action = rememberOrder(textCommitAction(draft), snap.shapes)
  return action ? pushed(snap, applyRedo(snap.shapes, action), action) : snap
}

/** What a side passes to `captureSnapshot`: its live layer plus any gesture in progress. */
export interface SideLayerState {
  shapes: Shape[]
  undoStack: HistoryAction[]
  redoStack: HistoryAction[]
  seeded: boolean
  saved?: SavedSnapshot | null
  token?: AnnotationToken | null
  /** The label being typed or edited (null when none, or when it was cancelled). */
  draft: LabelDraft | null
  /** A label drag in progress: the label as it was before the drag. */
  dragOrigin?: TextShape | null
  /** Shapes an eraser stroke in progress has removed (not yet an undo step). */
  erasing?: Shape[] | null
  /** The ids of all shapes before that stroke. */
  erasingOrder?: readonly string[]
}

/** A snapshot of a side's layer: a drag or eraser stroke in progress is undone, a label draft is committed. */
export function captureSnapshot(side: SideLayerState): DrawingSnapshot {
  let shapes = side.shapes
  const origin = side.dragOrigin
  if (origin) shapes = shapes.map((s) => (s.id === origin.id ? origin : s))
  if (side.erasing?.length) shapes = restoreErased(shapes, side.erasing, side.erasingOrder)
  const base: DrawingSnapshot = {
    shapes,
    undoStack: side.undoStack,
    redoStack: side.redoStack,
    seeded: side.seeded,
    saved: side.saved ?? null,
    token: side.token ?? null
  }
  return commitLabelDraft(base, side.draft)
}

// Handoff registry ------------------------------------------------------------

export type DrawingSide = 'left' | 'right'

const getters: Record<DrawingSide, (() => DrawingSnapshot) | null> = { left: null, right: null }
let handoff = new Map<number, DrawingSnapshot>()

/** A side registers how to snapshot its layer (null unregisters). */
export function registerDrawingSide(side: DrawingSide, getter: (() => DrawingSnapshot) | null): void {
  getters[side] = getter
}

/** The side's current snapshot, or null when no layer is registered for it. */
export function snapshotSide(side: DrawingSide): DrawingSnapshot | null {
  return getters[side]?.() ?? null
}

/** Files snapshots under their recording ids, replacing any left from an earlier Swap. */
export function setHandoff(entries: ReadonlyArray<{ recordingId: number; snapshot: DrawingSnapshot }>): void {
  handoff = new Map(entries.map((e) => [e.recordingId, e.snapshot]))
}

/**
 * What Swap files: each side's snapshot under the recording it showed, so the
 * side receiving that recording gets it. Same recording on both sides: nothing
 * moves, so nothing is filed (each layer stays where it is).
 */
export function swapHandoffEntries(
  leftId: number,
  rightId: number,
  leftSnap: DrawingSnapshot | null,
  rightSnap: DrawingSnapshot | null
): { recordingId: number; snapshot: DrawingSnapshot }[] {
  if (leftId === rightId) return []
  const entries: { recordingId: number; snapshot: DrawingSnapshot }[] = []
  if (leftSnap) entries.push({ recordingId: leftId, snapshot: leftSnap })
  if (rightSnap) entries.push({ recordingId: rightId, snapshot: rightSnap })
  return entries
}

/** What a side's layer resets to: the handed-over snapshot, or empty. `seededKey` is `key` only when that snapshot was already seeded. */
export function restoreFromHandoff(
  handed: DrawingSnapshot | null,
  key: number | null
): { shapes: Shape[]; undoStack: HistoryAction[]; redoStack: HistoryAction[]; saved: SavedSnapshot | null; token: AnnotationToken | null; seededKey: number | null } {
  return {
    shapes: handed?.shapes ?? [],
    undoStack: handed?.undoStack ?? [],
    redoStack: handed?.redoStack ?? [],
    saved: handed?.saved ?? null,
    token: handed && key !== null && tokenFor(handed.token, key) !== null ? handed.token : null,
    seededKey: handed?.seeded && key !== null ? key : null
  }
}

/** The snapshot handed to `recordingId`, once (it is removed). */
export function takeHandoff(recordingId: number): DrawingSnapshot | null {
  const snap = handoff.get(recordingId) ?? null
  handoff.delete(recordingId)
  return snap
}
