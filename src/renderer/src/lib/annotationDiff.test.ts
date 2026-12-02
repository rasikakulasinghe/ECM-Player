import { describe, expect, it } from 'vitest'
import type { Shape } from '@shared/types'
import { countPendingSavedEdits, mergeSavedShapes, parseSavedShapes, shapesNotInSnapshot, snapshotSaved } from './annotationDiff'

const line = (id: string, x = 0): Shape => ({ id, kind: 'line', color: '#f00', width: 2, from: { x, y: 0 }, to: { x: 10, y: 10 } })
const text = (id: string, value: string): Shape => ({ id, kind: 'text', color: '#fff', width: 20, at: { x: 1, y: 1 }, text: value, fontSize: 20, bg: null })
const saved = (...shapes: Shape[]): Map<string, Shape> => new Map(shapes.map((s) => [s.id, JSON.parse(JSON.stringify(s)) as Shape]))

describe('countPendingSavedEdits', () => {
  it('is 0 with nothing saved, whatever is on screen', () => {
    expect(countPendingSavedEdits(new Map(), [line('a')])).toBe(0)
  })

  it('is 0 when the saved shapes are unchanged (separately parsed copies), ignoring new shapes', () => {
    expect(countPendingSavedEdits(saved(line('a'), text('t', 'hi')), [line('a'), text('t', 'hi'), line('new')])).toBe(0)
  })

  it('counts erased/cleared saved shapes', () => {
    expect(countPendingSavedEdits(saved(line('a'), line('b')), [line('b')])).toBe(1)
    expect(countPendingSavedEdits(saved(line('a'), line('b')), [])).toBe(2)
  })

  it('counts moved and edited saved shapes', () => {
    expect(countPendingSavedEdits(saved(line('a'), text('t', 'hi')), [line('a', 5), text('t', 'hello')])).toBe(2)
  })

  it('treats the same content in a different key order as edited (documented assumption)', () => {
    const s = saved(line('a'))
    const reordered = { to: { x: 10, y: 10 }, from: { x: 0, y: 0 }, width: 2, color: '#f00', kind: 'line', id: 'a' } as Shape
    expect(countPendingSavedEdits(s, [reordered])).toBe(1)
  })

  it('returns to 0 once an edit is undone back to the saved content', () => {
    const s = saved(text('t', 'hi'))
    expect(countPendingSavedEdits(s, [text('t', 'changed')])).toBe(1)
    expect(countPendingSavedEdits(s, [text('t', 'hi')])).toBe(0)
  })
})

describe('parseSavedShapes', () => {
  it('maps saved shapes by id', () => {
    const m = parseSavedShapes(JSON.stringify([line('a'), text('t', 'hi')]))
    expect([...m.keys()]).toEqual(['a', 't'])
  })
  it('treats missing, corrupt or non-array JSON as nothing saved', () => {
    expect(parseSavedShapes(null).size).toBe(0)
    expect(parseSavedShapes('{oops').size).toBe(0)
    expect(parseSavedShapes('{"a":1}').size).toBe(0)
  })
  it('skips entries without a string id', () => {
    expect(parseSavedShapes(JSON.stringify([null, { kind: 'line' }, line('a')])).size).toBe(1)
  })
})

describe('shapesNotInSnapshot (A-62)', () => {
  it('counts everything when nothing was saved', () => {
    expect(shapesNotInSnapshot(null, [line('a')])).toHaveLength(1)
  })
  it('leaves out shapes that were saved unchanged, keeps new and edited ones', () => {
    const snap = snapshotSaved([line('a'), line('b')])
    const left = shapesNotInSnapshot(snap, [line('a'), line('b', 5), line('c')])
    expect(left.map((s) => s.id)).toEqual(['b', 'c'])
  })
})

describe('mergeSavedShapes (V-4)', () => {
  it('puts saved shapes first and keeps early-drawn ones', () => {
    expect(mergeSavedShapes([line('a')], [line('b')]).map((s) => s.id)).toEqual(['a', 'b'])
  })
  it('does not duplicate an id that is already drawn', () => {
    expect(mergeSavedShapes([line('a'), line('b')], [line('b', 9)]).map((s) => s.id)).toEqual(['a', 'b'])
    expect(mergeSavedShapes([line('a'), line('a')], []).map((s) => s.id)).toEqual(['a'])
  })
  it('keeps the on-screen version of a shape that was edited before the load', () => {
    const merged = mergeSavedShapes([line('a')], [line('a', 7)])
    expect(merged).toHaveLength(1)
    expect(JSON.stringify(merged[0])).toBe(JSON.stringify(line('a', 7)))
  })
})
