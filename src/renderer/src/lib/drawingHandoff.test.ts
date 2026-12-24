import { beforeEach, describe, expect, it } from 'vitest'
import type { Shape } from '@shared/types'
import { snapshotSaved, unsavedDrawingCount } from './annotationDiff'
import { tokenAfterRead, tokenFor } from './annotationToken'
import { applyUndo, type HistoryAction } from './drawingEngine'
import {
  captureSnapshot,
  shapesWithDraft,
  textCommitAction,
  commitLabelDraft,
  registerDrawingSide,
  restoreFromHandoff,
  setHandoff,
  snapshotSide,
  swapHandoffEntries,
  takeHandoff,
  type DrawingSnapshot,
  type LabelDraft
} from './drawingHandoff'

type TextShape = Extract<Shape, { kind: 'text' }>

const line = (id: string): Shape => ({ id, color: 'red', width: 2, kind: 'line', from: { x: 0, y: 0 }, to: { x: 1, y: 1 } })
const label = (id: string, text: string): TextShape => ({ id, color: 'red', width: 20, kind: 'text', at: { x: 5, y: 5 }, text, fontSize: 20, bg: null })

const snap = (shapes: Shape[], undoStack: HistoryAction[] = shapes.map((shape) => ({ type: 'add', shape })), redoStack: HistoryAction[] = []): DrawingSnapshot => ({
  shapes,
  undoStack,
  redoStack,
  seeded: false,
  saved: null,
  token: null
})

const newDraft = (value: string): LabelDraft => ({ id: 'L', mediaPoint: { x: 3, y: 4 }, value, fontSizeNative: 20, color: '#fff', bg: null, editing: null })
const editDraft = (editing: TextShape, value: string): LabelDraft => ({ ...newDraft(value), id: editing.id, mediaPoint: editing.at, editing })

describe('commitLabelDraft', () => {
  it('adds a typed new label as one undo step and clears redo', () => {
    const base = snap([line('a')], undefined, [{ type: 'add', shape: line('z') }])
    const out = commitLabelDraft(base, newDraft('  LV '))
    expect(out.shapes.map((s) => s.id)).toEqual(['a', 'L'])
    expect(out.shapes[1]).toMatchObject({ kind: 'text', text: 'LV', at: { x: 3, y: 4 }, fontSize: 20 })
    expect(out.undoStack).toHaveLength(2)
    expect(out.redoStack).toEqual([])
    // One Ctrl+Z removes it.
    expect(applyUndo(out.shapes, out.undoStack[1]).map((s) => s.id)).toEqual(['a'])
  })

  it('leaves the layer alone for an empty new label or no draft', () => {
    const base = snap([line('a')])
    expect(commitLabelDraft(base, newDraft('   '))).toBe(base)
    expect(commitLabelDraft(base, null)).toBe(base)
  })

  it('replaces an edited label whose text changed', () => {
    const x = label('x', 'old')
    const out = commitLabelDraft(snap([x]), editDraft(x, 'new'))
    expect(out.shapes).toEqual([{ ...x, text: 'new' }])
    expect(out.undoStack.at(-1)).toEqual({ type: 'replace', before: x, after: { ...x, text: 'new' } })
  })

  it('erases an edited label that was emptied, and undo restores it', () => {
    const x = label('x', 'old')
    const out = commitLabelDraft(snap([line('a'), x]), editDraft(x, ''))
    expect(out.shapes.map((s) => s.id)).toEqual(['a'])
    const action = out.undoStack.at(-1)!
    expect(action).toEqual({ type: 'erase', removed: [x], order: ['a', 'x'] })
    expect(applyUndo(out.shapes, action)).toContainEqual(x)
  })

  it('is a no-op for an edit that keeps the text', () => {
    const x = label('x', 'same')
    const base = snap([x])
    expect(commitLabelDraft(base, editDraft(x, ' same '))).toBe(base)
  })
})

describe('captureSnapshot', () => {
  it('keeps shapes, history, seeded, what was saved and the version token', () => {
    const saved = snapshotSaved([line('a')])
    const token = { recordingId: 5, updatedAt: 'v1' }
    const out = captureSnapshot({ shapes: [line('a')], undoStack: [], redoStack: [{ type: 'add', shape: line('b') }], seeded: true, saved, token, draft: null })
    expect(out).toEqual({ shapes: [line('a')], undoStack: [], redoStack: [{ type: 'add', shape: line('b') }], seeded: true, saved, token })
  })

  it('does not carry a label drag or eraser stroke in progress', () => {
    const x = label('x', 'hi')
    const moved = { ...x, at: { x: 50, y: 50 } }
    const out = captureSnapshot({ shapes: [moved], undoStack: [], redoStack: [], seeded: false, draft: null, dragOrigin: x, erasing: [line('e')], erasingOrder: ['e', 'x'] })
    expect(out.shapes).toEqual([line('e'), x])
  })
})

describe('swapHandoffEntries', () => {
  it('files each side under the recording it showed, so the layers cross over', () => {
    const l = snap([line('a1'), line('a2')])
    const r = snap([line('b1')])
    setHandoff(swapHandoffEntries(1, 2, l, r))
    // Left now shows 2 (gets the right layer), right now shows 1 (gets the left layer).
    expect(takeHandoff(2)).toBe(r)
    expect(takeHandoff(1)).toBe(l)
  })

  it('files a seeded snapshot as it is, seeded flag included', () => {
    const l = { ...snap([line('a')]), seeded: true }
    expect(swapHandoffEntries(1, 2, l, null)).toEqual([{ recordingId: 1, snapshot: l }])
  })

  it('files nothing when both sides show the same recording, or nothing is registered', () => {
    expect(swapHandoffEntries(1, 1, snap([line('a')]), snap([line('b')]))).toEqual([])
    expect(swapHandoffEntries(1, 2, null, null)).toEqual([])
  })
})

