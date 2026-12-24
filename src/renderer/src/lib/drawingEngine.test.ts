import { describe, expect, it } from 'vitest'
import type { Shape } from '@shared/types'
import { applyRedo, applyUndo, buildDraggableShape, clampToPicture, clientToMediaPoint, computeFitScale, eraseHits, hitTestShape, isEmptyShape, onPicture, squareConstrain } from './drawingEngine'

const line: Shape = { id: 'a', kind: 'line', from: { x: 0, y: 0 }, to: { x: 10, y: 0 }, color: '#fff', width: 2 }
const box: Shape = { id: 'b', kind: 'rect', from: { x: 20, y: 20 }, to: { x: 30, y: 30 }, color: '#fff', width: 2 }

describe('drawing engine', () => {
  it('fits media "contain" and maps the screen centre to the media centre', () => {
    const rect = { left: 100, top: 50, width: 800, height: 400 }
    const scale = computeFitScale(rect, 1600, 400)
    expect(scale).toBe(0.5)
    expect(clientToMediaPoint(500, 250, rect, { x: 0, y: 0 }, 1, scale, 1600, 400)).toEqual({ x: 800, y: 200 })
    // Zoomed 2x: the same screen offset covers half the media distance.
    expect(clientToMediaPoint(600, 250, rect, { x: 0, y: 0 }, 2, scale, 1600, 400)).toEqual({ x: 900, y: 200 })
  })

  it('maps a small picture shown at natural size (never enlarged) to its own pixels (F63)', () => {
    // A 320x240 picture centred in a 1280x960 stage is shown at 320x240, not stretched to 1280x960.
    const rect = { left: 0, top: 0, width: 1280, height: 960 }
    const scale = computeFitScale(rect, 320, 240, false)
    expect(scale).toBe(1)
    expect(computeFitScale(rect, 320, 240)).toBe(4)
    // The picture's right edge on screen is x = 640 + 160 = 800: native x 320.
    expect(clientToMediaPoint(800, 480, rect, { x: 0, y: 0 }, 1, scale, 320, 240)).toEqual({ x: 320, y: 120 })
    // A large picture still shrinks to fit.
    expect(computeFitScale(rect, 2560, 960, false)).toBe(0.5)
  })

  it('hit-tests lines and boxes with a radius', () => {
    expect(hitTestShape(line, { x: 5, y: 1 }, 2)).toBe(true)
    expect(hitTestShape(line, { x: 5, y: 5 }, 2)).toBe(false)
    expect(hitTestShape(box, { x: 31, y: 25 }, 2)).toBe(true)
  })

  it('builds the dragged shape for the tool', () => {
    const d = { id: 'x', tool: 'arrow' as const, start: { x: 1, y: 1 }, points: [{ x: 1, y: 1 }], widthNative: 3, eraserRadiusNative: 5, erased: [] }
    expect(buildDraggableShape(d, { x: 4, y: 5 }, '#f00')).toEqual({ id: 'x', kind: 'arrow', from: { x: 1, y: 1 }, to: { x: 4, y: 5 }, color: '#f00', width: 3 })
    // F60: never a rectangle in disguise.
    expect(() => buildDraggableShape({ ...d, tool: 'eraser' }, { x: 4, y: 5 }, '#f00')).toThrow()
  })

  it('undo/redo round-trips add, erase and replace', () => {
    const moved: Shape = { ...box, from: { x: 0, y: 0 } }
    for (const action of [
      { type: 'add' as const, shape: box },
      { type: 'erase' as const, removed: [box] },
      { type: 'replace' as const, before: box, after: moved }
    ]) {
      const after = action.type === 'add' ? [line, box] : action.type === 'erase' ? [line] : [line, moved]
      const undone = applyUndo(after, action)
      expect(applyRedo(undone, action).map((s) => s.id).sort()).toEqual(after.map((s) => s.id).sort())
    }
    expect(applyUndo([line, box], { type: 'add', shape: box })).toEqual([line])
    // Replace keeps the id, so check the shape itself comes back.
    const replace = { type: 'replace' as const, before: box, after: moved }
    expect(applyUndo([line, moved], replace)).toEqual([line, box])
    expect(applyRedo([line, box], replace)).toEqual([line, moved])
  })

  it('hit-tests pen points, circles and text labels', () => {
    const pen: Shape = { id: 'p', kind: 'pen', points: [{ x: 50, y: 50 }], color: '#fff', width: 2 }
    expect(hitTestShape(pen, { x: 52, y: 50 }, 3)).toBe(true)
    expect(hitTestShape(pen, { x: 60, y: 50 }, 3)).toBe(false)
    const circle: Shape = { id: 'c', kind: 'circle', from: { x: 0, y: 0 }, to: { x: 10, y: 10 }, color: '#fff', width: 2 }
    // Outlines only (F60): the middle of a circle or box doesn't touch it.
    expect(hitTestShape(circle, { x: 5, y: 5 }, 0)).toBe(false)
    expect(hitTestShape(circle, { x: 10, y: 5 }, 0.5)).toBe(true)
    expect(hitTestShape(box, { x: 25, y: 25 }, 2)).toBe(false)
    const label: Shape = { id: 't', kind: 'text', at: { x: 100, y: 100 }, text: 'MV', color: '#fff', width: 20, fontSize: 20, bg: null }
    expect(hitTestShape(label, { x: 105, y: 95 }, 0)).toBe(true)
    expect(hitTestShape(label, { x: 105, y: 120 }, 0)).toBe(false)
  })
})

