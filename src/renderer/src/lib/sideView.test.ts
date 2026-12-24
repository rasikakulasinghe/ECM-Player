import { describe, expect, it } from 'vitest'
import { DEFAULT_SIDE_VIEW, ZOOM_MAX, clampZoom, pictureFilterCss, savedViewToTake, viewFilterCss, wantsCleanBase, zoomAt, limitPan } from './sideView'

describe('an annotated picture saved at 130% (N84)', () => {
  const saved = { brightness: 130, contrast: 100 }
  const at = (view: typeof saved, over: Partial<Parameters<typeof wantsCleanBase>[0]> = {}): boolean =>
    wantsCleanBase({ drawing: false, seeded: true, view, savedView: saved, ...over })
  it('reopened: the file as it is, never brightened a second time', () => {
    expect(at(saved)).toBe(false)
    expect(pictureFilterCss(saved, { base: false, viewInFile: true })).toBe('none')
  })
  it('at any other value, or while drawing: the clean base with the full values', () => {
    expect(at({ brightness: 100, contrast: 100 })).toBe(true)
    expect(at({ brightness: 130, contrast: 120 })).toBe(true)
    expect(at(saved, { drawing: true })).toBe(true)
    expect(pictureFilterCss(saved, { base: true, viewInFile: true })).toBe(viewFilterCss(saved))
  })
  it('does not compare before the saved values were taken', () => {
    expect(at({ brightness: 100, contrast: 100 }, { seeded: false })).toBe(false)
  })
  it('takes a picture without recorded values as saved at 100%', () => {
    expect(at({ brightness: 100, contrast: 100 }, { savedView: null })).toBe(false)
    expect(at(saved, { savedView: null })).toBe(true)
  })
  it('a picture never annotated gets the full values over its file', () => {
    expect(pictureFilterCss(saved, { base: false, viewInFile: false })).toBe(viewFilterCss(saved))
  })
})

describe('sideView', () => {
  it('clamps zoom to its range', () => {
    expect(clampZoom(0.2)).toBe(1)
    expect(clampZoom(9)).toBe(ZOOM_MAX)
  })

  it('zooming at the centre keeps the pan at 0', () => {
    const v = zoomAt(DEFAULT_SIDE_VIEW, 2, 0, 0)
    expect(v.zoom).toBe(2)
    expect(v.pan).toEqual({ x: 0, y: 0 })
  })

  it('zooming at a point keeps that point still', () => {
    const v = zoomAt(DEFAULT_SIDE_VIEW, 2, 100, -50)
    // A media point at q (1x, no pan) lands at pan + q*zoom after zooming: still q.
    expect(v.pan.x + 100 * 2).toBe(100)
    expect(v.pan.y + -50 * 2).toBe(-50)
  })

  it('back to 1x resets the pan; no change returns the same view', () => {
    const zoomed = { ...DEFAULT_SIDE_VIEW, zoom: 2, pan: { x: 30, y: 40 } }
    expect(zoomAt(zoomed, 0.5, 10, 10).pan).toEqual({ x: 0, y: 0 })
    expect(zoomAt(DEFAULT_SIDE_VIEW, 1, 5, 5)).toBe(DEFAULT_SIDE_VIEW)
  })

  it('zooming an already zoomed and panned view keeps the pointer point still', () => {
    const v0 = { ...DEFAULT_SIDE_VIEW, zoom: 2, pan: { x: 40, y: -20 } }
    const q = { x: 70, y: 30 }
    // Media offset under the pointer: (q - pan) / zoom, the same before and after.
    const m = { x: (q.x - v0.pan.x) / v0.zoom, y: (q.y - v0.pan.y) / v0.zoom }
    const v1 = zoomAt(v0, 3, q.x, q.y)
    expect(v1.pan.x + m.x * v1.zoom).toBeCloseTo(q.x)
    expect(v1.pan.y + m.y * v1.zoom).toBeCloseTo(q.y)
  })

  it('at the maximum, zooming further returns the same view', () => {
    const max = { ...DEFAULT_SIDE_VIEW, zoom: ZOOM_MAX }
    expect(zoomAt(max, ZOOM_MAX + 1, 10, 10)).toBe(max)
  })

  it('builds the CSS filter', () => {
    expect(viewFilterCss({ brightness: 120, contrast: 80 })).toBe('brightness(120%) contrast(80%)')
  })
})

describe('savedViewToTake (N85)', () => {
  const annotation = { recordingId: 5, view: { brightness: 130, contrast: 90 } }
  it('gives the saved values to a side that just got the picture, also by Swap', () => {
    expect(savedViewToTake(null, annotation)).toEqual({ brightness: 130, contrast: 90 })
    expect(savedViewToTake(4, annotation)).toEqual({ brightness: 130, contrast: 90 })
  })
  it('leaves what the user set since alone when the annotation is read again', () => {
    expect(savedViewToTake(5, annotation)).toBeNull()
  })
  it('has nothing to give for a picture without recorded values', () => {
    expect(savedViewToTake(null, { recordingId: 5, view: null })).toBeNull()
  })
})

it('limitPan keeps the picture on the stage (N97)', () => {
  const stage = { w: 800, h: 600 }
  expect(limitPan({ x: 5000, y: -5000 }, 2, stage, 800, 450)).toEqual({ x: 400, y: -150 })
  expect(limitPan({ x: 30, y: 10 }, 2, stage, 800, 450)).toEqual({ x: 30, y: 10 })
  // Narrower than the stage even when zoomed: centred.
  expect(limitPan({ x: 30, y: 0 }, 1.5, stage, 300, 600)).toEqual({ x: 0, y: 0 })
})