describe('a layer after Swap', () => {
  const savedById = new Map<string, Shape>()
  const swapped = (layer: DrawingSnapshot): ReturnType<typeof restoreFromHandoff> => {
    setHandoff(swapHandoffEntries(5, 6, layer, null))
    return restoreFromHandoff(takeHandoff(5), 5)
  }
  it('still knows which drawings were saved, and notices one moved since (N86, N94)', () => {
    const to = swapped({ ...snap([line('a')]), saved: snapshotSaved([line('a')]) })
    expect(unsavedDrawingCount(to.shapes, to.saved, savedById, null)).toBe(0)
    const moved = { ...line('a'), to: { x: 9, y: 9 } } as Shape
    expect(unsavedDrawingCount([moved], to.saved, savedById, null)).toBe(1)
  })
  it('keeps its older version token over a newer read, so its save is refused (N87)', () => {
    const { token } = swapped({ ...snap([line('a')]), seeded: true, token: { recordingId: 5, updatedAt: 'old' } })
    expect(tokenFor(tokenAfterRead(token, { recordingId: 5, updatedAt: 'new' }), 5)).toBe('old')
  })
  it('takes no token that is about another recording', () => {
    expect(swapped({ ...snap([]), token: { recordingId: 9, updatedAt: 'x' } }).token).toBeNull()
  })
})

describe('restoreFromHandoff', () => {
  it('resets to empty with no snapshot', () => {
    expect(restoreFromHandoff(null, 5)).toEqual({ shapes: [], undoStack: [], redoStack: [], saved: null, token: null, seededKey: null })
  })

  it('restores the layer and what was saved', () => {
    const s = { ...snap([line('a')], undefined, [{ type: 'add', shape: line('b') }]), saved: snapshotSaved([line('a')]) }
    expect(restoreFromHandoff(s, 5)).toEqual({ shapes: s.shapes, undoStack: s.undoStack, redoStack: s.redoStack, saved: s.saved, token: null, seededKey: null })
  })

  it('a seeded snapshot is not re-seeded on the receiving side', () => {
    const s = { ...snap([line('a')]), seeded: true }
    expect(restoreFromHandoff(s, 5).seededKey).toBe(5)
    expect(restoreFromHandoff(s, null).seededKey).toBeNull()
  })
})

describe('handoff registry', () => {
  beforeEach(() => {
    setHandoff([])
    registerDrawingSide('left', null)
    registerDrawingSide('right', null)
  })

  it('snapshots a registered side, null once unregistered', () => {
    const s = snap([line('a')])
    registerDrawingSide('left', () => s)
    expect(snapshotSide('left')).toBe(s)
    expect(snapshotSide('right')).toBeNull()
    registerDrawingSide('left', null)
    expect(snapshotSide('left')).toBeNull()
  })

  it('hands each snapshot out once', () => {
    const a = snap([line('a')])
    const b = snap([line('b')])
    setHandoff([
      { recordingId: 1, snapshot: a },
      { recordingId: 2, snapshot: b }
    ])
    expect(takeHandoff(2)).toBe(b)
    expect(takeHandoff(2)).toBeNull()
    expect(takeHandoff(1)).toBe(a)
    expect(takeHandoff(1)).toBeNull()
  })

  it('a new Swap replaces snapshots left from an earlier one', () => {
    setHandoff([{ recordingId: 1, snapshot: snap([line('old')]) }])
    const fresh = snap([line('new')])
    setHandoff([{ recordingId: 3, snapshot: fresh }])
    expect(takeHandoff(1)).toBeNull()
    expect(takeHandoff(3)).toBe(fresh)
    setHandoff([{ recordingId: 3, snapshot: fresh }])
    setHandoff([])
    expect(takeHandoff(3)).toBeNull()
  })
})

describe('textCommitAction / shapesWithDraft (T23, T29)', () => {
  const draft = (over: Partial<LabelDraft>): LabelDraft => ({ id: 'n', mediaPoint: { x: 1, y: 2 }, value: '', fontSizeNative: 10, color: 'red', bg: null, editing: null, ...over })
  it('adds a new label with text, ignores an empty one', () => {
    expect(textCommitAction(draft({ value: '  LAD  ' }))).toMatchObject({ type: 'add', shape: { id: 'n', text: 'LAD', fontSize: 10 } })
    expect(textCommitAction(draft({ value: '   ' }))).toBeNull()
    expect(textCommitAction(null)).toBeNull()
  })
  it('replaces an edited label, erases an emptied one, ignores an unchanged one', () => {
    const before = label('t', 'old')
    expect(textCommitAction(draft({ id: 't', value: 'new', editing: before }))).toEqual({ type: 'replace', before, after: { ...before, text: 'new' } })
    expect(textCommitAction(draft({ id: 't', value: ' ', editing: before }))).toEqual({ type: 'erase', removed: [before] })
    expect(textCommitAction(draft({ id: 't', value: 'old', editing: before }))).toBeNull()
  })
  it('keeps an edited label in its place in the z-order', () => {
    const shapes = [line('a'), label('t', 'old'), line('b')]
    const out = shapesWithDraft(shapes, draft({ id: 't', value: 'new', editing: label('t', 'old') }))
    expect(out.map((s) => s.id)).toEqual(['a', 't', 'b'])
    expect((out[1] as TextShape).text).toBe('new')
  })
})