describe('isEmptyShape (CR-42)', () => {
  const a = { x: 5, y: 5 }
  const stroke = { id: 's', color: '#fff', width: 2 }
  it('drops what a click without movement leaves', () => {
    expect(isEmptyShape({ ...stroke, kind: 'pen', points: [a] })).toBe(true)
    expect(isEmptyShape({ ...stroke, kind: 'pen', points: [a, { ...a }] })).toBe(true)
    expect(isEmptyShape({ ...stroke, kind: 'line', from: a, to: a })).toBe(true)
    expect(isEmptyShape({ ...stroke, kind: 'rect', from: a, to: { x: 9, y: 5 } })).toBe(true)
    expect(isEmptyShape({ ...stroke, kind: 'circle', from: a, to: a })).toBe(true)
  })
  it('keeps anything visible, including a flat line', () => {
    expect(isEmptyShape({ ...stroke, kind: 'pen', points: [a, { x: 6, y: 5 }] })).toBe(false)
    expect(isEmptyShape({ ...stroke, kind: 'arrow', from: a, to: { x: 9, y: 5 } })).toBe(false)
    expect(isEmptyShape({ ...stroke, kind: 'rect', from: a, to: { x: 9, y: 9 } })).toBe(false)
  })
})

describe('text hit test', () => {
  const label = { id: 't', kind: 'text', text: 'AB', color: '#fff', fontSize: 20, width: 2, at: { x: 100, y: 100 } } as unknown as Shape
  it('matches the drawn box: it reaches below the baseline, not far above the letters', () => {
    expect(hitTestShape(label, { x: 98, y: 106 }, 0)).toBe(true)
    expect(hitTestShape(label, { x: 100, y: 77 }, 0)).toBe(false)
  })
})

describe('squareConstrain (T28)', () => {
  it('makes a square box in the drag direction on each axis', () => {
    expect(squareConstrain({ x: 10, y: 10 }, { x: 30, y: 15 })).toEqual({ x: 30, y: 30 })
    expect(squareConstrain({ x: 10, y: 10 }, { x: 5, y: -20 })).toEqual({ x: -20, y: -20 })
    expect(squareConstrain({ x: 0, y: 0 }, { x: -4, y: 2 })).toEqual({ x: -4, y: 4 })
  })
})

describe('eraseHits (F56)', () => {
  const a: Shape = { id: 'a', kind: 'line', from: { x: 0, y: 0 }, to: { x: 10, y: 0 }, color: '#fff', width: 1 }
  const b: Shape = { id: 'b', kind: 'line', from: { x: 0, y: 50 }, to: { x: 10, y: 50 }, color: '#fff', width: 1 }
  it('removes what the touch hits, once per stroke', () => {
    const first = eraseHits([a, b], new Set(), { x: 5, y: 1 }, 2)
    expect(first.hit.map((s) => s.id)).toEqual(['a'])
    expect(first.remaining.map((s) => s.id)).toEqual(['b'])
    // The same shape already erased in this stroke is not counted twice (it would duplicate on undo).
    expect(eraseHits([a, b], new Set(['a']), { x: 5, y: 1 }, 2).hit).toEqual([])
  })
  it('keeps the same list when nothing is hit', () => {
    const shapes = [a, b]
    expect(eraseHits(shapes, new Set(), { x: 5, y: 25 }, 2).remaining).toBe(shapes)
  })
})

describe('erasing (N96)', () => {
  const at = (id: string): Shape => ({ id, kind: 'rect', from: { x: 0, y: 0 }, to: { x: 9, y: 9 }, color: '#fff', width: 1 })
  const ids = (shapes: readonly Shape[]): string => shapes.map((s) => s.id).join('')

  it('hits a pen stroke between its recorded points', () => {
    const fast: Shape = { id: 'p', kind: 'pen', points: [{ x: 0, y: 0 }, { x: 100, y: 0 }], color: '#fff', width: 1 }
    expect(hitTestShape(fast, { x: 50, y: 3 }, 5)).toBe(true)
    expect(hitTestShape(fast, { x: 50, y: 9 }, 5)).toBe(false)
  })
  it('puts erased shapes back in their places, whatever order they were erased in', () => {
    const undo = (left: string, removed: string): string =>
      ids(applyUndo([...left].map(at), { type: 'erase', removed: [...removed].map(at), order: [...'abcd'] }))
    expect(undo('bd', 'ca')).toBe('abcd')
    expect(undo('cd', 'ab')).toBe('abcd')
    expect(undo('', 'dbca')).toBe('abcd')
    // Saved shapes that loaded meanwhile stay at the bottom.
    expect(undo('xcd', 'a')).toBe('xacd')
  })
})

describe('staying on the picture (N99)', () => {
  it('knows a press outside, and clamps a drag', () => {
    expect(onPicture({ x: 0, y: 100 }, 200, 100)).toBe(true)
    expect(onPicture({ x: -1, y: 5 }, 200, 100)).toBe(false)
    expect(clampToPicture({ x: 250, y: -5 }, 200, 100)).toEqual({ x: 200, y: 0 })
  })
  it('keeps a square a square at the edge', () => {
    expect(squareConstrain({ x: 150, y: 50 }, { x: 260, y: 90 }, { w: 200, h: 100 })).toEqual({ x: 200, y: 100 })
    expect(squareConstrain({ x: 20, y: 50 }, { x: -60, y: 60 }, { w: 200, h: 100 })).toEqual({ x: 0, y: 70 })
  })
})
